<script setup>
// 能量骰的一個面：單能量或雙能量都由這個元件顯示，兩者永遠同樣大小。
// 雙能量晶片斜切成左上、右下兩半；編輯時（halves）兩半各自是可以點的按鈕。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import EnergyPip from './EnergyPip.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { chipBackground, energyGlyph } from '../game/energyArt.js'

const props = defineProps({
  /** 這一面的能量：1 個（固定面、單能量晶片）或 2 個（雙能量晶片，[左上, 右下]） */
  energies: { type: Array, required: true },
  size: { type: String, default: 'md' }, // sm | md | lg，和 EnergyPip 的尺寸相同
  /** 雙能量的兩半做成按鈕，點了會送出 pick-half(0 或 1) */
  halves: { type: Boolean, default: false },
  /** 目前選中的那一半（0 或 1），沒有選中是 null */
  selectedHalf: { type: Number, default: null },
  /** 兩半按鈕的無障礙名稱開頭，例如「第 1 顆 雙能量 1」 */
  label: { type: String, default: '' },
})
defineEmits(['pick-half'])

const { t } = useI18n()
const { typeLabel } = usePlakoroText()
const double = computed(() => props.energies.length === 2)
const title = computed(() => props.energies.map(typeLabel).join(' + '))
</script>

<template>
  <EnergyPip v-if="!double" :type="energies[0]" :size="size" />
  <span
    v-else
    class="pk-eface"
    :class="`pk-eface--${size}`"
    :style="{ background: chipBackground(energies[0], energies[1]) }"
    :role="halves ? undefined : 'img'"
    :aria-label="halves ? undefined : title"
    :title="halves ? undefined : title"
  >
    <template v-for="h in [0, 1]" :key="h">
      <button
        v-if="halves"
        type="button"
        class="pk-eface__half"
        :class="[`pk-eface__half--${h}`, { 'pk-eface__half--on': selectedHalf === h }]"
        :aria-pressed="selectedHalf === h"
        :aria-label="`${label}-${h + 1}${t('site.labelSep')}${typeLabel(energies[h])}`"
        @click="$emit('pick-half', h)"
      >
        <img :src="energyGlyph(energies[h])" alt="">
      </button>
      <img v-else class="pk-eface__half" :class="`pk-eface__half--${h}`" :src="energyGlyph(energies[h])" alt="">
    </template>
  </span>
</template>

<style scoped>
/* 尺寸要和 EnergyPip 一致：sm 20、md 26、lg 34 */
.pk-eface {
  --s: 26px;
  position: relative; display: inline-block; flex: none; width: var(--s); height: var(--s);
  vertical-align: middle; overflow: hidden; border-radius: 6px;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.18);
}
.pk-eface--sm { --s: 20px; border-radius: 4px; }
.pk-eface--lg { --s: 34px; border-radius: 8px; }
.pk-eface__half { position: absolute; width: 54%; height: 54%; padding: 0; background: transparent; border: 0; }
.pk-eface__half img { display: block; width: 100%; height: 100%; }
.pk-eface__half--0 { top: 0; left: 0; }
.pk-eface__half--1 { right: 0; bottom: 0; }
button.pk-eface__half { cursor: pointer; border-radius: 5px; }
button.pk-eface__half:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
.pk-eface__half--on { background: rgba(0, 0, 0, 0.3); box-shadow: inset 0 0 0 2px #fff; }
</style>
