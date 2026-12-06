<script setup>
// 雙能量晶片：一片晶片上有兩個能量，斜切成左上、右下兩半。
import { computed } from 'vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { chipBackground, energyGlyph } from '../game/energyArt.js'

const props = defineProps({
  /** 兩個能量類型，[左上, 右下] */
  types: { type: Array, required: true },
  size: { type: String, default: 'md' }, // sm | md | lg
})
const { typeLabel } = usePlakoroText()
const label = computed(() => props.types.map(typeLabel).join(' + '))
</script>

<template>
  <span class="pk-chip2" :class="`pk-chip2--${size}`" :style="{ background: chipBackground(types[0], types[1]) }" role="img" :aria-label="label" :title="label">
    <img class="pk-chip2__glyph pk-chip2__glyph--a" :src="energyGlyph(types[0])" alt="">
    <img class="pk-chip2__glyph pk-chip2__glyph--b" :src="energyGlyph(types[1])" alt="">
  </span>
</template>

<style scoped>
.pk-chip2 {
  --s: 34px;
  position: relative; display: inline-block; flex: none; width: var(--s); height: var(--s);
  vertical-align: middle; overflow: hidden; border-radius: 22%;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.18);
}
.pk-chip2--sm { --s: 26px; }
.pk-chip2--lg { --s: 44px; }
.pk-chip2__glyph { position: absolute; width: 52%; height: 52%; }
.pk-chip2__glyph--a { top: 3%; left: 3%; }
.pk-chip2__glyph--b { right: 3%; bottom: 3%; }
</style>
