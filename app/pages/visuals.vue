<script setup lang="ts">
import { Ball, type Tile } from '~/lib/ball'
import { startMotion, type Motion } from '~/lib/motion'
import { visuals as live, type Visual } from '~/utils/visuals'

useHead({
    title: 'David Lawler',
})

// While developing, the bar at the foot of the page chooses what is shown.
const reviewing = import.meta.dev
const visuals = reviewing && import.meta.client ? useVisualsReview().shown : live

const tiles = visuals.map((visual): Tile => ({
    still: visual.src,
    loop: visual.video ?? '',
    frames: visual.frames,
    aspect: visual.width / visual.height,
    project: visual.project ?? visual.src,
}))

const canvasEl = ref<HTMLCanvasElement>()
const ball = shallowRef<Ball>()
// The visual that is open, where its loop had got to, and whether its tile
// has finished growing into place.
const opened = shallowRef<Visual>()
const startAt = ref(0)
const settled = ref(false)
// No WebGL: the visuals are a plain page instead.
const failed = ref(false)
const mode = ref<'scroll' | 'move'>('scroll')
const message = ref('')

// Small pictures are not blown up further than this.
const ENLARGE = 1.6

// How big a visual is once open, in px. It keeps clear of the header above
// and the playback line below.
function openSize(visual: Visual) {
    const styles = getComputedStyle(document.documentElement)
    const line = parseFloat(styles.fontSize) * (innerWidth <= 768 ? 1.4 : 1.12)
    const clear = line + 38
    const side = innerWidth <= 768 ? 10 : 20
    const scale = Math.min((innerWidth - side * 2) / visual.width, (innerHeight - clear * 2) / visual.height, ENLARGE)
    return { width: visual.width * scale, height: visual.height * scale }
}
const size = ref({ width: 0, height: 0 })
function measure() {
    if (opened.value) size.value = openSize(opened.value)
}

// Whether a piece opens, by a click, a tap or Enter. Off while the images are
// being worked on.
const CAN_OPEN: boolean = false

let current = -1
// Opened with the keyboard, which is then handed back to the grid on closing.
let byKey = false
function open(index: number | null, key = false) {
    if (!CAN_OPEN || index === null || !ball.value) return
    current = index
    byKey = key
    opened.value = visuals[ball.value.tileOf(index)]
    settled.value = false
    measure()
    ball.value.open(index)
}

function close() {
    if (!opened.value) return
    opened.value = undefined
    settled.value = false
    ball.value?.close()
    if (byKey) canvasEl.value?.focus({ preventScroll: true })
}

function onKey(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape') return close()
    if (opened.value) return
    if (event.key === 'Enter' && event.target === canvasEl.value) return open(ball.value?.middle ?? null, true)
    const move = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key]
    if (!move) return
    event.preventDefault()
    ball.value?.nudge(move[0]!, move[1]!)
}

// Scroll moves the grid by hand; Move turns it with the phone.
let motion: Motion | undefined
let attempt = 0
let messageTimer: ReturnType<typeof setTimeout> | undefined
function stopMotion() {
    attempt++
    clearTimeout(messageTimer)
    motion?.stop()
    motion = undefined
}
watch(mode, async (next) => {
    stopMotion()
    const mine = attempt
    ball.value?.setMoving(next === 'move')
    if (next === 'scroll') return
    message.value = ''
    try {
        const started = await startMotion((...reading) => ball.value?.setDevice(...reading))
        if (mine === attempt) motion = started
        else started.stop()
    }
    catch (error) {
        if (mine !== attempt) return
        mode.value = 'scroll'
        message.value = (error as Error).message
        messageTimer = setTimeout(() => { message.value = '' }, 7000)
    }
}, { flush: 'sync' }) // sync keeps the permission request inside the tap

onMounted(() => {
    try {
        ball.value = new Ball(canvasEl.value!, tiles, {
            onOpened: () => {
                if (!opened.value) return
                startAt.value = ball.value!.timeOf(current)
                settled.value = true
            },
            heightOf: tile => openSize(visuals[tile]!).height,
        })
    }
    catch (error) {
        console.error(error)
        failed.value = true
        return
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', measure)
})

onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('resize', measure)
    stopMotion()
    ball.value?.destroy()
})
</script>

<template>
    <div class="visuals" :class="{ failed }">
        <ul v-if="failed" class="visuals-list">
            <li v-for="visual in visuals" :key="visual.src">
                <img :src="visual.src" :width="visual.width" :height="visual.height" alt="" loading="lazy">
            </li>
        </ul>
        <template v-else>
            <canvas
                ref="canvasEl"
                tabindex="0"
                role="application"
                :aria-label="`A grid of work. The arrow keys move around it${CAN_OPEN ? ', and Enter opens the piece in the middle' : ''}.`"
                @click="open(ball?.pickAt($event.clientX, $event.clientY) ?? null)"
            />
            <VisualViewer v-if="opened && settled" :visual="opened" :start-at="startAt" :size="size" @close="close" />
            <!-- What was chosen is only known in the browser. -->
            <ClientOnly v-if="reviewing"><LazyVisualsReview /></ClientOnly>
            <MoveSwitch v-show="!opened" v-model="mode" :message="message" />
        </template>
    </div>
</template>

<style scoped lang="scss">
.visuals {
    position: fixed;
    inset: 0;
    z-index: 1;
    overflow: hidden;
    background: $color-bg;
    user-select: none;

    &.failed {
        overflow: auto;
        touch-action: pan-y;
    }
}

canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;

    &:focus-visible {
        // The grid covers the wash that marks everything else, so it has a line,
        // just inside the edge of the screen.
        outline: 1px solid $color-focus-line;
        outline-offset: -1px;
    }
}

.visuals-list {
    columns: 4 200px;
    column-gap: $grid-gutter;
    padding: 2.5rem $grid-gutter $grid-gutter;

    img {
        width: 100%;
        height: auto;
        margin-bottom: $grid-gutter;
    }
}
</style>
