<script setup>
// 一個能量的小方塊圖示。有圖檔的類型顯示圖示，沒有的（無色）用文字方塊。
import { computed } from 'vue'
import { usePlakoroText } from '../game/usePlakoroText.js'

const props = defineProps({
  type: { type: String, required: true },
  size: { type: String, default: 'md' }, // sm | md | lg
})
const { typeLabel, typeShort } = usePlakoroText()

const images = import.meta.glob('../assets/energy/*.png', { eager: true, import: 'default' })
const src = computed(() => images[`../assets/energy/${props.type}.png`] ?? null)
const px = computed(() => ({ sm: 20, md: 26, lg: 34 })[props.size] ?? 26)
</script>

<template>
  <img
    v-if="src"
    class="pk-pip pk-pip--img"
    :class="`pk-pip--${size}`"
    :src="src"
    :alt="typeLabel(type)"
    :title="typeLabel(type)"
    :width="px"
    :height="px"
  >
  <span v-else class="pk-pip" :class="[`pk-pip--${type}`, `pk-pip--${size}`]" role="img" :aria-label="typeLabel(type)">
    <span aria-hidden="true">{{ typeShort(type) }}</span>
  </span>
</template>

<style scoped>
.pk-pip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 800;
  line-height: 1;
  vertical-align: middle;
  color: #1c1d22;
  background: var(--type-normal);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.18);
}
.pk-pip--img { box-shadow: none; background: none; object-fit: contain; }
.pk-pip--sm { width: 20px; height: 20px; font-size: 0.66rem; border-radius: 4px; }
.pk-pip--lg { width: 34px; height: 34px; font-size: 0.95rem; border-radius: 8px; }
</style>
