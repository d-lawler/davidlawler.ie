<script setup lang="ts">
// The switch from the Studio Kandy site: two words, and a flat black knob that
// slides under the one that is on.
const on = defineModel<boolean>({ required: true })
defineProps<{ left: string, right: string, label: string }>()
</script>

<template>
    <button type="button" role="switch" :aria-checked="on" :aria-label="label" @click="on = !on">
        <span class="knob" />
        <span>{{ left }}</span>
        <span>{{ right }}</span>
    </button>
</template>

<style scoped lang="scss">
button {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    width: 196px;
    height: 48px;
    padding: 4px;
    border: 0;
    border-radius: 24px;
    background: rgb(120 120 120 / 0.24);
    color: $color-text;
    pointer-events: auto;
    backdrop-filter: blur(14px) saturate(1.6);
    scale: 0.85;
    transform-origin: 50% 100%;

    // Keeps the touch area full height, though the switch is drawn smaller.
    &::before {
        content: '';
        position: absolute;
        inset: -5px;
    }

    // The focus mark is square: it goes around the switch, not along it.
    &:focus-visible {
        border-radius: 24px;
        background: rgb(120 120 120 / 0.24) !important;

        &::before {
            background: $color-focus-fill;
        }
    }

    > span:not(.knob) {
        position: relative;
        text-align: center;
        transition: color 0.25s;
    }

    // The word on the knob.
    &[aria-checked='false'] > .knob + span,
    &[aria-checked='true'] > span:last-child {
        color: $color-bg;
    }
}

// Flat black. It stretches as it slides, then settles.
.knob {
    position: absolute;
    inset: 4px auto 4px 4px;
    width: calc(50% - 4px);
    border-radius: 20px;
    background: #000;
    transition: translate 0.42s cubic-bezier(0.3, 1.35, 0.5, 1);
}

[aria-checked='true'] .knob {
    translate: 100% 0;
    animation: squash-on 0.42s;
}

[aria-checked='false'] .knob {
    animation: squash-off 0.42s;
}

// Two names for one movement, so it plays again each way.
@keyframes squash-on {
    40% { scale: 1.16 0.84; }
    75% { scale: 0.96 1.04; }
}

@keyframes squash-off {
    40% { scale: 1.16 0.84; }
    75% { scale: 0.96 1.04; }
}

@media (prefers-reduced-motion: reduce) {
    .knob {
        transition: none;
        animation: none !important;
    }
}
</style>
