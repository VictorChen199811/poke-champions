<script setup>
import { useI18n } from 'vue-i18n'
import { STAT_KEYS } from '../utils/teamStats'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'

const props = defineProps({ plan: Object, members: Array, original: Array, review: Boolean, name: Function, display: Function })
const { t } = useI18n()
const label = value => localizedName(value) || value?.name || '—'
const text = key => t('generation.notes.' + key)
const nature = m => t('pokemon.natures.' + m.nature)
const source = key => text('source.' + key)
const points = m => STAT_KEYS.filter(k => m.statPoints[k]).map(k => t('pokemon.stats.' + k) + ' ' + m.statPoints[k]).join(' · ')
function change(field, i) {
  const [key, part] = field.split('.')
  const describe = m => {
    if (key === 'moves') return label(m.moves[part])
    if (key === 'nature') return nature(m)
    if (key === 'statPoints') return m.statPoints[part] ?? 0
    return label(m[key])
  }
  const title = key === 'moves' ? t('generation.move', { n: Number(part) + 1 })
    : key === 'statPoints' ? t('pokemon.stats.' + part) : t('generation.' + key)
  return { title, before: describe(props.original[i]), after: describe(props.members[i]) }
}
function sourceGroups(i) {
  const row = props.plan.sources[i]
  const groups = new Map()
  function add(key, field) {
    if (!key) return
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(field)
  }
  for (const key of ['nature', 'ability', 'baseAbility', 'heldItem']) add(row[key], t('generation.' + key))
  row.moves.forEach((key, j) => add(key, label(props.members[i].moves[j])))
  if (new Set(Object.values(row.statPoints)).size === 1) add(row.statPoints.hp, t('generation.statPoints'))
  else for (const key of STAT_KEYS) add(row.statPoints[key], t('pokemon.stats.' + key))
  return [...groups]
}
</script>

<template>
  <article v-for="(m, i) in members" :key="i">
    <img :src="getPokemonImageUrl(display(m))" alt="" width="48" height="48">
    <div>
      <strong>{{ t('generation.slot', { n: i + 1 }) }} · {{ name(display(m)) }}</strong>
      <small :class="{ added: !original[i].pokemon }">{{ text(plan.changes[i].kind) }}</small>
      <template v-if="!review || !original[i].pokemon">
        <p>{{ nature(m) }} · {{ m.baseAbility ? label(m.baseAbility) + ' → ' : '' }}{{ label(m.ability) }} · {{ label(m.heldItem) }}</p>
        <div>{{ m.moves.map(label).join(' / ') }}</div>
        <p>{{ points(m) }}</p>
      </template>
      <template v-else>
        <div v-for="row in plan.changes[i].fields.map(f => change(f.field, i))" :key="row.title" class="change">
          <span>{{ row.title }}</span>
          <span>{{ row.before }} → <b>{{ row.after }}</b></span>
        </div>
      </template>
      <details v-if="!review">
        <summary>{{ text('sources') }}</summary>
        <p v-for="[key, list] in sourceGroups(i)" :key="key"><b>{{ source(key) }}</b> · {{ list.join(' / ') }}</p>
      </details>
    </div>
  </article>
</template>

<style scoped>
article { display: flex; gap: 10px; align-items: flex-start; border-top: 1px solid var(--border-light); padding-top: 10px; overflow-wrap: anywhere; }
img { flex: none; object-fit: contain; }
article > div { flex: 1; }
small { margin-inline-start: 8px; }
p, small, .change { color: var(--text-secondary); }
p { margin: 3px 0; }
.added, .change b { color: var(--success); }
.change { display: grid; grid-template-columns: minmax(68px, 28%) 1fr; gap: 6px; padding: 3px 0; }
summary { cursor: pointer; padding: 6px 0; font-weight: 600; }
@media (max-width: 520px) { img { width: 36px; height: 36px; } }
</style>
