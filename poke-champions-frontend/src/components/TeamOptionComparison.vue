<script setup>
import TeamPlanNotes from './TeamPlanNotes.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { compareLocalLineups } from '../utils/teamComparison'

const props = defineProps({
  plans: Array, members: Array, cores: Array, roster: Array, display: Function, name: Function, index: Number, locked: Boolean,
})
defineEmits(['select'])
const { t } = useI18n()
const text = (key, params) => t('generation.compare.' + key, params)
const type = key => t('pokemon.types.' + key)
const rows = computed(() => {
  const summaries = compareLocalLineups(props.members, props.cores, props.display)
  return props.plans.map((plan, i) => ({ ...plan, ...summaries[i] }))
})
const sample = computed(() => props.plans[0].evidence)
const value = n => Number.isFinite(n) ? Math.round(n * 10) / 10 : '—'
</script>

<template>
  <div class="comparison" :style="{ '--count': rows.length }">
    <div class="core">
      <strong>{{ t('generation.fixed') }}</strong>
      <template v-for="(m, i) in members[0]" :key="i">
        <span v-if="cores[i]"><img :src="getPokemonImageUrl(m.pokemon)" alt="" width="32" height="32">{{ name(m.pokemon) }}</span>
      </template>
    </div>
    <p v-if="rows.length < 3">{{ t('generation.fewer', { n: rows.length }) }}</p>
    <p v-if="!sample.matchup.total">{{ text('noMeta') }}</p>
    <p v-else>{{ text('sample', { n: sample.matchup.total, total: sample.targets }) }}</p>
    <p v-if="sample.missing.length">{{ t('generation.notes.unavailable', {
      profiles: sample.missing.filter(m => m.reason === 'missingProfile').length,
      attacks: sample.missing.filter(m => m.reason === 'missingAttack').length,
    }) }}</p>
    <div class="columns choices" role="group" :aria-label="t('library.comparison')">
      <button v-for="(row, i) in rows" :key="row.direction" type="button" :disabled="locked" :aria-pressed="index === i" @click="$emit('select', i)">
        {{ text(row.direction) }}
      </button>
    </div>
    <div class="columns">
      <section v-for="(row, i) in rows" :key="row.direction" :class="{ current: index === i }" :aria-label="text(row.direction)">
        <div class="roster">
          <div v-for="m in row.added" :key="m.slot" class="member">
            <img :src="getPokemonImageUrl(m.display)" alt="" width="40" height="40">
            <span>{{ name(m.display) }}</span>
            <small v-if="m.count < rows.length">{{ m.count === 1 ? text('only') : text('shared') }}</small>
          </div>
        </div>
        <dl>
          <div><dt>{{ text('exposed') }}</dt><dd>{{ row.evidence.exposed }}</dd></div>
          <div><dt>{{ text('covered') }}</dt><dd>{{ sample.matchup.total ? row.evidence.matchup.covered + ' / ' + sample.matchup.total : '—' }}</dd></div>
          <div><dt>{{ text('backup') }}</dt><dd>{{ sample.matchup.total ? row.evidence.matchup.backup : '—' }}</dd></div>
        </dl>
        <TeamPlanNotes :plan="plans[i]" :members="members[i]" :roster="roster" :display="display" :name="name" />
        <p><strong>{{ text('missing') }}</strong>{{ row.evidence.absent.map(k => text('role.' + k)).join(' · ') || text('none') }}</p>
        <p><strong>{{ t('library.weak') }}</strong>{{ row.weaknesses.map(([k, n]) => type(k) + ' ×' + n).join(' · ') || t('library.noWeak') }}</p>
        <p><strong>{{ t('library.attacks') }}</strong>{{ row.coverage.map(type).join(' · ') || '—' }}</p>
      </section>
    </div>
    <details>
      <summary>{{ text('metrics') }}</summary>
      <p>{{ text('scale') }}</p>
      <p v-if="sample.partners.samples">{{ text('samples', { n: sample.partners.samples }) }}</p>
      <div class="columns">
        <div v-for="(row, i) in rows" :key="row.direction" :class="{ current: index === i }">
          <strong>{{ text(row.direction) }}</strong>
          <dl>
            <div v-for="(n, key) in row.metrics" :key="key">
              <dt>{{ text('metric.' + key) }}</dt>
              <dd>{{ value(n) }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </details>
  </div>
</template>

<style scoped>
.comparison { min-width: 0; overflow-wrap: anywhere; }
p, dl, dd { margin: 0; }
p { color: var(--text-secondary); }
.core, .core span, .member, dl div { display: flex; align-items: center; gap: 6px; }
.core { flex-wrap: wrap; gap: 4px 14px; margin-bottom: 6px; }
img { object-fit: contain; flex: none; }
.columns { display: grid; grid-template-columns: repeat(var(--count), minmax(0, 1fr)); }
.choices { margin-top: 10px; }
button { background: var(--bg-primary); border: 0; border-bottom: 3px solid var(--border); color: inherit; font: inherit; font-weight: 700; min-height: 44px; cursor: pointer; padding: 6px; }
button[aria-pressed="true"] { border-color: var(--accent-text); background: var(--accent-soft); color: var(--accent-text); }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--accent-text); outline-offset: -3px; }
section { display: grid; grid-row: span 6; grid-template-rows: subgrid; min-width: 0; }
section + section, details .columns > div + div { border-inline-start: 1px solid var(--border-light); }
section.current { background: var(--bg-primary); }
.roster, dl, section p { padding: 8px 12px; }
.member span { flex: 1; }
.member small { color: var(--success); font-weight: 600; }
dl { border-block: 1px solid var(--border-light); }
dl div { justify-content: space-between; color: var(--text-secondary); padding: 2px 0; }
dd { font-weight: 700; color: var(--text-primary); white-space: nowrap; font-variant-numeric: tabular-nums; }
strong { display: block; color: var(--text-primary); }
summary { padding: 10px 0; font-weight: 600; cursor: pointer; }
details strong { padding: 4px 12px; }
details p { margin-bottom: 6px; }
@media (max-width: 799px) {
  .columns:not(.choices) { grid-template-columns: minmax(0, 1fr); }
  .columns > :not(button):not(.current) { display: none; }
  .comparison .columns > .current { border-inline-start: 0; }
  button { font-size: 13px; }
  section p { padding-block: 5px; }
}
</style>
