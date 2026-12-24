<script setup lang="ts">
import gsap from 'gsap'
import { entrances, exitsInPlace, pick, type Entrance } from '~/utils/entrances'
import { narrate, playRecording, type Narration, type Recording } from '~/utils/narrator'

// The text of /info read out loud: one line in the middle of the screen, whose
// words arrive as the voice comes to them, under a bouncing ball.
const props = defineProps<{ words: string[] }>()
const emit = defineEmits<{ fail: [] }>()

// The recording, once there is one. If the text has changed since it was made,
// it is left alone.
const timings = Object.values(import.meta.glob<Omit<Recording, 'src'>>('../assets/voice/info.json', { eager: true, import: 'default' }))[0]
const sound = Object.values(import.meta.glob<string>('../assets/voice/info.mp3', { eager: true, import: 'default', query: '?url' }))[0]
const recording = timings && sound && timings.words.join(' ') === props.words.join(' ')
    ? { ...timings, src: sound }
    : undefined

// The voice takes a sentence at a time.
const sentences = props.words.reduce<string[][]>((all, word) => {
    all[all.length - 1]!.push(word)
    if (/[.;]\)?$/.test(word)) all.push([])
    return all
}, [[]]).filter(sentence => sentence.length)

interface Word { text: string, entrance: Entrance }
interface Line { id: number, sentence: number, from: number, words: Word[] }

const boxEl = ref<HTMLElement>()
const line = shallowRef<Line>()
// The story is over, and can be asked for again.
const over = ref(false)
let calm = false
let ids = 0

// A sentence as lines that fit across the screen, of much the same length.
function split(sentence: string[]) {
    const box = boxEl.value!
    const style = getComputedStyle(box)
    const pen = document.createElement('canvas').getContext('2d')
    if (pen) pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const width = (words: string[]) => pen?.measureText(words.join(' ')).width ?? words.join(' ').length * parseFloat(style.fontSize) * 0.5
    const room = (box.clientWidth - parseFloat(style.paddingLeft) * 2) * 0.96
    const fill = (limit: number) => {
        const lines: string[][] = [[]]
        for (const word of sentence) {
            const last = lines[lines.length - 1]!
            if (last.length && width([...last, word]) > limit) lines.push([word])
            else last.push(word)
        }
        return lines
    }
    const count = fill(room).length
    // The narrowest that still takes no more lines.
    let limit = width(sentence) / count
    while (limit < room && fill(limit).length > count) limit += room * 0.02
    return fill(Math.min(limit, room))
}

function show(sentence: number, word: number) {
    let from = 0
    for (const words of split(sentences[sentence]!)) {
        if (word < from + words.length) {
            line.value = {
                id: ++ids,
                sentence,
                from,
                words: words.map((text) => {
                    const entrance = pick(entrances)
                    return { text, entrance: entrance.chars && text.length < 2 ? entrances[0]! : entrance }
                }),
            }
            return
        }
        from += words.length
    }
}

// The ball of a sing-along film. It drops onto each word as it is said and
// goes back up towards the next one. It is only there while it has a word:
// after the last of a line, or when the voice pauses, it fades on its way.
// How far up it lands and how high it goes are in ems, from the middle of the
// line.
const ballEl = ref<HTMLElement>()
const LANDS = -0.48
const HOVERS = -1.15
let hop: gsap.core.Timeline | undefined

const middle = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2

function bounce(word: HTMLElement) {
    const ball = ballEl.value
    if (!ball) return
    const dot = ball.firstElementChild!
    const em = parseFloat(getComputedStyle(ball).fontSize)
    const x = middle(word)
    const next = word.nextElementSibling as HTMLElement | null
    hop?.kill()
    if (calm) {
        gsap.set(ball, { x, y: LANDS * em, opacity: 1 })
        return
    }
    // Not in sight, or on another line: it starts again above this word.
    const far = Math.abs(x - Number(gsap.getProperty(ball, 'x'))) > em * 4
    if (far || Number(gsap.getProperty(ball, 'opacity')) < 0.1) {
        gsap.set(ball, { x, y: HOVERS * em, opacity: 0 })
        gsap.set(dot, { scaleX: 1, scaleY: 1 })
    }
    const fall = 0.07
    hop = gsap.timeline()
        .to(ball, { opacity: 1, duration: 0.06 }, 0)
        .to(ball, { x, duration: fall, ease: 'none' }, 0)
        .to(ball, { y: LANDS * em, duration: fall, ease: 'power2.in' }, 0)
        .to(dot, { scaleX: 1, scaleY: 1, duration: fall * 0.5 }, 0)
        .to(dot, { scaleX: 1.3, scaleY: 0.65, duration: 0.05, ease: 'power1.out' }, fall)
        .to(dot, { scaleX: 1, scaleY: 1, duration: 0.2, ease: 'back.out(3)' }, fall + 0.05)
        .to(ball, { y: HOVERS * em, duration: 0.32, ease: 'power2.out' }, fall + 0.05)
        .to(ball, { x: next ? (x + middle(next)) / 2 : x, duration: 0.32, ease: 'none' }, fall + 0.05)
        .to(ball, { opacity: 0, duration: 0.18, ease: 'none' }, fall + (next ? 0.4 : 0.12))
}

function dropBall() {
    hop?.kill()
    if (ballEl.value) hop = gsap.timeline().to(ballEl.value, { opacity: 0, duration: 0.12 })
}

// The entrances of the other pages are for looking at; these have to keep up
// with a voice. The whole word is in within SNAP seconds, letters and all.
const SNAP = 0.2
function snappy({ entrance }: Word): gsap.TweenVars {
    const vars = entrance.vars()
    if (!vars.stagger) {
        // No time to wobble.
        return { ...vars, duration: SNAP, ease: String(vars.ease).startsWith('elastic') ? 'back.out(2)' : vars.ease }
    }
    const spread = SNAP * 0.4
    return {
        ...vars,
        duration: Math.min(Number(vars.duration ?? SNAP), SNAP - spread),
        stagger: { amount: spread, from: typeof vars.stagger === 'object' ? 'random' : 'start' },
    }
}

// The voice has come to a word.
async function reach(sentence: number, word: number) {
    const now = line.value
    if (!now || now.sentence !== sentence || word < now.from || word >= now.from + now.words.length) show(sentence, word)
    const { id, from, words } = line.value!
    await nextTick()
    const el = boxEl.value?.querySelector<HTMLElement>(`[data-line="${id}"]`)?.children[word - from] as HTMLElement | undefined
    if (!el) return
    el.classList.remove('away')
    bounce(el)
    if (calm) return
    const chars = el.querySelectorAll('.char')
    gsap.from(chars.length ? chars : el, {
        transformPerspective: 600,
        ...snappy(words[word - from]!),
        clearProps: 'all',
    })
}

// A line that has been said goes a word at a time, up and out of the way of
// the next one.
const exits = exitsInPlace.filter(exit => !(Number(exit().yPercent) > 0))
function leave(el: Element, done: () => void) {
    if (calm) return done()
    gsap.killTweensOf([...el.children, ...el.querySelectorAll('.char')])
    gsap.to([...el.children], {
        ...pick(exits)(),
        transformPerspective: 600,
        duration: 0.16,
        stagger: { amount: 0.04, from: 'random' },
        ease: 'sine.out',
        onComplete: done,
    })
}

let hush = () => {}

// A word about the sound, for the first couple of seconds.
const HINT = 2000
const hint = ref(false)
let hintTimer: ReturnType<typeof setTimeout> | undefined
function unhint() {
    clearTimeout(hintTimer)
    hint.value = false
}

function start() {
    unhint()
    hint.value = true
    hintTimer = setTimeout(unhint, HINT)
    play()
}

// Called straight from the tap on the switch, which is what lets it be heard.
function play() {
    calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    hush()
    line.value = undefined
    over.value = false
    const narration: Narration = {
        sentences,
        onWord: reach,
        // Out before the next sentence comes.
        onSentenceEnd: () => {
            line.value = undefined
            dropBall()
        },
        onEnd: () => { over.value = true },
        onFail: () => emit('fail'),
    }
    // Without a recording, or if it will not play, the device reads instead.
    hush = recording
        ? playRecording(recording, { ...narration, onFail: () => { hush = narrate(narration) } })
        : narrate(narration)
}

function stop() {
    unhint()
    hush()
    hush = () => {}
    line.value = undefined
    over.value = false
    dropBall()
}

defineExpose({ start, stop })

// A page being closed would otherwise go on talking in some browsers.
onMounted(() => window.addEventListener('pagehide', stop))
onBeforeUnmount(() => {
    window.removeEventListener('pagehide', stop)
    stop()
})
</script>

<template>
    <!-- Heard rather than read: a screen reader has the text in the Read view. -->
    <div ref="boxEl" class="info-listen" aria-hidden="true">
        <Transition :css="false" @leave="leave">
            <p v-if="line" :key="line.id" :data-line="line.id">
                <span v-for="(word, i) in line.words" :key="i" class="word away"><template v-if="word.entrance.chars"><span v-for="(char, c) in word.text" :key="c" class="char">{{ char }}</span></template><template v-else>{{ word.text }}</template></span>
            </p>
        </Transition>
        <div ref="ballEl" class="ball"><span /></div>
    </div>
    <Transition name="hint">
        <p v-if="hint" class="hint" role="status"><span>Turn your sound on</span></p>
    </Transition>
    <Transition name="again">
        <button v-if="over" type="button" class="again" @click="play">PLAY AGAIN?</button>
    </Transition>
</template>

<style scoped lang="scss">
.info-listen {
    position: fixed;
    inset: 0;
    z-index: 5;
    padding: 0 $grid-gutter;
    overflow: clip;
    pointer-events: none;

    @media (max-width: 768px) {
        padding: 0 10px;
    }
}

// One line, in the very middle. The one leaving and the one arriving are both
// there for a moment.
.info-listen p {
    position: absolute;
    inset: 50% 0 auto;
    display: flex;
    justify-content: center;
    gap: 0.2em;
    white-space: nowrap;
    translate: 0 -50%;
}

// A point in the middle of the line, moved to over the words, with the ball
// standing on it.
.ball {
    position: absolute;
    top: 50%;
    left: 0;
    width: 0;
    height: 0;
    opacity: 0;

    span {
        --size: max(9px, 0.24em);

        position: absolute;
        bottom: 0;
        left: calc(var(--size) / -2);
        width: var(--size);
        height: var(--size);
        border-radius: 50%;
        background: $color-text;
        transform-origin: 50% 100%;
    }
}

.away {
    opacity: 0;
}

// Just under the line being read, drawn like the switch when it is off (see
// GummySwitch), only smaller.
.hint {
    position: fixed;
    top: calc(50% + 0.95em);
    left: 50%;
    z-index: 5;
    translate: -50% 0;
    line-height: 1;
    pointer-events: none;

    span {
        display: block;
        padding: 8px 12px;
        border-radius: 14px;
        background: rgb(120 120 120 / 0.24);
        color: $color-text;
        font-size: 12px;
        font-weight: 400;
        white-space: nowrap;
        backdrop-filter: blur(14px) saturate(1.6);
    }
}

.hint-enter-active,
.hint-leave-active {
    transition: opacity 0.25s ease;
}

.hint-enter-from,
.hint-leave-to {
    opacity: 0;
}

// The knob of the switch (see GummySwitch), by itself in the middle.
.again {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 6;
    height: 40px;
    padding: 0 20px;
    border: 0;
    border-radius: 20px;
    background: #000;
    color: $color-bg;
    font-size: 15px;
    font-weight: 400;
    line-height: 1.25;
    white-space: nowrap;
    translate: -50% -50%;
    scale: 0.85;

    // A bigger target than it looks.
    &::before {
        content: '';
        position: absolute;
        inset: -8px;
    }

    &:focus-visible {
        border-radius: 20px;
        background: #000 !important;

        &::before {
            background: $color-focus-fill;
        }
    }
}

// In once the last line has left; out before the first word comes.
.again-enter-active {
    transition: opacity 0.4s ease 0.3s;
}

.again-leave-active {
    transition: opacity 0.1s ease;
}

.again-enter-from,
.again-leave-to {
    opacity: 0;
}
</style>
