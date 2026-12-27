<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  label: { type: String, required: true },
  points: { type: Number, default: 0 },
  remaining: { type: Number, required: true },
  limit: { type: Number, required: true },
})
const emit = defineEmits(['clear', 'adjust', 'fill'])
const { t } = useI18n()
const atLimit = computed(() => props.remaining <= 0 || props.points >= props.limit)
function actionLabel(key) {
  return t('pokemonDetail.stepAria', { stat: props.label, action: t('pokemonDetail.' + key) })
}
</script>

<template>
  <div class="stepper">
    <button type="button" :disabled="!points" :title="t('pokemonDetail.clearAll')"
      :aria-label="actionLabel('clearAll')" @click="emit('clear')">−−</button>
    <button type="button" :disabled="!points"
      :aria-label="actionLabel('stepDec')" @click="emit('adjust', -1)">−</button>
    <span class="pts" aria-live="polite">{{ points }}</span>
    <button type="button" :disabled="atLimit"
      :aria-label="actionLabel('stepInc')" @click="emit('adjust', 1)">+</button>
    <button type="button" :disabled="atLimit" :title="t('pokemonDetail.fillAll')"
      :aria-label="actionLabel('fillAll')" @click="emit('fill')">++</button>
  </div>
</template>

<style scoped>
.stepper { display: inline-flex; align-items: center; gap: 4px; }
button {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 700;
}
button:hover:not(:disabled) { background: var(--accent-soft); color: var(--accent-text); }
button:disabled { opacity: .35; cursor: not-allowed; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pts {
  min-width: 2em;
  text-align: center;
  font-size: var(--fs-sm);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
@media (pointer: coarse), (max-width: 480px) {
  button { width: 44px; height: 44px; }
}
</style>
