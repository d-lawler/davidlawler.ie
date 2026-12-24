<script setup lang="ts">
import type { Visual } from '~/utils/visuals'

// An opened visual at full quality, laid exactly over the tile that grew
// into its place, with the playback bar from the Studio Kandy site below it.
const props = defineProps<{
    visual: Visual
    // Where the tile's loop had got to, in seconds.
    startAt: number
    size: { width: number, height: number }
}>()
const emit = defineEmits<{ close: [] }>()

const videoEl = ref<HTMLVideoElement>()
const closeEl = ref<HTMLButtonElement>()
const ready = ref(false)
const paused = ref(false)
const progress = ref(0)

function begin() {
    const video = videoEl.value!
    video.currentTime = props.startAt % (video.duration || 1)
    // Someone who prefers less motion starts it themselves.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) paused.value = true
    else video.play().catch(() => { paused.value = true })
}

function toggle() {
    const video = videoEl.value!
    if (video.paused) video.play().catch(() => {})
    else video.pause()
}

function seek(event: Event) {
    const video = videoEl.value!
    if (video.duration) video.currentTime = Number((event.target as HTMLInputElement).value) * video.duration
}

// Every frame, so the marker glides along the line instead of ticking.
let raf = 0
function update() {
    const video = videoEl.value
    if (video?.duration) progress.value = video.currentTime / video.duration
    raf = requestAnimationFrame(update)
}

onMounted(() => {
    closeEl.value?.focus({ preventScroll: true })
    if (props.visual.video) update()
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
    <section class="viewer" aria-label="Opened piece" @click.self="emit('close')">
        <video
            v-if="visual.video"
            ref="videoEl"
            :src="visual.video"
            :class="{ ready }"
            :style="{ width: `${size.width}px`, height: `${size.height}px` }"
            muted
            loop
            playsinline
            preload="auto"
            @loadedmetadata="begin"
            @seeked="ready = true"
            @playing="ready = true"
            @play="paused = false"
            @pause="paused = true"
            @click="toggle"
        />
        <img
            v-else
            :src="visual.src"
            alt=""
            draggable="false"
            :class="{ ready }"
            :style="{ width: `${size.width}px`, height: `${size.height}px` }"
            @load="ready = true"
            @click="emit('close')"
        >
        <div class="bar">
            <template v-if="visual.video">
                <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.0001"
                    :value="progress"
                    :style="{ '--played': progress }"
                    aria-label="Position in the video"
                    @input="seek"
                >
                <button type="button" @click="toggle">{{ paused ? 'PLAY' : 'PAUSE' }}</button>
            </template>
            <button ref="closeEl" type="button" class="close" @click="emit('close')">CLOSE</button>
        </div>
    </section>
</template>

<style scoped lang="scss">
.viewer {
    position: absolute;
    inset: 0;
    z-index: 10;
}

// Centred, where the grid leaves the tile it grew from.
video,
img {
    position: absolute;
    left: 50%;
    top: 50%;
    max-width: none;
    transform: translate(-50%, -50%);
    opacity: 0;

    &.ready {
        opacity: 1;
        transition: opacity 0.25s;
    }
}

.bar {
    position: absolute;
    inset: auto 0 0;
    display: flex;
    align-items: end;
    height: 56px;
    padding: 0 $grid-gutter calc(4px + env(safe-area-inset-bottom, 0px));
    box-sizing: content-box;
    font-size: 16px;
    line-height: 1;
    pointer-events: none;
    animation: bar-in 0.3s;

    @media (max-width: 768px) {
        padding-inline: 10px;
        font-size: 15px;
    }
}

@keyframes bar-in {
    from {
        opacity: 0;
    }
}

button {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    pointer-events: auto;
}

.close {
    margin-left: auto;
}

// The line runs edge to edge, dark up to the dot and faint after it.
input {
    --dot: 14px;
    --at: calc(var(--dot) / 2 + (100% - var(--dot)) * var(--played));

    position: absolute;
    inset: -14px 0 auto;
    width: 100%;
    height: 28px;
    margin: 0;
    appearance: none;
    pointer-events: auto;
    background: linear-gradient(to right, $color-text var(--at), rgba($color-text, 0.2) var(--at)) center / 100% 2px no-repeat;

    &::-webkit-slider-thumb {
        appearance: none;
        width: var(--dot);
        height: var(--dot);
        border-radius: 50%;
        background: $color-text;
    }

    &::-moz-range-thumb {
        width: var(--dot);
        height: var(--dot);
        border: 0;
        border-radius: 50%;
        background: $color-text;
    }
}
</style>
