<script setup lang="ts">
// The foot of /info: read the text, or listen to it. The same switch as on
// /visuals, but on computers too.
const model = defineModel<'read' | 'listen'>({ required: true })
defineProps<{ message: string }>()

const listening = computed({
    get: () => model.value === 'listen',
    set: (on) => { model.value = on ? 'listen' : 'read' },
})
</script>

<template>
    <footer class="read-switch">
        <Transition name="fade">
            <p v-if="message" role="status">{{ message }}</p>
        </Transition>
        <GummySwitch v-model="listening" left="Read" right="Listen" label="Listen to the text" />
    </footer>
</template>

<style scoped lang="scss">
.read-switch {
    position: fixed;
    inset: auto 0 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0 10px calc(18px + env(safe-area-inset-bottom, 0px));
    font-size: 15px;
    font-weight: 400;
    line-height: 1.25;
    pointer-events: none;
}

// What went wrong, in the corner. Drawn like the switch when it is off: the same size, grey
// and blur (see GummySwitch).
p {
    position: absolute;
    right: $grid-gutter;
    bottom: calc(18px + env(safe-area-inset-bottom, 0px));
    display: grid;
    place-items: center;
    width: 196px;
    height: 48px;
    margin: 0;
    padding: 0 16px;
    border-radius: 24px;
    background: rgb(120 120 120 / 0.24);
    color: $color-text;
    text-align: center;
    backdrop-filter: blur(14px) saturate(1.6);
    scale: 0.85;
    transform-origin: 100% 100%;

    @media (max-width: 768px) {
        right: 10px;
    }

    // No room beside the switch: just above it.
    @media (max-width: 560px) {
        bottom: calc(70px + env(safe-area-inset-bottom, 0px));
    }
}
</style>
