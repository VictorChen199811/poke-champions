<script setup>
import { vOpeningView } from '../utils/openingView'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { localizedName } from '../utils/localizedName'
import { resolvedProfile } from '../utils/duelAnalysis'
import { analyzeMatchups, legalLineup } from '../utils/battleMatchup'

const BattleSequence = defineAsyncComponent(() => import('./BattleSequence.vue'))
const BattleMatchupTable = defineAsyncComponent(() => import('./BattleMatchupTable.vue'))
const props = defineProps({ plan: Object, members: Array, display: Function, name: Function })
const { t } = useI18n()
const text = (key, params) => t('generation.advice.' + key, params)
const open = ref(false)
const style = ref('')
watch(() => props.plan, () => {
  open.value = false
  style.value = ''
})
const pick = computed(() => props.plan.selection)
const foes = computed(() => props.plan.advice.foes)
const turn = computed(() => props.plan.advice.turn)
const single = computed(() => props.plan.format === 'singles')
const mon = i => props.name(props.display(props.members[i]))
const move = m => localizedName(m) || m?.name
const names = computed(() => [...pick.value.lead.map(mon), ...foes.value.map(p => props.name(p.pokemon))])
const target = i => typeof i === 'number' ? names.value[i] : text(i)
const gain = computed(() => {
  const g = turn.value?.gain
  if (!g) return null
  return { ...g, user: mon(props.members.findIndex(m => props.display(m).apiName === g.user)),
    foe: props.name(foes.value.find(p => p.pokemon.apiName === g.foe).pokemon) }
})
const own = computed(() => props.members.map(m => resolvedProfile({ ...m, display: props.display(m), types: null })))
const analysis = computed(() => analyzeMatchups({ format: props.plan.format,
  myTeam: own.value.map(p => p.member), opponentTeam: foes.value, knownOpponents: true }))
const strategies = computed(() => analysis.value.plans.filter(p =>
  p.picks.length === 3 && legalLineup(p.picks.map(row => row.fighter))))
const trial = computed(() => {
  const strategy = strategies.value.find(p => p.key === style.value)
  return strategy ? strategy.picks : [...pick.value.lead, ...pick.value.back].map(index => ({ index }))
})
const sequence = computed(() => {
  const pools = [own.value, foes.value.map(m => resolvedProfile(m))]
  const leads = [pick.value.lead, [0, 1]]
  const team = leads.flatMap((ids, side) => ids.map(i => pools[side][i]))
  const initialOrders = turn.value.orders.map((order, i) => ({
    move: team[i].member.moves.find(m => m.name === order.move.name),
    target: typeof order.target === 'number' ? order.target : i < 2 ? 2 : 0,
  }))
  return { pools, leads, team, initialOrders, preferred: pick.value.back, initialRoll: 7, rule: 'normal' }
})
</script>

<template>
  <section v-if="turn" class="opening">
    <strong v-opening-view="{ plan, format: plan.format, source: 'generated' }">{{ t('generation.compare.' + plan.direction) }} · {{ text('turn') }}</strong>
    <p>{{ text('scenario', { names: foes.map(p => name(p.pokemon)).join(' / ') }) }}</p>
    <p v-if="foes.some(p => p.source === 'learnset')">{{ text('estimated') }}</p>
    <p v-if="foes.length >= pick.lead.length" class="condition">
      {{ text('ifLead', { names: names.slice(pick.lead.length, pick.lead.length * 2).join(' + ') }) }}
    </p>
    <p v-if="turn.code === 'caution'">{{ text('caution') }}</p>
    <template v-else-if="single">
      <p>{{ text(turn.code, { user: names[0], to: turn.to != null && mon(turn.to), move: move(turn.move),
        min: turn.min, max: turn.max, incoming: move(turn.incoming.move), risk: turn.incoming.max }) }}</p>
      <p v-if="turn.order != null">{{ text('speeds', { own: turn.speed, foe: turn.rival }) }}
        {{ text(turn.order === 0 ? 'tie' : turn.order > 0 ? 'faster' : 'slower') }}</p>
      <p>{{ text('read') }}</p>
    </template>
    <template v-else>
      <div class="orders">
        <div v-for="side in [0, 1]" :key="side">
          <b>{{ text(side ? 'fixed' : 'actions') }}</b>
          <p v-for="i in [2 * side, 2 * side + 1]" :key="i">
            {{ names[i] }} · {{ move(turn.orders[i].move) }} → {{ target(turn.orders[i].target) }}
          </p>
        </div>
      </div>
      <p v-if="gain?.reserve">{{ text('entry', gain) }}</p>
      <p>{{ text(turn.code, gain || {}) }}</p>
      <table>
        <caption>{{ text('hp') }}</caption>
        <thead><tr><th></th><th v-for="k in ['low', 'mid', 'high']" :key="k" scope="col">{{ text(k) }}</th></tr></thead>
        <tbody>
          <tr v-for="side in [0, 1]" :key="side">
            <th scope="row">{{ t(side ? 'battleAdvisor.opponentTeam' : 'battleAdvisor.myTeam') }}</th>
            <td v-for="(sample, i) in turn.samples" :key="i">{{ sample.hp[side] }}%</td>
          </tr>
        </tbody>
      </table>
      <p v-if="turn.tie">{{ text('tie') }}</p>
    </template>
    <p v-if="turn.taunt">{{ text('taunt') }}</p>
    <p v-if="turn.friendly">{{ text('friendly') }}</p>
    <p>{{ text('limits') }}</p>
    <button v-if="single || turn.orders" type="button" :aria-expanded="open" @click="open = !open">
      {{ text(open ? 'close' : single ? 'matrix' : 'lab') }}
    </button>
    <div v-if="open">
      <template v-if="single">
        <label>{{ t('battleAdvisor.planLabel') }}
          <select v-model="style">
            <option value="">{{ t('generation.notes.basic') }}</option>
            <option v-for="s in strategies" :key="s.key" :value="s.key">{{ t('battleAdvisor.plans.' + s.key) }}</option>
          </select>
        </label>
        <p>{{ t('starter.lead') }} · {{ mon(trial[0].index) }}　{{ t('starter.back') }} · {{ trial.slice(1).map(r => mon(r.index)).join(' / ') }}</p>
        <BattleMatchupTable :analysis="analysis" :picks="trial" />
      </template>
      <BattleSequence v-else class="trial" v-bind="sequence" @back="open = false" />
    </div>
  </section>
</template>

<style scoped>
.opening { min-width: 0; overflow-wrap: anywhere; border-block: 1px solid var(--border-light); padding: 12px 0; }
p { color: var(--text-secondary); margin: 4px 0; }
.condition { margin-top: 10px; color: var(--text-primary); font-weight: 700; }
.orders { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr)); gap: 8px; padding: 8px 0; }
.orders > div { padding-inline-start: 10px; border-inline-start: 3px solid var(--border); }
.orders > div:first-child { border-color: var(--success); }
table { font-variant-numeric: tabular-nums; width: 100%; max-width: 560px; margin: 10px 0; border-collapse: collapse; }
caption, th:first-child { text-align: start; }
td, th { padding: 5px; text-align: end; border-bottom: 1px solid var(--border-light); }
button { color: var(--accent-text); background: var(--accent-soft); padding: 8px 12px; border-radius: var(--radius-sm); border: 0; font: inherit; font-weight: 700; min-height: 42px; cursor: pointer; margin-block: 6px; }
select { color: inherit; font: inherit; background: var(--bg-primary); padding: 6px; min-height: 40px; max-width: 100%; border: 1px solid var(--border); border-radius: var(--radius-sm); }
.trial { height: min(70dvh, 680px); }
</style>
