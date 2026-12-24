<script setup lang="ts">
// The footer from the Studio Kandy site: on a phone, choose between moving
// the grid by hand and turning it with the phone. Computers do not show it.
const model = defineModel<'scroll' | 'move'>({ required: true })
defineProps<{ message: string }>()

const moving = computed({
    get: () => model.value === 'move',
    set: (on) => { model.value = on ? 'move' : 'scroll' },
})
</script>

<template>
    <footer class="move-switch">
        <p v-if="message" role="status">{{ message }}</p>
        <!-- A click counts as the tap that iPhones need before they ask about motion. -->
        <GummySwitch v-model="moving" left="Scroll" right="Move" label="Move the phone to look around" />
    </footer>
</template>

<style scoped lang="scss">
.move-switch {
    position: absolute;
    inset: auto 0 0;
    z-index: 20;
    display: none;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 0 10px calc(18px + env(safe-area-inset-bottom, 0px));
    font-size: 15px;
    font-weight: 400;
    line-height: 1.25;
    pointer-events: none;

    @media (max-width: 767px), (hover: none) and (pointer: coarse) {
        display: flex;
    }
}

p {
    max-width: 34ch;
    padding: 12px 16px;
    background: $color-text;
    color: $color-bg;
    text-align: center;
}
</style>
