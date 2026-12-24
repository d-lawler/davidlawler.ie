// Reads sentences out loud, once, and says which word it has got to:
// from a recording, or with the browser's own voice.

// The better voices, by what browsers call them, best first.
const GOOD = [/natural|neural/i, /premium/i, /enhanced/i, /siri/i]
// The accents to look for, nearest first.
const ACCENTS = ['en-IE', 'en-GB', 'en']

function chooseVoice() {
    const voices = speechSynthesis.getVoices().filter(voice => /^en/i.test(voice.lang))
    const score = (voice: SpeechSynthesisVoice) => {
        const good = GOOD.findIndex(name => name.test(voice.name))
        const accent = ACCENTS.findIndex(lang => voice.lang.replace('_', '-').startsWith(lang))
        // Voices from the network do not say which word they are on, and can
        // stop dead in a long sentence.
        return (voice.localService ? 0 : 100) + (good < 0 ? GOOD.length : good) * 10 + (accent < 0 ? ACCENTS.length : accent)
    }
    return voices.sort((a, b) => score(a) - score(b))[0]
}

export interface Narration {
    // Sentences, each as its words.
    sentences: string[][]
    onWord: (sentence: number, word: number) => void
    onSentenceEnd: (sentence: number) => void
    // The last word has been said.
    onEnd: () => void
    onFail: () => void
}

// How long the voice may take to begin before it is given up on.
const PATIENCE = 6000

// Must first be called inside a tap or a click: browsers keep quiet otherwise.
// Returns a function that stops it.
export function narrate({ sentences, onWord, onSentenceEnd, onEnd, onFail }: Narration) {
    if (!('speechSynthesis' in window)) {
        onFail()
        return () => {}
    }

    let live = true
    let timers: ReturnType<typeof setTimeout>[] = []
    let stalls: ReturnType<typeof setTimeout>[] = []
    const clear = () => {
        for (const timer of [...timers, ...stalls]) clearTimeout(timer)
        timers = []
        stalls = []
    }
    // Held here, as some browsers lose track of a sentence nobody holds.
    let saying: SpeechSynthesisUtterance | undefined
    const stop = () => {
        live = false
        clear()
        saying = undefined
        speechSynthesis.cancel()
    }
    const fail = () => {
        if (!live) return
        stop()
        onFail()
    }

    // Not every voice says where it is. For one that does not, the words are
    // timed by their length, at a pace learned from the sentences before.
    let tells = false
    let pace = 65
    const weight = (word: string) => word.length + (/[,;:]$/.test(word) ? 6 : 2)

    const say = (n: number) => {
        const list = sentences[n]!
        const starts: number[] = []
        let text = ''
        for (const word of list) {
            starts.push(text.length)
            text += word + ' '
        }
        const utterance = saying = new SpeechSynthesisUtterance(text.trim())
        const voice = chooseVoice()
        if (voice) utterance.voice = voice
        utterance.lang = voice?.lang ?? 'en-GB'
        utterance.rate = 0.95

        let at = -1
        let began = 0
        // On to a word, never back.
        const reach = (word: number) => {
            while (at < word) onWord(n, ++at)
        }
        const mine = () => live && saying === utterance

        utterance.onstart = () => {
            if (!mine()) return
            clear()
            began = performance.now()
            // If it stops without a word, on to the next sentence.
            const total = list.reduce((sum, word) => sum + weight(word), 0)
            const stuck = setTimeout(() => {
                if (!mine()) return
                saying = undefined
                speechSynthesis.cancel()
                finish()
            }, total * 160 + 4000)
            stalls.push(stuck)
            reach(0)
            if (tells) return
            let time = 0
            list.forEach((word, i) => {
                if (i) timers.push(setTimeout(() => reach(i), time))
                time += weight(word) * pace
            })
        }
        utterance.onboundary = (event) => {
            if (!mine() || event.name === 'sentence') return
            if (!tells) {
                tells = true
                for (const timer of timers) clearTimeout(timer)
                timers = []
            }
            reach(starts.findLastIndex(start => start <= event.charIndex))
        }
        const finish = () => {
            clear()
            reach(list.length - 1)
            onSentenceEnd(n)
            if (n + 1 < sentences.length) return say(n + 1)
            stop()
            onEnd()
        }
        utterance.onend = () => {
            if (!mine()) return
            const total = list.reduce((sum, word) => sum + weight(word), 0)
            if (began) pace = gently(pace, (performance.now() - began) / total)
            finish()
        }
        utterance.onerror = () => {
            if (mine()) fail()
        }
        timers.push(setTimeout(fail, PATIENCE))
        speechSynthesis.speak(utterance)
    }
    const gently = (was: number, now: number) => Math.min(120, Math.max(30, was + (now - was) * 0.5))

    // Anything left over from before.
    speechSynthesis.cancel()
    say(0)
    return stop
}

// A recording of the text, as made by scripts/build-voice.mjs.
export interface Recording {
    src: string
    // Every word of it, and when each one starts and ends, in seconds.
    words: string[]
    times: [number, number][]
}

// Words are called this many seconds early, so that they have arrived, and the
// ball has landed on them, by the time they are heard.
const LEAD = 0.1

// The same as `narrate`, from a recording. It must be called inside a tap too.
export function playRecording({ src, times }: Recording, { sentences, onWord, onSentenceEnd, onEnd, onFail }: Narration) {
    // Which sentence each word is in, and where in it.
    const places = sentences.flatMap((words, sentence) => words.map((_, word) => ({ sentence, word, last: word === words.length - 1 })))
    const audio = new Audio(src)
    let live = true
    let frame = 0
    // The last word said, and whether its sentence has been closed.
    let at = -1
    let closed = true

    const stop = () => {
        live = false
        cancelAnimationFrame(frame)
        audio.pause()
        audio.removeAttribute('src')
    }
    const fail = () => {
        if (!live) return
        stop()
        onFail()
    }
    const close = () => {
        if (closed) return
        closed = true
        onSentenceEnd(places[at]!.sentence)
    }
    const follow = () => {
        const now = audio.currentTime
        const reached = times.findLastIndex(([start]) => start <= now + LEAD)
        // Far behind, as when the tab has been out of sight: straight to the
        // sentence it is in.
        if (reached > at + 1 && places[reached]!.sentence !== places[at + 1]!.sentence) {
            at = reached - places[reached]!.word - 1
        }
        while (at < reached) {
            const place = places[++at]!
            closed = false
            onWord(place.sentence, place.word)
        }
        if (at >= 0 && places[at]!.last && now > times[at]![1] + 0.1) close()
    }
    const tick = () => {
        follow()
        frame = requestAnimationFrame(tick)
    }

    audio.onended = () => {
        if (!live) return
        follow()
        close()
        stop()
        onEnd()
    }
    audio.onerror = fail
    audio.play().catch(fail)
    frame = requestAnimationFrame(tick)
    return stop
}
