<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { localizedName } from '../utils/localizedName'
import { STAT_KEYS } from '../utils/teamStats'
import { getPokemonImageUrl } from '../utils/pokemonImage'

const props = defineProps({
  plan: Object, change: Object, members: Array, previous: Array, direction: String,
  roster: Array, name: Function, display: Function, busy: Boolean, disabled: Boolean,
  feedback: String, canUndo: Boolean,
})
defineEmits(['try', 'stop', 'undo'])
const { t } = useI18n()
const text = (key, params) => t('generation.fix.' + key, params)
const label = value => localizedName(value) || value?.name
const type = key => t('pokemon.types.' + key)
const foe = id => props.name(props.roster.find(p => p.apiName === id))
const problem = r => text('problem.' + r.kind, { foe: r.foe && foe(r.foe), type: r.type && type(r.type),
  weak: r.weak, safe: r.safe, lethal: r.lethal })
const points = m => STAT_KEYS.filter(k => m.statPoints[k]).map(k => t('pokemon.stats.' + k) + ' ' + m.statPoints[k]).join(' · ')
const range = hit => hit ? label(hit.move) + ' ' + hit.min + '–' + hit.max + '%' : '—'
const field = computed(() => {
  if (!props.change) return []
  const { slot, kind, move } = props.change
  const a = props.previous[slot], b = props.members[slot]
  const stat = k => t('pokemon.stats.' + k)
  if (kind === 'spread') return STAT_KEYS.filter(k => a.statPoints[k] !== b.statPoints[k])
    .map(k => [stat(k), a.statPoints[k], b.statPoints[k]])
  if (kind === 'move') return [[t('generation.move', { n: move + 1 }), label(a.moves[move]), label(b.moves[move])]]
  if (kind === 'item') return [[t('generation.heldItem'), label(a.heldItem), label(b.heldItem)]]
  return []
})
</script>

<template>
  <section class="fix">
    <div class="heading">
      <strong>{{ direction }} · {{ text(change ? 'preview' : 'title') }}</strong>
      <button v-if="canUndo && !change && !busy" type="button" :disabled="disabled" @click="$emit('undo')">
        {{ text('undo') }}
      </button>
    </div>
    <div v-if="busy" class="heading">
      <span role="status">{{ text('busy') }}</span>
      <button type="button" @click="$emit('stop')">{{ t('common.cancel') }}</button>
    </div>
    <template v-else-if="change">
      <p role="status">{{ text('temporary') }}</p>
      <p>{{ text('before') }} · {{ problem(change.issue) }}</p>
      <b class="gain">{{ text('target.' + change.issue.kind) }} · {{ change.issue.before }} → {{ change.after }}</b>
      <div v-if="change.kind === 'partner'" class="partners">
        <div v-for="(m, i) in [previous[change.slot], members[change.slot]]" :key="i">
          <div class="member">
            <img :src="getPokemonImageUrl(display(m))" width="38" height="38" alt="">
            <b>{{ text(i ? 'after' : 'before') }} · {{ name(display(m)) }}</b>
          </div>
          <p>{{ t('pokemon.natures.' + m.nature) }} · {{ label(m.ability) }} · {{ label(m.heldItem) }}</p>
          <p>{{ m.moves.map(label).join(' / ') }}</p>
          <p>{{ points(m) }}</p>
        </div>
      </div>
      <template v-else>
        <div class="member">
          <img :src="getPokemonImageUrl(display(previous[change.slot]))" width="38" height="38" alt="">
          <b>{{ t('generation.slot', { n: change.slot + 1 }) }} · {{ name(display(previous[change.slot])) }}</b>
        </div>
        <table>
          <thead><tr><th scope="col">{{ text('field') }}</th><th scope="col">{{ text('before') }}</th><th scope="col">{{ text('after') }}</th></tr></thead>
          <tbody>
            <tr v-for="[title, from, to] in field" :key="title"><th scope="row">{{ title }}</th><td>{{ from }}</td><td>{{ to }}</td></tr>
          </tbody>
        </table>
      </template>
      <table v-if="change.details.length" class="duel">
        <thead><tr><th scope="col">{{ foe(change.issue.foe) }}</th><th scope="col">{{ text('before') }}</th><th scope="col">{{ text('after') }}</th></tr></thead>
        <tbody>
          <tr><th scope="row">{{ text('speeds') }}</th><td v-for="(d, i) in change.details" :key="i">{{ d.speed }} / {{ d.rival }}</td></tr>
          <tr v-for="key in ['attack', 'incoming']" :key="key">
            <th scope="row">{{ text(key) }}</th><td v-for="(d, i) in change.details" :key="i">{{ range(d[key]) }}</td>
          </tr>
        </tbody>
      </table>
      <table v-if="change.total">
        <caption>{{ text('sample', { n: change.total }) }}</caption>
        <thead><tr><th scope="col">{{ text('metric') }}</th><th scope="col">{{ text('before') }}</th><th scope="col">{{ text('after') }}</th></tr></thead>
        <tbody>
          <tr v-for="row in change.totals" :key="row.kind">
            <th scope="row">{{ text('metricName.' + row.kind) }}</th><td>{{ row.before }}</td>
            <td :class="{ gain: row.after > row.before, loss: row.after < row.before }">{{ row.after }}</td>
          </tr>
        </tbody>
      </table>
      <p><b class="loss">{{ text('cost') }}</b></p>
      <p v-for="loss in change.losses" :key="loss.kind">
        {{ text('metricName.' + loss.kind) }} · {{ loss.foes.map(foe).join(' / ') }}
      </p>
      <p v-if="change.types.length">{{ text('defense', { types: change.types.map(type).join(' / ') }) }}</p>
      <p v-if="change.roles.length">{{ text('roles', { roles: change.roles.map(k => t('generation.compare.role.' + k)).join(' / ') }) }}</p>
      <p v-if="!change.losses.length && !change.types.length && !change.roles.length">{{ text('noLoss') }}</p>
      <p v-if="change.kind === 'item'">{{ text('itemRisk') }}</p>
      <p v-if="members[change.slot].heldItem.name === 'air-balloon'">{{ text('balloon') }}</p>
      <p v-if="members[change.slot].heldItem.name.startsWith('choice-')">{{ text('choice') }}</p>
    </template>
    <template v-else>
      <p>{{ text(plan.issues.length ? 'help' : 'clear') }}</p>
      <div v-for="(issue, i) in plan.issues" :key="issue.kind" class="issue">
        <div>
          <b>{{ text(issue.type || issue.kind === 'coverage' ? 'types' : 'duels') }}</b>
          <p>{{ problem(issue) }}</p>
        </div>
        <button type="button" :disabled="disabled" :aria-label="text('try') + ' · ' + problem(issue)" @click="$emit('try', i)">
          {{ text('try') }}
        </button>
      </div>
      <p v-if="feedback" class="notice" role="status">{{ text(feedback) }}</p>
    </template>
  </section>
</template>

<style scoped>
.fix { overflow-wrap: anywhere; background: var(--bg-primary); border-inline-start: 3px solid var(--accent-text); padding: 12px; }
.partners { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr)); gap: 10px; margin-top: 8px; }
.partners > div { border-top: 1px solid var(--border-light); padding: 6px 0; }
.partners p { margin: 2px 0; }
.heading, .member, .issue { display: flex; align-items: center; gap: 8px; }
.heading, .issue { justify-content: space-between; flex-wrap: wrap; }
.issue { padding: 8px 0; border-top: 1px solid var(--border-light); }
.issue > div { flex: 1 1 150px; }
.issue:last-child { padding-bottom: 0; }
.issue b { color: var(--text-secondary); font-size: var(--fs-xs); }
p { margin: 4px 0 8px; color: var(--text-secondary); }
.issue p { color: var(--text-primary); margin: 2px 0; }
button { color: var(--accent-text); background: var(--accent-soft); border-radius: var(--radius-sm); font: inherit; font-weight: 600; border: 0; min-height: 40px; padding: 6px 10px; cursor: pointer; }
button:disabled { opacity: .6; cursor: default; }
table { width: 100%; font-variant-numeric: tabular-nums; table-layout: fixed; border-collapse: collapse; margin: 8px 0; }
th, td { text-align: start; vertical-align: top; padding: 5px 6px; border-bottom: 1px solid var(--border-light); }
th:first-child { width: 29%; }
table:has(caption) th:first-child { width: 48%; }
caption { text-align: start; padding: 4px 0; }
.gain { color: var(--success); font-weight: 700; }
.loss, .notice { color: var(--accent-text); }
</style>
