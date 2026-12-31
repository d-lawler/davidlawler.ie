<script setup lang="ts">
import { burn } from '~/lib/fire'

// Left alone for a while, the site catches fire. Anything the visitor does
// puts it out.
const IDLE = 10_000

const idle = useIdle()
const canvasEl = ref<HTMLCanvasElement>()
const handsFree = useHandsFree()

let timer: ReturnType<typeof setTimeout> | undefined
let putOut = () => {}

function wait() {
    clearTimeout(timer)
    timer = setTimeout(() => {
        if (handsFree.value || document.hidden) wait()
        else idle.value = true
    }, IDLE)
}

function wake() {
    idle.value = false
    wait()
}

// Browsers also send a mousemove when the page moves under a still mouse.
let mouse = ''
function onMouse(event: MouseEvent) {
    const at = `${event.screenX},${event.screenY}`
    if (at === mouse) return
    mouse = at
    wake()
}

// The key that puts the fire out does nothing else, unless it is a shortcut.
function onKey(event: KeyboardEvent) {
    if (idle.value && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        event.stopPropagation()
    }
    wake()
}

watch(canvasEl, (canvas) => {
    putOut()
    putOut = canvas ? burn(canvas) : () => {}
})

const listening = new AbortController()
onMounted(() => {
    // A screen full of flicker is not for everyone.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const options = { capture: true, passive: true, signal: listening.signal }
    for (const type of ['pointerdown', 'touchstart', 'touchmove', 'wheel']) window.addEventListener(type, wake, options)
    window.addEventListener('mousemove', onMouse, options)
    window.addEventListener('keydown', onKey, { capture: true, signal: listening.signal })
    document.addEventListener('visibilitychange', wake, options)
    wait()
})

onBeforeUnmount(() => {
    listening.abort()
    clearTimeout(timer)
    putOut()
})
</script>

<template>
    <Transition name="fire">
        <canvas v-if="idle" ref="canvasEl" class="fire" aria-hidden="true" />
    </Transition>
</template>

<style scoped lang="scss">
// Over the page, but under the header.
.fire {
    position: fixed;
    inset: 0;
    z-index: 90;
    width: 100%;
    height: 100%;
    background: #000;
    image-rendering: pixelated;
}

.fire-enter-active {
    transition: opacity 0.6s ease;
}

// Still there for a moment, so the tap that puts it out lands on nothing else.
.fire-leave-active {
    transition: opacity 0.4s ease;
}

.fire-enter-from,
.fire-leave-to {
    opacity: 0;
}
</style>
