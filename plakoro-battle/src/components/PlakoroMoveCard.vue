<script setup>
// 招式卡：選招式頁與對戰畫面共用。可點選時是按鈕，否則只是資訊卡。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import EnergyPip from './EnergyPip.vue'
import FaceIcon from './FaceIcon.vue'
import RichText from './RichText.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { faceGroupRate } from '../game/probability.js'
import { charWeights } from '../game/settings.js'

const props = defineProps({
  move: { type: Object, required: true },
  selectable: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  /** 不能選的原因，或其他要顯示在卡片上的註記 */
  note: { type: String, default: '' },
  /** 能量檢定成功率（0～1）；不給就不顯示 */
  energyRate: { type: Number, default: null },
  compact: { type: Boolean, default: false },
})
defineEmits(['select'])

const { t } = useI18n()
const { moveLabel, typeLabel, effectsText } = usePlakoroText()

const percent = (rate) => Math.round(rate * 100)
// 「角色骰共擲 N 次」這類只影響流程的效果也要顯示，所以不過濾
const baseText = computed(() => (props.move.baseEffects.length ? effectsText(props.move.baseEffects) : ''))
</script>

<template>
  <component
    :is="selectable ? 'button' : 'div'"
    class="pk-move"
    :class="{ 'pk-move--selected': selected, 'pk-move--disabled': disabled, 'pk-move--compact': compact, 'pk-move--button': selectable }"
    :type="selectable ? 'button' : undefined"
    :disabled="selectable ? disabled : undefined"
    :aria-pressed="selectable ? selected : undefined"
    @click="selectable && !disabled && $emit('select', move.id)"
  >
    <span class="pk-move__head">
      <EnergyPip v-if="move.type" :type="move.type" size="sm" />
      <span class="pk-move__name">{{ moveLabel(move) }}</span>
      <span class="pk-move__damage" :aria-label="`${t('plakoro.damage')} ${move.damage ?? t('plakoro.noDamage')}`">
        {{ move.damage ?? t('plakoro.noDamage') }}
      </span>
    </span>

    <span v-if="move.cost.length" class="pk-move__cost">
      <span class="pk-move__label">{{ t('plakoro.cost') }}</span>
      <EnergyPip v-for="(c, i) in move.cost" :key="i" :type="c" size="sm" />
      <span v-if="energyRate !== null" class="pk-move__rate">{{ t('plakoro.energyRate', { p: percent(energyRate) }) }}</span>
    </span>

    <span v-if="baseText" class="pk-move__line">
      <span class="pk-move__label">{{ t('plakoro.baseEffect') }}</span><RichText :text="baseText" />
    </span>
    <span v-for="(g, i) in move.dice" :key="i" class="pk-move__line">
      <span class="pk-move__faces"><FaceIcon v-for="(face, j) in g.faces" :key="j" :face="face" size="sm" /><span class="pk-move__pct">{{ percent(faceGroupRate(g.faces, charWeights)) }}%</span></span>
      <RichText :text="effectsText(g.effects)" />
    </span>

    <span v-if="note" class="pk-move__note">{{ note }}</span>
    <span v-if="move.type" class="sr-only">{{ typeLabel(move.type) }}</span>
  </component>
</template>

<style scoped>
.pk-move {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  padding: 12px 14px;
  text-align: left;
  font: inherit;
  color: var(--text-primary);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.pk-move--button { cursor: pointer; transition: border-color 0.15s, background 0.15s, transform 0.15s; }
.pk-move--button:hover:not(:disabled) { background: var(--bg-card-hover); border-color: var(--border-light); }
.pk-move--button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-move--selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; background: var(--accent-soft); }
.pk-move--disabled { opacity: 0.55; cursor: not-allowed; }
.pk-move--compact { padding: 8px 10px; gap: 4px; font-size: var(--fs-md); }

.pk-move__head { display: flex; align-items: center; gap: 8px; }
.pk-move__name { flex: 1; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
.pk-move__damage { font-size: var(--fs-lg); font-weight: 800; color: var(--accent-text); font-variant-numeric: tabular-nums; }
.pk-move__cost { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.pk-move__label { margin-right: 4px; font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); }
.pk-move__rate { margin-left: auto; font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.pk-move__line { font-size: var(--fs-sm); line-height: 1.45; color: var(--text-secondary); }
.pk-move__faces { display: inline-block; margin-right: 6px; }
.pk-move__pct { margin-left: 4px; font-weight: 600; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
.pk-move__note { align-self: flex-start; padding: 2px 8px; font-size: var(--fs-xs); font-weight: 700; color: var(--warning); border: 1px solid currentColor; border-radius: 999px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
