<script setup>
// 一個能量的小方塊圖示：底色代表類型，文字是類型短標。
import { usePlakoroText } from '../game/usePlakoroText.js'

defineProps({
  type: { type: String, required: true },
  size: { type: String, default: 'md' }, // sm | md | lg
})
const { typeLabel, typeShort } = usePlakoroText()
</script>

<template>
  <span class="pk-pip" :class="[`pk-pip--${type}`, `pk-pip--${size}`]" role="img" :aria-label="typeLabel(type)">
    <span aria-hidden="true">{{ typeShort(type) }}</span>
  </span>
</template>

<style scoped>
.pk-pip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 1.6rem;
  height: 1.6rem;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 800;
  line-height: 1;
  color: #fff;
  background: var(--pip-bg, var(--type-normal));
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.18);
}
.pk-pip--sm { width: 1.25rem; height: 1.25rem; font-size: 0.66rem; border-radius: 4px; }
.pk-pip--lg { width: 2.1rem; height: 2.1rem; font-size: 0.95rem; border-radius: 8px; }

/* 底色沿用站內屬性色；淺底配深字、深底配白字，對比皆 ≥ 4.5:1 */
.pk-pip--grass { --pip-bg: var(--type-grass); color: #10230e; }
.pk-pip--fire { --pip-bg: var(--type-fire); color: #2a1300; }
.pk-pip--water { --pip-bg: #2f6fb5; }
.pk-pip--electric { --pip-bg: var(--type-electric); color: #2a2200; }
.pk-pip--psychic { --pip-bg: #c2405a; }
.pk-pip--fighting { --pip-bg: #b02f58; }
.pk-pip--dark { --pip-bg: #4a4556; }
.pk-pip--steel { --pip-bg: #3f6f80; }
.pk-pip--flying { --pip-bg: var(--type-flying); color: #101a33; }
.pk-pip--dragon { --pip-bg: var(--type-dragon); }
.pk-pip--normal { --pip-bg: var(--type-normal); color: #1c1d22; }
</style>
