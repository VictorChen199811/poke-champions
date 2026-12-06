<script setup>
import { computed } from 'vue'
import { usePlakoroText } from '../game/usePlakoroText.js'

const props = defineProps({
  face: { type: String, required: true, validator: (value) => ['stand', 'left', 'right', 'handstand', 'back', 'front'].includes(value) },
  size: { type: String, default: 'md', validator: (value) => ['sm', 'md'].includes(value) },
})

const images = import.meta.glob('../assets/faces/*.png', { eager: true, import: 'default' })
const src = computed(() => images[`../assets/faces/${props.face}.png`])
const dimension = computed(() => props.size === 'sm' ? 20 : 28)
const { faceLabel } = usePlakoroText()
const label = computed(() => faceLabel(props.face))
</script>

<template>
  <img class="face-icon" :src="src" :alt="label" :title="label" :width="dimension" :height="dimension">
</template>

<style scoped>
.face-icon { border-radius: 3px; vertical-align: middle; }
.face-icon + .face-icon { margin-left: 3px; }
</style>
