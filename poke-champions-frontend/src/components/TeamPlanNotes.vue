<script setup>
import { vOpeningView } from '../utils/openingView'
import { useI18n } from 'vue-i18n'
import { localizedName } from '../utils/localizedName'

const props = defineProps({ plan: Object, members: Array, display: Function, name: Function, roster: Array })
const { t } = useI18n()
const advice = (key, params) => t('generation.advice.' + key, params)
const mon = i => props.name(props.display(props.members[i]))
function sentence(group, fact) {
  const { from, to, move, otherMove, opponent, type, role, before, after, speed, weak, safe, count } = fact
  const target = opponent && props.roster.find(p => p.apiName === opponent)
  const moveAt = (i, index) => {
    const m = props.members[i].moves[index]
    return localizedName(m) || m.name
  }
  return t('generation.notes.' + group + '.' + fact.code, {
    from: from != null ? mon(from) : '', to: to != null ? mon(to) : '',
    move: move != null ? moveAt(from ?? to, move) : '',
    other: otherMove != null ? moveAt(to, otherMove) : '',
    opponent: target ? props.name(target) : opponent,
    type: type && t('pokemon.types.' + type), role: role && t('generation.compare.role.' + role),
    before, after, speed, weak, safe, count,
  })
}
</script>

<template>
  <div class="notes">
    <strong>{{ t('generation.notes.benefit') }}</strong>
    <p v-for="fact in plan.reasons" :key="fact.code">{{ sentence('reason', fact) }}</p>
    <strong class="risk">{{ t('generation.notes.risk') }}</strong>
    <p>{{ sentence('limit', plan.risk) }}</p>
    <p>{{ sentence('improve', plan.improvement) }}</p>
    <strong class="lead">{{ t('generation.notes.basic') }}</strong>
    <p>{{ t('starter.lead') }} · {{ plan.selection.lead.map(mon).join(' / ') }}</p>
    <p>{{ t('starter.back') }} · {{ plan.selection.back.map(mon).join(' / ') }}</p>
    <p v-if="plan.advice.source === 'roles'" v-opening-view="{ plan, format: plan.format, source: 'generated' }">{{ sentence('open', plan.opening) }}</p>
    <p v-else>{{ advice('rating', { n: plan.advice.legal, mean: plan.advice.average.toFixed(2), low: plan.advice.worst.toFixed(2) }) }}</p>
    <p v-if="plan.advice.answer">{{ advice('best', {
      user: mon(plan.advice.answer.user), foe: name(roster.find(p => p.apiName === plan.advice.answer.foe)),
    }) }}</p>
    <strong class="lead">{{ advice('alternate') }}</strong>
    <template v-for="alt in plan.advice.swaps" :key="alt.add">
      <p>{{ advice(alt.code, {
        add: mon(alt.add), drop: mon(alt.drop),
        foe: alt.foe && name(roster.find(p => p.apiName === alt.foe)),
        role: alt.role && t('generation.compare.role.' + alt.role),
      }) }}</p>
      <p>{{ t('starter.lead') }} · {{ alt.lead.map(mon).join(' / ') }}</p>
      <p>{{ t('starter.back') }} · {{ alt.back.map(mon).join(' / ') }}</p>
    </template>
    <p v-if="!plan.advice.swaps.length">{{ advice('noAlt') }}</p>
  </div>
</template>

<style scoped>
.notes { padding: 6px 12px 12px; }
strong { display: block; margin-top: 10px; color: var(--success); }
strong:first-child { margin-top: 0; }
.risk { color: var(--accent-text); }
.lead { color: var(--text-primary); }
p { margin: 3px 0 0; color: var(--text-secondary); }
</style>
