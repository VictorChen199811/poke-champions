<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { STAT_COLORS, STAT_KEYS } from '../composables/useTeamStore'

const props = defineProps({
  battleMode: { type: String, required: true },
  rows: { type: Array, required: true },
  source: { type: Object, required: true },
  status: { type: String, required: true },
  points: { type: Object, required: true },
})
const emit = defineEmits(['apply', 'retry'])
const { t } = useI18n()
const singles = computed(() => props.battleMode === 'single')
const title = computed(() => t(singles.value ? 'teamBuilder.spreads.singles' : 'teamBuilder.spreads.doubles'))
const current = computed(() => props.rows.find(row =>
  STAT_KEYS.every(key => row.statPoints[key] === props.points[key]),
))
</script>

<template>
  <section class="common-spreads">
    <header>
      <h3>{{ title }}</h3>
      <a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.label }}</a>
    </header>
    <p v-if="status || !rows.length" role="status">
      {{ t('teamBuilder.vgcMeta.' + (status || 'noData')) }}
      <button v-if="status === 'loadError'" type="button" @click="emit('retry')">{{ t('teamBuilder.spreads.retry') }}</button>
    </p>
    <table v-else :aria-label="title">
      <thead>
        <tr>
          <th scope="col">{{ t('teamBuilder.spreads.usage') }}</th>
          <th v-for="key in STAT_KEYS" :key="key" scope="col" :style="{ borderColor: STAT_COLORS[key] }">
            <abbr :title="t('pokemon.stats.' + key)">{{ t('teamShareCard.statShort.' + key) }}</abbr>
          </th>
          <th scope="col"><span class="sr-only">{{ t('teamBuilder.spreads.apply') }}</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in rows" :key="i" :class="{ current: row === current }">
          <td>{{ row.usage == null ? '—' : row.usage.toFixed(1) + '%' }}</td>
          <td v-for="key in STAT_KEYS" :key="key" :class="{ zero: !row.statPoints[key] }">{{ row.statPoints[key] }}</td>
          <td>
            <button type="button" :disabled="row === current" @click="emit('apply', row.statPoints)">
              {{ t(row === current ? 'teamBuilder.spreads.current' : 'teamBuilder.spreads.apply') }}
              <span class="sr-only" v-for="key in STAT_KEYS" :key="key"> {{ t('pokemon.stats.' + key) }} {{ row.statPoints[key] }} </span>
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.common-spreads {
  margin-bottom: 16px;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
header { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; justify-content: space-between; margin-bottom: 6px; }
h3 { color: var(--text-primary); font-size: var(--fs-sm); font-weight: 600; }
a { text-decoration: underline; text-underline-offset: 3px; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; text-align: center; white-space: nowrap; }
th { padding-bottom: 4px; font-weight: 600; border-bottom: 2px solid var(--border); }
th:first-child, th:last-child { width: 4.25em; }
abbr { text-decoration: none; }
td { padding: 3px 0; color: var(--text-primary); font-size: var(--fs-sm); font-weight: 600; }
td.zero { color: var(--text-muted); font-weight: 400; }
tr + tr { border-top: 1px solid var(--border); }
th:first-child, td:first-child { text-align: left; padding-left: 4px; }
td:first-child { font-size: var(--fs-xs); }
td:last-child { text-align: right; }
.current { background: var(--bg-glass); }
button {
  min-width: 4em;
  min-height: 32px;
  border-radius: var(--radius-xs);
  font-size: var(--fs-xs);
  font-weight: 600;
  background: var(--accent-soft);
  color: var(--accent-text);
}
button:disabled { background: transparent; color: var(--text-secondary); cursor: default; }
button:enabled:hover { background: var(--accent-glow); }
button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 1px; }
@media (pointer: coarse) {
  button { min-height: 44px; }
}
</style>
