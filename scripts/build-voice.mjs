// Makes the recording that Listen plays on /info, with ElevenLabs.
//
//   pnpm voice              lists the voices on the account (free)
//   pnpm voice <voice id>   records the text with that voice (uses credits,
//                           about one for each character)
//
// Needs ELEVENLABS_API_KEY in .env, which is never committed. Writes the sound
// and the time of every word to app/assets/voice/.
import { mkdir, writeFile } from 'node:fs/promises'
import { story } from '../app/utils/story.ts'

const API = process.env.ELEVENLABS_URL ?? 'https://api.elevenlabs.io'
const key = process.env.ELEVENLABS_API_KEY
if (!key) {
    console.error('Put ELEVENLABS_API_KEY=... in the .env file at the top of the project.')
    process.exit(1)
}

// Names the voice gets wrong, and how to write them so it says them right. The
// page keeps its own spelling. One word stands for one word, so that the times
// still belong to the words on the page.
const SAID = {
    'O\'Tuama': 'O-Too-ma',
    'Noe': 'No',
    'ThreeX3': 'three-by-three',
}
const said = word => Object.entries(SAID).reduce((all, [name, sound]) => all.replace(new RegExp(`\\b${name}\\b`), sound), word)

async function ask(path, body) {
    const response = await fetch(API + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'xi-api-key': key, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    })
    if (!response.ok) {
        console.error(`ElevenLabs said ${response.status}: ${await response.text()}`)
        process.exit(1)
    }
    return response.json()
}

const voice = process.argv[2]
if (!voice) {
    const { voices } = await ask('/v1/voices')
    for (const { voice_id, name, labels } of voices) {
        console.log([voice_id, name, labels?.accent, labels?.gender].filter(Boolean).join('  '))
    }
    process.exit()
}

const written = story.join('\n\n').split(/\s+/)
const text = story.map(paragraph => paragraph.split(/\s+/).map(said).join(' ')).join('\n\n')
console.log(`Recording ${text.length} characters`)
const { audio_base64, alignment } = await ask(`/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_64`, {
    text,
    model_id: 'eleven_multilingual_v2',
})

// ElevenLabs gives the time of every character; a word runs from its first to
// its last.
const words = []
const times = []
let inWord = false
alignment.characters.forEach((char, i) => {
    if (/^\s*$/.test(char)) {
        inWord = false
        return
    }
    if (!inWord) {
        words.push('')
        times.push([alignment.character_start_times_seconds[i], 0])
    }
    inWord = true
    words[words.length - 1] += char
    times[times.length - 1][1] = alignment.character_end_times_seconds[i]
})
if (words.join(' ') !== text.split(/\s+/).join(' ')) {
    console.error('The words that came back are not the ones that were sent. Nothing was saved.')
    process.exit(1)
}

const folder = new URL('../app/assets/voice/', import.meta.url)
await mkdir(folder, { recursive: true })
await writeFile(new URL('info.mp3', folder), Buffer.from(audio_base64, 'base64'))
await writeFile(new URL('info.json', folder), JSON.stringify({ words: written, times }) + '\n')
console.log(`Saved ${words.length} words, ${Math.round(times.at(-1)[1])} seconds`)
