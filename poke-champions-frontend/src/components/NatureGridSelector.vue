<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  NATURE_GRID,
  NATURE_DEFS,
} from '../constants/pokemonNatures'

const { t } = useI18n()

const headerDec = computed(() => [
  t('pokemon.stats.attack'),
  t('pokemon.stats.defense'),
  t('pokemon.stats.specialAttack'),
  t('pokemon.stats.specialDefense'),
  t('pokemon.stats.speed'),
])

const headerInc = computed(() => [
  t('pokemon.stats.attack'),
  t('pokemon.stats.defense'),
  t('pokemon.stats.specialAttack'),
  t('pokemon.stats.specialDefense'),
  t('pokemon.stats.speed'),
])

const props = defineProps({
  modelValue: {
    type: String,
    default: 'serious',
  },
})

const emit = defineEmits(['update:modelValue'])

function selectNature(id) {
  if (!id) return
  emit('update:modelValue', id)
}

function labelFor(id) {
  if (!id) return ''
  return t('pokemon.natures.' + id)
}
</script>

<template>
  <div class="nature-panel">
    <div class="nature-panel-header">
      <span translate="no" class="material-symbols-rounded" style="font-size: 20px; color: var(--accent-text)" aria-hidden="true">psychology</span>
      <span class="nature-panel-title">{{ t('natureGrid.title') }}</span>
    </div>
    <div class="nature-grid" role="grid" :aria-label="t('natureGrid.title')">
      <div class="nature-corner" aria-hidden="true" />
      <div
        v-for="(h, ci) in headerDec"
        :key="'dec-' + ci"
        class="nature-col-head"
      >
        <span class="nature-head-inner dec">
          <span translate="no" class="material-symbols-rounded head-arrow" style="font-size: 14px" aria-hidden="true">south</span>
          {{ h }}
        </span>
      </div>

      <template v-for="(row, ri) in NATURE_GRID" :key="'row-' + ri">
        <div class="nature-row-head">
          <span class="nature-head-inner inc">
            <span translate="no" class="material-symbols-rounded head-arrow" style="font-size: 14px" aria-hidden="true">north</span>
            {{ headerInc[ri] }}
          </span>
        </div>
        <button
          v-for="(cellId, ci) in row"
          :key="'cell-' + ri + '-' + ci"
          type="button"
          class="nature-cell"
          :class="{ 'nature-cell--empty': !cellId, 'nature-cell--active': cellId && cellId === modelValue }"
          :disabled="!cellId"
          :aria-pressed="cellId === modelValue"
          :aria-label="cellId ? labelFor(cellId) : ''"
          @click="selectNature(cellId)"
        >
          <span v-if="cellId" class="nature-cell-text">{{ labelFor(cellId) }}</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.nature-panel {
  padding: 18px 20px 20px;
  border-radius: var(--radius);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border);
}

.nature-panel-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}

.nature-panel-title {
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-primary);
}

.nature-grid {
  display: grid;
  grid-template-columns: 72px repeat(5, minmax(0, 1fr));
  grid-auto-rows: minmax(42px, auto);
  gap: 6px;
  align-items: stretch;
}

.nature-corner {
  border-radius: var(--radius-sm);
}

.nature-col-head,
.nature-row-head {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
}

.nature-head-inner {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 4px;
  border-radius: var(--radius-sm);
  font-size: var(--fs-2xs);
  font-weight: 700;
  line-height: 1.2;
  width: 100%;
}

.head-arrow {
  opacity: 0.7;
}

.nature-head-inner.dec {
  color: var(--stat-down);
  background: color-mix(in srgb, var(--stat-down) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--stat-down) 20%, transparent);
}

.nature-head-inner.inc {
  color: var(--stat-up);
  background: color-mix(in srgb, var(--stat-up) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--stat-up) 20%, transparent);
}

.nature-cell {
  min-height: 42px;
  padding: 8px 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--text-primary);
  background: rgba(255, 255, 255, 0.04);
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease, opacity 0.15s ease;
}

.nature-cell:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.08);
  border-color: var(--border-light);
  transform: translateY(-1px);
}

.nature-cell--empty {
  cursor: default;
  background: rgba(0, 0, 0, 0.15);
  border-color: transparent;
  opacity: 0.3;
}

.nature-cell--active:not(.nature-cell--empty) {
  color: var(--accent-text);
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: 0 0 0 2px var(--accent-glow), 0 4px 12px var(--accent-glow);
}

.nature-cell-text {
  display: block;
  line-height: 1.25;
}

@media (max-width: 640px) {
  .nature-grid {
    grid-template-columns: 60px repeat(5, minmax(0, 1fr));
    gap: 4px;
  }
  .nature-cell {
    font-size: var(--fs-2xs);
    padding: 6px 2px;
    min-height: 38px;
  }
  .nature-head-inner {
    font-size: var(--fs-2xs);
  }
}
</style>
