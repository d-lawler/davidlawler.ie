<script setup lang="ts">
import { endlessText } from '~/utils/endlessText'
import { letterEntrances, wholeWordEntrances } from '~/utils/entrances'
import { story } from '~/utils/story'

// The paragraphs, each as its words.
const paragraphs = story.map(paragraph => paragraph.split(' '))

const words = paragraphs.flat()
// Where each paragraph's first word comes among all of them.
const starts = paragraphs.map((_, n) => paragraphs.slice(0, n).reduce((sum, paragraph) => sum + paragraph.length, 0))

// Once the page is running, the text is there this many times over, so that
// it can go round for ever. Two would do on most screens; a third covers
// tall ones, where the text is shorter than the window.
const COPIES = 3

const textEl = ref<HTMLElement>()
const headEl = ref<HTMLElement>()

// Set once the words are coming and going by themselves.
const alive = ref(false)

const copies = computed(() => alive.value ? COPIES : 1)

// The words that arrive letter by letter, counted through all the copies. They are picked once the page is
// running, so the server and the browser first draw the same plain text.
const lettered = ref(new Set<number>())

// Read is the page of text; Listen has it read out loud, a line at a time.
const mode = ref<'read' | 'listen'>('read')
const listenEl = ref<{ start: () => void, stop: () => void }>()
const message = ref('')
let messageTimer: ReturnType<typeof setTimeout> | undefined
function tell(text: string, time: number) {
    clearTimeout(messageTimer)
    message.value = text
    messageTimer = setTimeout(() => { message.value = '' }, time)
}
watch(mode, (next) => {
    message.value = ''
    if (next === 'listen') {
        listenEl.value?.start()
    }
    else {
        listenEl.value?.stop()
    }
}, { flush: 'sync' }) // sync keeps the voice inside the tap, or it is not allowed to speak

function noVoice() {
    mode.value = 'read'
    tell('This browser has no voice to read with.', 7000)
}

let scroller: ReturnType<typeof endlessText> | undefined
let left = false
onBeforeUnmount(() => {
    left = true
    clearTimeout(messageTimer)
    scroller?.stop()
})
watch(mode, () => scroller?.modeChanged())

onMounted(async () => {
    // Without motion, the text is a plain page.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // As on the home page, a word of more than one letter has the same
    // chance of arriving by its letters as there are entrances that do.
    const byLetter = letterEntrances.length / (letterEntrances.length + wholeWordEntrances.length)
    lettered.value = new Set(Array.from({ length: COPIES }, () => words).flat().flatMap((word, i) => word.length > 1 && Math.random() < byLetter ? [i] : []))
    alive.value = true
    await nextTick()
    if (left) return

    scroller = endlessText(textEl.value!, headEl.value!, () => mode.value === 'read')
    await fontsIn()
    if (!left) scroller.start()
})
</script>

<template>
    <div class="info" :class="{ alive, listening: mode === 'listen' }">
        <div ref="headEl" class="info-head" aria-hidden="true" />
        <div ref="textEl" class="info-text">
            <!-- The copies are for going round; only the first is read out. -->
            <div v-for="copy in copies" :key="copy" class="info-copy" :aria-hidden="copy > 1 || undefined">
                <p v-for="(paragraph, n) in paragraphs" :key="n">
                    <template v-for="(word, i) in paragraph" :key="i"><span class="word info-word"><template v-if="lettered.has((copy - 1) * words.length + starts[n]! + i)">
                        <!-- Letters are for the animation; screen readers get the whole word. -->
                        <span aria-hidden="true"><span v-for="(char, c) in word" :key="c" class="char">{{ char }}</span></span>
                        <span class="sr-only">{{ word }}</span>
                    </template><template v-else>{{ word }}</template></span>{{ ' ' }}</template>
                </p>
            </div>
        </div>
        <div class="info-foot" aria-hidden="true" />
        <!-- Outside the page, whose way in would otherwise carry them along. -->
        <ClientOnly>
            <Teleport to="body">
                <InfoListen ref="listenEl" :words="words" @fail="noVoice" />
                <Transition name="fade" appear>
                    <ReadSwitch v-model="mode" :message="message" />
                </Transition>
            </Teleport>
        </ClientOnly>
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
    // The page keeps its own place when the text goes round.
    overflow-anchor: none;

    @media (max-width: 768px) {
        padding: 0 10px;
    }
}

// The words are measured from here, and the copies of the text take turns
// (by `order`) at being first.
.info-text {
    position: relative;
    display: flex;
    flex-direction: column;
}

// An empty line before the text comes round again.
.info.alive .info-copy {
    padding-bottom: 1lh;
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

// When the words come and go by themselves, they leave on their way up to the
// header, and the head is only a veil over them: nearly solid at the very top
// of the screen, and clear where the first line settles.
.info.alive {
    .info-head {
        background: linear-gradient(to bottom, rgba($color-bg, 0.9), rgba($color-bg, 0) var(--veil, 100%));
    }

    .info-foot {
        background: none;
    }
}

// Without motion the words do not leave by themselves.
.info.listening:not(.alive) .info-text {
    visibility: hidden;
}
</style>
