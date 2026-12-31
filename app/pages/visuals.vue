<script setup lang="ts">
import { Ball, type Tile } from '~/lib/ball'
import { startMotion, type Motion } from '~/lib/motion'
import { visuals } from '~/data/visuals-main'

const tiles = visuals.map((visual): Tile => ({
    still: visual.src,
    loop: visual.video ?? '',
    frames: visual.frames,
    aspect: visual.width / visual.height,
    project: visual.project ?? visual.src,
}))

const canvasEl = ref<HTMLCanvasElement>()
const ball = shallowRef<Ball>()
// No WebGL: the visuals are a plain page instead.
const failed = ref(false)
const mode = ref<'scroll' | 'move'>('scroll')
const message = ref('')

function onKey(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const move = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key]
    if (!move) return
    event.preventDefault()
    ball.value?.nudge(move[0]!, move[1]!)
}

// Scroll moves the grid by hand; Move turns it with the phone.
let motion: Motion | undefined
const handsFree = useHandsFree()
let attempt = 0
let messageTimer: ReturnType<typeof setTimeout> | undefined
function stopMotion() {
    attempt++
    clearTimeout(messageTimer)
    motion?.stop()
    motion = undefined
    handsFree.value = false
}
watch(mode, async (next) => {
    stopMotion()
    const mine = attempt
    ball.value?.setMoving(next === 'move')
    if (next === 'scroll') return
    message.value = ''
    try {
        const started = await startMotion((...reading) => ball.value?.setDevice(...reading))
        if (mine === attempt) {
            motion = started
            handsFree.value = true
        }
        else started.stop()
    }
    catch (error) {
        if (mine !== attempt) return
        mode.value = 'scroll'
        message.value = (error as Error).message
        messageTimer = setTimeout(() => { message.value = '' }, 7000)
    }
}, { flush: 'sync' }) // sync keeps the permission request inside the tap

// Nobody sees the grid behind the fire.
watch(useIdle(), idle => ball.value?.rest(idle))

onMounted(() => {
    try {
        ball.value = new Ball(canvasEl.value!, tiles)
    }
    catch (error) {
        console.error(error)
        failed.value = true
        return
    }
    window.addEventListener('keydown', onKey)
})

onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey)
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
                aria-label="A grid of work. The arrow keys move around it."
            />
            <MoveSwitch v-model="mode" :message="message" />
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
