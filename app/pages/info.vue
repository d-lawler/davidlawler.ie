<script setup lang="ts">
import gsap from 'gsap'
import { exitsInPlace, letterEntrances, pick, wholeWordEntrances } from '~/utils/entrances'

useHead({
    title: 'David Lawler',
})

// The paragraphs, each as its words.
const paragraphs = [
    'Born in 1988. Played a lot of football. Learned to code at the Centre for Talented Youth Ireland, studying Computer Applications, Chemistry, and Theoretical Physics. Became active in art and music collectives, performing and producing electronic music, regularly supporting touring international acts, and working on public art projects. Did a lot of life drawing for a year. Accepted to Ireland\'s National College of Art and Design. Studied Visual Communication. Interned at the National Print Museum, Unthink, and Studio AAD. Designed the identity and catalogues for three graduation shows. First student to be included in the 100 Archive, a collection of 100 notable Irish design projects. Graduated. Offered a place on the ThreeX3 programme. Awarded the Leonardo da Vinci travel grant by the European Union. Moved to London. Interned at Foundry Studio. Worked as a Developer at Goodhood, and later a Creative at Livity. Started a User Experience Design MSc at Kingston University. Dropped out. Went freelance. Worked with Made by On, Colville-Walker Studio, The Guardian, and Stella McCartney. Helped build skateparks in Morocco and Iraq with Make Life Skate Life. Founded Research and Destroy; clients include Pentagram, Noe & Associates, Manual, East, Mixcloud, and dozens of independent artists. Currently freelance Associate Creative Director at Google Brand Studio, EMEA. Volunteer with SkatePal and Wonders around the World.',
].map(paragraph => paragraph.split(' '))

const words = paragraphs.flat()
// Where each paragraph's first word comes among all of them.
const starts = paragraphs.map((_, n) => paragraphs.slice(0, n).reduce((sum, paragraph) => sum + paragraph.length, 0))

// How far a step taken with the phone moves the page on, in lines: about a
// reading pace at a walk.
const STEP = 0.5

const { random } = gsap.utils

const textEl = ref<HTMLElement>()
const headEl = ref<HTMLElement>()
const askEl = ref<HTMLElement>()

// Set once the words are coming and going by themselves.
const alive = ref(false)

// The words that arrive letter by letter. They are picked once the page is
// running, so the server and the browser first draw the same plain text.
const lettered = ref(new Set<number>())

// On a phone, the visitor is asked for its motion sensor. Set once the page
// has arrived; empty until then and after an answer.
const asksMotion = ref(false)
let enableMotion = () => {}

function allow() {
    enableMotion()
    asksMotion.value = false
}

let stop = () => {}
onBeforeUnmount(() => stop())

// The text is a page that scrolls. Only the lines between the header and the
// foot of the screen are in sight. Scrolling on, a line that comes up to the
// header leaves, each word in its own way, and a new line arrives at the
// bottom, as the words of the home page do; scrolling back is the same thing
// the other way up. Words out of sight are only invisible: they can still be
// read out, found and selected. On a phone with motion allowed, walking moves
// the page on too.
onMounted(async () => {
    const text = textEl.value
    const head = headEl.value
    if (!text || !head) return

    // Without motion, the text is a plain page.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // Everything set going below is undone here, however far it had got.
    let live = true
    const undo: (() => void)[] = []
    stop = () => {
        live = false
        for (const fn of undo) fn()
    }

    // As on the home page, a word of more than one letter has the same
    // chance of arriving by its letters as there are entrances that do.
    const byLetter = letterEntrances.length / (letterEntrances.length + wholeWordEntrances.length)
    lettered.value = new Set(words.flatMap((word, i) => word.length > 1 && Math.random() < byLetter ? [i] : []))
    alive.value = true
    await nextTick()
    if (!live) return

    const wordEls = [...text.querySelectorAll<HTMLElement>('.info-word')]
    const charEls = wordEls.map(el => [...el.querySelectorAll<HTMLElement>('.char')])
    // Each word's movement, while it is arriving or leaving.
    const moving: (gsap.core.Tween | undefined)[] = wordEls.map(() => undefined)
    undo.push(() => {
        for (const tween of moving) tween?.kill()
    })

    // Whether each word is in sight. They all start out of it.
    const shown = wordEls.map(() => false)
    for (const el of wordEls) el.classList.add('away')

    // The lines the text has wrapped into, by where they sit on the page
    // (a word's own movement does not change those measurements).
    interface Line {
        // Its top edge, in pixels down the page.
        top: number
        words: number[]
    }
    let lines: Line[] = []
    let lineHeight = 1
    // How far down the screen a line can come before it has left.
    let ceiling = 0

    const measure = () => {
        lines = []
        const textTop = text.getBoundingClientRect().top + window.scrollY
        let top = NaN
        wordEls.forEach((el, i) => {
            if (el.offsetTop !== top) {
                top = el.offsetTop
                lines.push({ top: textTop + top, words: [] })
            }
            lines[lines.length - 1]!.words.push(i)
        })
        lineHeight = parseFloat(getComputedStyle(wordEls[0]!).lineHeight) || wordEls[0]!.offsetHeight
        // The head holds the text three lines down from the header's edge;
        // a line has left once it is within a line of the header.
        ceiling = head.offsetHeight - lineHeight
    }

    // How far down the screen a line can reach: half a line short of its
    // foot, or of the question about motion while that is being asked, so
    // that no line sits underneath it.
    const floor = () => (asksMotion.value && askEl.value ? askEl.value.getBoundingClientRect().top : window.innerHeight) - lineHeight * 0.5

    // A line is in sight between the header and that. One already in sight
    // is given a little further before it goes than a line coming in needs,
    // so a line resting on the edge does not flicker.
    const inSight = (line: Line, foot: number) => {
        const y = line.top - window.scrollY
        const give = shown[line.words[0]!] ? lineHeight * 0.3 : 0
        return y >= ceiling - give && y + lineHeight <= foot + give
    }

    // A word as it is laid out, with nothing in motion. Its movement is
    // stopped as a whole (one that has not begun yet would otherwise still
    // start, on letters it no longer moves), and whatever it had moved is
    // put back.
    const settle = (i: number) => {
        moving[i]?.kill()
        moving[i] = undefined
        for (const part of [wordEls[i]!, ...charEls[i]!]) {
            if (part.hasAttribute('style')) gsap.set(part, { clearProps: 'all' })
        }
    }

    // A word arrives by one of the home page's entrances. The page's first
    // words take their time, like the home page's; after that they keep up
    // with the scrolling.
    const arrive = (i: number, opening: boolean) => {
        const el = wordEls[i]!
        const chars = charEls[i]!
        settle(i)
        el.classList.remove('away')
        moving[i] = gsap.from(chars.length ? chars : el, {
            duration: opening ? random(0.6, 1.1) : random(0.5, 0.9),
            delay: opening ? random(0.15, 0.75) : random(0, 0.25),
            // Each word turns in its own space, wherever it is on the page.
            transformPerspective: 600,
            ...pick(chars.length ? letterEntrances : wholeWordEntrances).vars(),
            clearProps: 'all',
            onComplete: () => {
                moving[i] = undefined
            },
        })
    }

    // And leaves by one of its exits.
    const leave = (i: number) => {
        const el = wordEls[i]!
        settle(i)
        moving[i] = gsap.to(el, {
            ...pick(exitsInPlace)(),
            transformPerspective: 600,
            duration: random(0.3, 0.5),
            delay: random(0, 0.15),
            ease: 'power2.in',
            onComplete: () => {
                moving[i] = undefined
                el.classList.add('away')
                gsap.set(el, { clearProps: 'all' })
            },
        })
    }

    // Bring the words into line with where the page is. A line that passes
    // from below the screen to above it in one go was never in sight, and
    // nothing happens to it.
    const update = (animate: boolean, opening = false) => {
        const foot = floor()
        for (const line of lines) {
            const see = inSight(line, foot)
            for (const i of line.words) {
                if (shown[i] === see) continue
                shown[i] = see
                if (animate) {
                    if (see) arrive(i, opening)
                    else leave(i)
                }
                else {
                    settle(i)
                    wordEls[i]!.classList.toggle('away', !see)
                }
            }
        }
    }

    // Each frame: glide on after a step, and catch up with any scrolling.
    let moved = false
    // Pixels a millisecond, while the page runs on after a step, and the
    // part of a pixel not yet scrolled.
    let coasting = 0
    let owed = 0
    const tick = (_time: number, elapsed: number) => {
        if (coasting) {
            const delta = Math.min(elapsed, 50)
            owed += coasting * delta
            const whole = Math.trunc(owed)
            if (whole) {
                window.scrollBy(0, whole)
                owed -= whole
            }
            coasting *= Math.exp(-delta / 400)
            if (coasting < 0.002) coasting = owed = 0
        }
        if (!moved) return
        moved = false
        update(true)
    }
    const onMove = () => {
        moved = true
    }
    // The question coming or going changes how far down the lines can reach.
    undo.push(watch(asksMotion, () => nextTick(onMove)))

    // Walking with the phone: each step moves the page on a little. The
    // sensor cannot tell walking backwards from walking forwards, so it only
    // ever goes onwards.
    const onMotion = stepDetector(() => {
        coasting += lineHeight * STEP / 400
    })
    type Asks = { requestPermission?: () => Promise<string> }
    const motionAsks = (window.DeviceMotionEvent as unknown as Asks | undefined)?.requestPermission
    // An answer can come after the page has been left: nothing is listened
    // for then, as there would be nobody to stop it.
    const listen = () => {
        if (live) window.addEventListener('devicemotion', onMotion)
    }
    undo.push(() => window.removeEventListener('devicemotion', onMotion))
    // On an iPhone this has to run inside a tap.
    enableMotion = () => {
        motionAsks?.().then(listen, () => {})
    }

    // The page itself is out of sight until the fonts are in (app.vue), and
    // the lines may change when they arrive: the words wait for that too.
    await Promise.race([
        document.fonts?.ready,
        new Promise(resolve => setTimeout(resolve, 2000)),
    ])
    if (!live) return

    measure()
    update(true, true)
    gsap.ticker.add(tick)
    undo.push(() => gsap.ticker.remove(tick))

    window.addEventListener('scroll', onMove, { passive: true })
    undo.push(() => window.removeEventListener('scroll', onMove))

    // The lines change when the text's box does, and how many are in sight
    // when the window does. Words that change sides then do so at once: the
    // page is being reshaped, not read.
    const reshape = () => {
        measure()
        update(false)
    }
    const textWatch = new ResizeObserver(reshape)
    textWatch.observe(text)
    window.addEventListener('resize', reshape)
    // If the wait above ran out first, the fonts can still arrive, and move
    // words from one line to another without changing the size of the box.
    document.fonts?.ready.then(() => {
        if (live) reshape()
    })
    undo.push(() => {
        textWatch.disconnect()
        window.removeEventListener('resize', reshape)
    })

    if ('DeviceMotionEvent' in window && window.matchMedia('(pointer: coarse)').matches) {
        if (motionAsks) {
            // Asked once the page has arrived. The question is fixed to the
            // screen, which it can only be when the page's way in is over.
            const asking = setTimeout(() => {
                asksMotion.value = true
            }, 1600)
            undo.push(() => clearTimeout(asking))
        }
        else {
            listen()
        }
    }
})
</script>

<template>
    <div class="info" :class="{ alive }">
        <div ref="headEl" class="info-head" aria-hidden="true" />
        <div ref="textEl" class="info-text">
            <p v-for="(paragraph, n) in paragraphs" :key="n">
                <template v-for="(word, i) in paragraph" :key="i"><span class="word info-word"><template v-if="lettered.has(starts[n]! + i)">
                    <!-- Letters are for the animation; screen readers get the whole word. -->
                    <span aria-hidden="true"><span v-for="(char, c) in word" :key="c" class="char">{{ char }}</span></span>
                    <span class="sr-only">{{ word }}</span>
                </template><template v-else>{{ word }}</template></span>{{ ' ' }}</template>
            </p>
        </div>
        <div class="info-foot" aria-hidden="true" />
        <Transition name="fade">
            <p v-if="asksMotion" ref="askEl" class="info-ask">
                <span>Allow motion to read by walking?</span>
                <span class="info-ask-actions">
                    <button type="button" @click="allow">Allow</button>
                    <button type="button" @click="asksMotion = false">No thanks</button>
                </span>
            </p>
        </Transition>
    </div>
</template>

<style scoped lang="scss">
// The same type and margins as the home page. A word on its way in or out
// can swing past the side of the page; it is cut off there, or on a phone
// the page would widen to hold it and everything would shrink to fit.
.info {
    min-height: var(--app-height, 100dvh);
    padding: 0 $grid-gutter;
    overflow-x: clip;

    @media (max-width: 768px) {
        padding: 0 10px;
    }
}

// The words are measured from here.
.info-text {
    position: relative;
}

// A word that is out of sight: gone to the eye, still there to be read out.
.info-word.away {
    opacity: 0;
}

// The space above the text stays at the top of the screen and the space
// below it stays at the bottom. On the plain page (no motion, or before the
// page is running) the text fades away under them, before it reaches the
// header or the bottom edge.
.info-head,
.info-foot {
    position: sticky;
    z-index: 1;
    pointer-events: none;
}

.info-head {
    --edge: calc(#{$grid-gutter} - 10px);
    --line: 1.12rem;

    top: 0;
    // The line the header is on, then two for the text to fade out over.
    height: calc(var(--edge) + var(--line) * 3);
    background: linear-gradient(to bottom, $color-bg calc(var(--edge) + var(--line) * 1.2), rgba($color-bg, 0));

    @media (max-width: 768px) {
        --edge: 10px;
        --line: 1.4rem;
    }
}

.info-foot {
    bottom: 0;
    height: 38vh;
    background: linear-gradient(to bottom, rgba($color-bg, 0), $color-bg 82%);
}

// When the words come and go by themselves, they arrive above the bottom
// edge and leave a line short of the header, so the lines in sight need no
// fading: the head only closes over a word still on its way out, across the
// line between the text and the header.
.info.alive {
    .info-head {
        background: linear-gradient(to bottom, $color-bg calc(var(--edge) + var(--line)), rgba($color-bg, 0) calc(var(--edge) + var(--line) * 2));
    }

    .info-foot {
        background: none;
    }
}

// The question about motion, small, at the foot of the screen.
.info-ask {
    position: fixed;
    left: 50%;
    bottom: calc(24px + env(safe-area-inset-bottom, 0px));
    z-index: 2;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 12px 16px;
    border-radius: 3px;
    background: $color-bg;
    font-size: 13px;
    line-height: 1;
    white-space: nowrap;

    .info-ask-actions {
        display: flex;
        gap: 12px;
    }

    button {
        padding: 0;
        border: 0;
        border-bottom: 0.5px solid currentcolor;
        background: none;
        color: inherit;
        font: inherit;
    }
}
</style>
