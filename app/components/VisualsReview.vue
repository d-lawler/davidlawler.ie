<script setup lang="ts">
// Only on the page while developing: switch between the sets of media, and
// pick single files from any of them.
import { visualSets } from '~/composables/useVisualsReview'
import type { Visual } from '~/utils/visuals'

const { name, picks, added, show } = useVisualsReview()
type SetName = keyof typeof visualSets
const names = Object.keys(visualSets) as SetName[]

const picking = ref(false)
const from = ref<SetName>(name === 'picks' || name === 'added' ? names.find(key => visualSets[key].length)! : name)
const kind = ref<'all' | 'latest' | 'suggested' | 'loops' | 'stills'>('all')
const site = ref('')
// Loops with a newer version are hidden, unless they were picked before.
const older = ref(false)
const kinds = {
    all: () => true,
    latest: isLatest,
    suggested: (visual: Visual) => !!visual.suggested,
    loops: (visual: Visual) => !!(visual.video ?? visual.frames),
    stills: (visual: Visual) => !(visual.video ?? visual.frames),
}
const current = (key: SetName) => visualSets[key].filter(visual => older.value || !visual.replaced || picks.value.includes(visual.src))
const files = computed(() => current(from.value).filter(visual =>
    visual.src.split('/').pop()!.includes(site.value.trim().toLowerCase().replace(/\s+/g, '')) &&
    kinds[kind.value](visual)).sort((a, b) => Number(isLatest(b)) - Number(isLatest(a))))

const file = (src: string) => src.split('/').pop()!.replace('.webp', '')
const copied = ref(false)
async function copy() {
    await navigator.clipboard.writeText(picks.value.map(src => src.replace('/visuals-media/', '').replace('.webp', '')).join('\n'))
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
}

function hover(event: Event, on: boolean) {
    const video = (event.currentTarget as HTMLElement).querySelector('video')
    if (on) video?.play().catch(() => {})
    else video?.pause()
}
</script>

<template>
    <div class="review" @keydown.stop @wheel.stop>
        <div v-if="picking" class="panel">
            <div class="row">
                <button v-for="key in names" :key="key" :class="{ on: from === key }" :disabled="!visualSets[key].length" @click="from = key">
                    {{ key }} {{ current(key).length }}
                </button>
                <select v-model="kind" aria-label="Kind">
                    <option value="all">Loops and stills</option>
                    <option value="latest">Newest run</option>
                    <option value="suggested">Suggested</option>
                    <option value="loops">Loops only</option>
                    <option value="stills">Stills only</option>
                </select>
                <input v-model="site" type="search" placeholder="Site, e.g. joehart" aria-label="Filter by site">
                <label v-if="visualSets[from].some(visual => visual.replaced)" class="older"><input v-model="older" type="checkbox"> Show older versions</label>
            </div>
            <div class="files">
                <label v-for="visual in files" :key="visual.src" :class="{ picked: picks.includes(visual.src) }" @mouseenter="hover($event, true)" @mouseleave="hover($event, false)">
                    <video v-if="visual.video" :src="visual.video" :poster="visual.src" muted loop playsinline preload="none" />
                    <img v-else :src="visual.src" alt="" loading="lazy">
                    <span><input v-model="picks" type="checkbox" :value="visual.src"> {{ file(visual.src) }}</span>
                </label>
            </div>
        </div>
        <div class="row bar">
            <button v-for="key in names" :key="key" :class="{ on: name === key }" :disabled="!visualSets[key].length" @click="show(key)">{{ key }}</button>
            <button v-if="added" :class="{ on: name === 'added' }" @click="show('added')">just added {{ added }}</button>
            <button :class="{ on: name === 'picks' }" :disabled="!picks.length" @click="show('picks')">my picks {{ picks.length }}</button>
            <button @click="picking = !picking">{{ picking ? 'Close' : 'Pick files' }}</button>
            <button v-if="picks.length" @click="copy">{{ copied ? 'Copied' : 'Copy list' }}</button>
        </div>
    </div>
</template>

<style scoped lang="scss">
.review {
    position: absolute;
    inset: auto 0 0;
    z-index: 30;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 14px;
    line-height: 1.3;
    pointer-events: none;

    @media (max-width: 767px) { bottom: 80px; }
}

.row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    pointer-events: auto;
}

.bar { padding: 12px; }

button,
select,
input[type='search'] {
    padding: 6px 12px;
    border: 1px solid $color-text;
    border-radius: 99px;
    background: $color-bg;
    color: $color-text;
    font: inherit;

    &.on { background: $color-text; color: $color-bg; }
    &:disabled { opacity: 0.35; }
}

.panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: calc(100% - 40px);
    height: 70vh;
    padding: 16px;
    border: 1px solid $color-text;
    background: $color-bg;
    pointer-events: auto;
}

.files {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 16px;
    overflow: auto;
    overscroll-behavior: contain;
}

label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
    overflow-wrap: anywhere;
}

.older { flex-direction: row; align-items: center; }

img,
video {
    width: 100%;
    height: 130px;
    object-fit: contain;
    background: rgb(0 0 0 / 0.06);
}

.picked :is(img, video) { outline: 2px solid #00f; }
</style>
