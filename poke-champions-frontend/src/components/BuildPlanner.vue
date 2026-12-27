<script setup>
import SpreadOptimizer from './SpreadOptimizer.vue'
import PlannerSync from './PlannerSync.vue'
import { computed, ref, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { useLocalePath } from '../composables/useLocalePath'
import { useBuildGoals } from '../composables/useBuildGoals'
import { useTeamStore, TOTAL_EV, MAX_PER, STAT_KEYS } from '../composables/useTeamStore'
import { localizedName as label } from '../utils/localizedName'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { buildMegaCandidatesByDex, resolveEffectivePokemon } from '../utils/battleRules'
import { SPEED_SPREADS, SPEED_BOOSTS } from '../utils/speedTiersCalc'
import { evaluateGoal, rivalSpeed, speedBuild, speedPlan } from '../utils/buildGoals'
import { useBattlePreference } from '../composables/useBattlePreference'
import CommonRivalPicker from './CommonRivalPicker.vue'
import PokemonPicker from './ui/PokemonPicker.vue'

const props = defineProps({
  roster: { type: Array, required: true },
  member: Object, allies: Array, foes: Array, format: String,
})
const emit = defineEmits(['compare'])
const { t } = useI18n()
const route = useRoute()
const { localePath } = useLocalePath()
const { book, locked, uid, save, rename, remove } = useBuildGoals()
const { teamMembers } = useTeamStore()
const { teamFormat } = useBattlePreference()
const team = computed(() => teamMembers.filter(m => m.pokemon))
const mega = computed(() => buildMegaCandidatesByDex(props.roster))
const find = api => props.roster.find(p => p.apiName === api)
const expanded = ref(!!route.query.plan)
const panel = ref(null)
onMounted(() => {
  if (expanded.value) panel.value?.scrollIntoView({ block: 'start' })
})
const picker = ref('')
const selected = ref('')
const ally = computed(() => find(selected.value) || props.allies?.find(Boolean))
const actual = computed(() => props.member || team.value.find(m => m.pokemon.apiName === ally.value?.apiName)
  || (!ally.value && team.value[0]))
const nature = ref('serious')
const actor = computed(() => actual.value || (ally.value && { pokemon: ally.value, nature: nature.value, statPoints: { speed: 0 } }))
const mon = computed(() => resolveEffectivePokemon(actor.value, mega.value))
const draft = ref(null)
const preset = ref('extreme')
const activeId = ref(route.query.rival || (props.foes?.length ? '' : book.value.rivals[0]?.id || ''))
const rival = computed(() => book.value.rivals.find(r => r.id === activeId.value))
const foe = computed(() => find(rival.value?.build.p) || draft.value || props.foes?.[0])
const suggested = ref(null)
const common = computed(() => suggested.value?.build.p === foe.value?.apiName ? suggested.value : null)
const customPoints = ref(null)
const spread = computed(() => {
  const base = preset.value === 'common' && common.value
    ? { sps: common.value.build.sp[5], nature: 10 + common.value.build.n[4] }
    : SPEED_SPREADS.find(s => s.key === preset.value) || SPEED_SPREADS[0]
  return { ...base, sps: customPoints.value ?? base.sps }
})
const usingCommon = computed(() => !rival.value && common.value && preset.value === 'common' && customPoints.value === null)
const build = computed(() => {
  if (rival.value) return rival.value.build
  if (usingCommon.value) return common.value.build
  return foe.value && speedBuild(foe.value, spread.value)
})
const target = computed(() => foe.value && rivalSpeed(foe.value, build.value))
const title = r => r.name || label(find(r.build.p)) || r.build.p
const name = ref('')
const notice = ref('')
const rules = ref({ reverse: false, myRank: 0, myMult: 1, foeRank: 0, foeMult: 1 })
const plan = computed(() => mon.value?.speed && foe.value?.speed && speedPlan(actor.value, mon.value, target.value, rules.value))
const undo = ref(null)
const points = computed(() => actor.value?.statPoints?.speed || 0)
const canUndo = computed(() => undo.value && undo.value.member === actual.value &&
  points.value === undo.value.after && STAT_KEYS.reduce((sum,k) => sum + Number(k === 'speed' ? undo.value.before : actual.value.statPoints[k] || 0), 0) <= TOTAL_EV)

watch([mon, target, activeId, () => JSON.stringify(rules.value)], () => { notice.value = '' }, { flush: 'sync' })
watch(uid, (_, previous) => {
  if (previous || rival.value || !route.query.rival) activeId.value = ''
  name.value = ''
  notice.value = ''
  if (previous) {
    draft.value = null
    suggested.value = null
    rules.value = { reverse: false, myRank: 0, myMult: 1, foeRank: 0, foeMult: 1 }
  }
}, { flush: 'sync' })
watch(book, (current, before) => {
  if (activeId.value && !current.rivals.some(r => r.id === activeId.value)) activeId.value = ''
  if (!before.rivals.length && !activeId.value && !draft.value && !props.foes?.length) {
    activeId.value = current.rivals[0]?.id || ''
  }
})
watch([activeId, () => rival.value?.name], () => { name.value = rival.value?.name || '' }, { immediate: true })
watch(actual, () => { undo.value = null })
function choose(p, profile) {
  if (picker.value === 'ally') selected.value = p.apiName
  else {
    activeId.value = ''
    draft.value = p
    suggested.value = profile?.nature ? profile : null
    if (profile) preset.value = profile.nature ? 'common' : 'noEv'
    else if (preset.value === 'common') preset.value = 'extreme'
    name.value = ''
    customPoints.value = null
  }
  picker.value = ''
}
function usePreset(key) {
  draft.value = foe.value
  activeId.value = ''
  customPoints.value = null
  preset.value = key
}
async function store(asGoal) {
  const goal = asGoal ? { actor: mon.value.apiName, kind: 'speed', rules: rules.value } : null
  notice.value = ''
  const id = await save(build.value, name.value.trim(), goal)
  if (id) {
    activeId.value = id
    notice.value = asGoal ? 'savedGoal' : 'savedRival'
  }
}
async function discard(id) {
  const count = book.value.goals.filter(g => g.rival === id).length
  const selected = activeId.value === id
  const question = t(count ? 'planner.removeLinked' : 'planner.remove', { count })
  if (!window.confirm(uid.value ? question + ' ' + t('plannerSync.delete') : question)) return
  if (await remove(id) && selected) {
    activeId.value = book.value.rivals[0]?.id || ''
    draft.value = null
    suggested.value = null
  }
}
function apply() {
  const { best, shortage } = plan.value
  if (!actual.value || best === null || shortage || best === points.value) return
  undo.value = { member: actual.value, before: points.value, after: best }
  actual.value.statPoints.speed = best
}
function revert() {
  if (canUndo.value) actual.value.statPoints.speed = undo.value.before
  undo.value = null
}
const goals = computed(() => book.value.goals.filter(g => g.actor === mon.value?.apiName).map(g => {
  const r = book.value.rivals.find(r => r.id === g.rival)
  const p = find(r.build.p)
  const goal = { ...g, title: title(r), opponent:p, targetSpeed:p && rivalSpeed(p, r.build) }
  const result = (g.kind === 'speed' || actual.value) && evaluateGoal(goal, actor.value, mon.value)
  return { ...goal, result }
}))
function applySpread(points) {
  undo.value = null
  actual.value.statPoints = points
}
function recall(g) {
  activeId.value = g.rival
  rules.value = { ...g.rules }
  panel.value?.scrollIntoView({ block: 'start' })
}
function calcLink(kind, goal) {
  return { path: localePath('/damage-calc'), query: { mode: 'advanced', goal, kind, rival: rival.value?.id, actor: mon.value.apiName } }
}
</script>

<template>
  <section ref="panel" class="planner" :class="{ expanded }">
    <button type="button" class="plan-head" :aria-expanded="expanded" @click="expanded = !expanded">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">speed</span>
      <strong>{{ t('planner.title') }}</strong>
      <b v-if="goals.length">{{ goals.filter(g => g.result?.pass).length }} / {{ goals.length }}</b>
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ expanded ? 'expand_less' : 'expand_more' }}</span>
    </button>
    <SpreadOptimizer v-if="actual && goals.length" :key="uid + '/' + mon.apiName" :member="actual"
      :pokemon="mon" :goals="goals" @apply="applySpread" />
    <div v-if="expanded" class="body">
      <PlannerSync />
      <div v-if="!member" class="line">
        <select v-if="team.length || allies.length" :value="actor?.pokemon.apiName" :aria-label="t('speedCompare.sideAlly')" @change="selected = $event.target.value">
          <option v-for="m in team" :key="m.pokemon.apiName" :value="m.pokemon.apiName">{{ label(m.pokemon) }} · {{ t('planner.team') }}</option>
          <option v-for="(p,i) in allies.filter(p => !team.some(m => m.pokemon.apiName === p.apiName))" :key="i" :value="p.apiName">{{ label(p) }}</option>
          <option v-if="ally && !actual && !allies.includes(ally)" :value="ally.apiName">{{ label(ally) }}</option>
        </select>
        <button class="pick-ally" @click="picker = 'ally'">＋ {{ t('speedCompare.sideAlly') }}</button>
        <select v-if="actor && !actual" v-model="nature" :aria-label="t('teamBuilder.nature')">
          <option v-for="n in ['serious','jolly','brave']" :key="n" :value="n">{{ t('pokemon.natures.' + n) }}</option>
        </select>
      </div>
      <div class="line">
        <select v-if="book.rivals.length" v-model="activeId" class="rival-select" :aria-label="t('planner.rivals')">
          <option value="">{{ t('planner.rivals') }} · {{ book.rivals.length }}</option>
          <option v-for="r in book.rivals" :key="r.id" :value="r.id">{{ title(r) }} · {{ find(r.build.p) ? rivalSpeed(find(r.build.p), r.build) : '—' }}</option>
        </select>
        <button class="pick-rival" @click="picker = 'foe'">＋ {{ t('planner.rival') }}</button>
        <CommonRivalPicker :roster="roster" :format="format || teamFormat" @select="choose" />
      </div>
      <div v-if="foes?.length" class="line">
        <button v-for="(p,i) in foes" :key="i" @click="choose(p)">{{ label(p) }}</button>
      </div>
      <strong v-if="foe && !mon">{{ t('planner.rival') }} · {{ label(foe) }}</strong>
      <p v-if="!foe || !mon">{{ t('planner.start') }}</p>
      <div v-if="plan" class="race" :class="{ pass: plan.pass }">
        <div v-for="(p,i) in [mon,foe]" :key="i" class="lane">
          <img :src="getPokemonImageUrl(p)" alt="">
          <div><strong>{{ label(p) }}</strong><small>{{ i ? t('planner.rival') : t('pokemon.natures.' + actor.nature) + ' · ' + points }}</small>
            <div class="track"><i :style="{ width: 100 * (i ? plan.foe : plan.current) / Math.max(1, plan.current, plan.foe) + '%' }"></i></div>
          </div>
          <b>{{ i ? plan.foe : plan.current }}</b>
        </div>
        <div class="verdict" aria-live="polite">
          <strong>{{ t('planner.' + (plan.pass ? 'pass' : plan.current === plan.foe ? 'tie' : 'fail')) }}</strong>
          <span>{{ t('planner.gap') }} {{ plan.current > plan.foe ? '+' : '' }}{{ plan.current - plan.foe }}</span>
        </div>
      </div>
      <template v-if="foe">
        <button v-if="common && !rival" type="button" class="common-spread" :aria-pressed="usingCommon" @click="usePreset('common')">
          {{ t('quickCalc.observed') }} · {{ t('pokemon.natures.' + common.nature) }} · {{ t('pokemon.stats.speed') }} {{ common.speed }}
        </button>
        <div class="presets">
          <button v-for="s in SPEED_SPREADS" :key="s.key" :aria-pressed="!rival && customPoints === null && preset === s.key" @click="usePreset(s.key)">
            {{ t('planner.' + s.key) }} <b>{{ rivalSpeed(foe, speedBuild(foe, s)) }}</b>
          </button>
        </div>
        <label v-if="!rival" class="adjust">
          {{ t('planner.rival') }} · {{ t('planner.points') }}
          <input type="range" min="0" :max="MAX_PER" :value="spread.sps" @input="customPoints = Number($event.target.value)">
          <b>{{ spread.sps }}</b>
        </label>
        <div class="line">
          <input v-model="name" :aria-label="t('planner.nickname')" :placeholder="t('planner.nickname')" maxlength="36">
          <button v-if="!rival" class="save-rival" :disabled="locked" @click="store(false)">{{ t('planner.keep') }}</button>
          <template v-else>
            <button :disabled="locked || name.trim() === rival.name" @click="rename(rival.id, name)">{{ t('planner.rename') }}</button>
            <button class="icon" :disabled="locked" :aria-label="t('common.remove')" @click="discard(rival.id)"><span translate="no" class="material-symbols-rounded">delete</span></button>
          </template>
        </div>
        <button v-if="!member && !foes.some(p => p.apiName === foe.apiName)" :disabled="foes.length >= 6" @click="emit('compare', foe)">
          ＋ {{ t('speedCompare.foeTitle') }} · {{ label(foe) }}
        </button>
      </template>
      <template v-if="plan">
        <details class="mods">
          <summary>{{ t('planner.mods') }} · {{ t(rules.reverse ? 'planner.reverse' : 'planner.speed') }}
            <small v-if="rules.myRank || rules.foeRank || rules.myMult !== 1 || rules.foeMult !== 1">
              {{ rules.myRank }} / ×{{ rules.myMult }} · {{ rules.foeRank }} / ×{{ rules.foeMult }}
            </small>
          </summary>
          <div v-for="side in ['my','foe']" :key="side" class="line">
            <span>{{ t('speedCompare.' + (side === 'my' ? 'sideAlly' : 'sideFoe')) }}</span>
            <select v-model="rules[side+'Rank']" :aria-label="t('planner.rank') + ' ' + side">
              <option v-for="n in SPEED_BOOSTS" :key="n" :value="n">{{ t('planner.rank') }} {{ n > 0 ? '+' : '' }}{{ n }}</option>
            </select>
            <select v-model="rules[side+'Mult']" :aria-label="t('planner.mult') + ' ' + side">
              <option v-for="n in [0.5,1,1.5,2,3,4]" :key="n" :value="n">× {{ n }}</option>
            </select>
          </div>
          <label><input type="checkbox" v-model="rules.reverse"> {{ t('planner.reverse') }}</label>
          <p>{{ t('planner.manual') }}</p>
        </details>
        <div class="proposal">
          <div aria-live="polite">
            <strong v-if="plan.best === null">{{ t('planner.impossible', { n: plan.projected }) }}</strong>
            <strong v-else>{{ t('planner.points') }} {{ points }} → {{ plan.best }} · {{ t('pokemon.stats.speed') }} {{ plan.projected }}</strong>
            <p v-if="plan.shortage">{{ t('planner.short', { n: plan.shortage }) }}</p>
          </div>
          <div class="line">
            <button v-if="actual" class="primary apply" :disabled="plan.best === null || !!plan.shortage || plan.best === points" @click="apply">{{ t('planner.apply') }}</button>
            <RouterLink v-else :to="{ path:localePath('/team-builder'), query:{ add:mon.apiName, plan:1, rival:rival?.id } }">{{ t('planner.team') }}</RouterLink>
            <button v-if="canUndo" class="undo" @click="revert">{{ t('planner.undo') }}</button>
            <button class="save-goal" :disabled="locked" @click="store(true)">＋ {{ t('planner.speed') }}</button>
          </div>
        </div>
        <div v-if="rival" class="line links">
          <RouterLink v-for="k in ['ko','survive']" :key="k" :class="k" :to="calcLink(k)">{{ t('planner.' + k) }} ↗</RouterLink>
          <RouterLink v-if="member" :to="{ path:localePath('/speed-compare'), query:{ plan:1, ally:member.pokemon.apiName, foe:foe.apiName, rival:rival.id } }">{{ t('speedCompare.title') }} ↗</RouterLink>
        </div>
      </template>
      <p v-if="notice" role="status">{{ t('planner.' + notice) }}</p>
      <strong class="goal-heading">{{ t('planner.goals') }} · {{ goals.length }}</strong>
      <p v-if="!goals.length">{{ t('planner.empty') }}</p>
      <div v-for="g in goals" :key="g.id" class="goal line" :class="{ pass:g.result?.pass }">
        <div>
          <strong>{{ t('planner.' + (g.rules?.reverse ? 'reverse' : g.kind)) }} · {{ g.title }}</strong>
          <p><b>{{ t('planner.' + (!g.result ? 'pending' : g.result.missing ? 'missing' : g.result.pass ? 'pass' : 'fail')) }}</b>
            <template v-if="g.kind === 'speed' && g.result">{{ g.result.current }} · {{ g.rules.reverse ? '≤' : '≥' }} {{ g.result.foe + (g.rules.reverse ? -1 : 1) }}</template>
            <template v-else-if="g.kind !== 'speed'">{{ label(g.move) || g.scenario.move.slug }} {{ g.result?.range }}</template>
          </p>
        </div>
        <button v-if="g.kind === 'speed'" @click="recall(g)">{{ t('planner.load') }}</button>
        <RouterLink v-else :to="calcLink(g.kind, g.id)">{{ t('planner.check') }}</RouterLink>
        <button class="icon" :disabled="locked" :aria-label="t('common.remove') + ' ' + g.title" @click="discard(g.id)"><span translate="no" class="material-symbols-rounded">close</span></button>
      </div>
      <p>{{ t(uid ? 'plannerSync.scope' : 'planner.local') }}</p>
    </div>
    <PokemonPicker :open="!!picker" :title="t('common.selectPokemon')" :pokemon="roster" @select="choose" @close="picker = ''"/>
  </section>
</template>

<style scoped>
.planner {
  scroll-margin-top: 142px;
  margin: 0 0 16px; border: 1px solid var(--border); border-radius: var(--radius-md);
  background: var(--arena-surface); font-size: var(--fs-sm); color: var(--text-primary);
  container-type: inline-size;
}
.plan-head {
  display: flex; gap: 9px; width: 100%; min-height: 50px; padding: 10px 12px; align-items: center;
  color: inherit; border-left: 4px solid var(--arena-track); border-radius: inherit; text-align: left;
  background: linear-gradient(105deg,var(--arena-base) 52%, transparent),var(--arena-dots),var(--arena-base);
}
.plan-head strong { flex: 1; font-size: 15px }
.plan-head span:first-child { color: var(--accent-text) }
.body { display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; padding: 14px }
.line { display: flex; flex-wrap: wrap; gap: 7px; align-items: center }
.line > :is(select,input,div) { flex: 1 1 100px; min-width: 0 }
.body :is(button,a,select,input:not([type=checkbox])) {
  display: inline-flex; align-items: center; justify-content: center; text-align: center;
  min-height: 44px; max-width: 100%; padding: 6px 12px; border: 1px solid var(--border);
  background: var(--arena-base); border-radius: var(--radius-sm); color: inherit;
  font-size: inherit; font-weight: 650; text-decoration: none;
}
.body :is(select,input:not([type=checkbox])) { text-align: left; font-weight: 500; padding: 6px 8px }
.body :is(button,a):is(:hover,[aria-pressed=true]) { border-color: var(--arena-track); color: var(--accent-text); background: var(--accent-soft) }
.body button.primary { background: var(--accent-strong); color: white; border-color: transparent }
.body button:disabled { opacity: .54; cursor: default }
.body .icon { width: 44px; padding: 0 }
.body .material-symbols-rounded { font-size: 19px }
.body p, small { font-size: 13px; line-height: 1.55; color: var(--text-secondary); margin: 0 }
.race { background: var(--arena-dots),var(--arena-base); padding: 12px; display: grid; gap: 10px; border-radius: var(--radius-sm) }
.lane { display: grid; grid-template-columns: 48px minmax(0,1fr) auto; align-items: center; gap: 10px }
.lane img { width: 48px; height: 48px; object-fit: contain }
.lane b { font: italic 900 32px/1 var(--arena-numbers); min-width: 3ch; text-align: right }
.lane strong { margin-right: 6px; overflow-wrap: anywhere }
.track { margin-top: 6px; height: 8px; transform: skew(-18deg); background: var(--border) }
.track i { display: block; height: 100%; background: repeating-linear-gradient(90deg, transparent 0 19px, #ffffff59 19px 21px), var(--arena-track) }
.lane:nth-child(2) i { background-color: #4085d3 }
.verdict { display: flex; justify-content: space-between; gap: 6px }
.verdict strong,.goal b,.proposal p { color: var(--warning) }
.pass .verdict strong,.goal.pass b { color: var(--success) }
.presets { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 5px }
.presets button { flex-wrap: wrap; padding: 5px; gap: 2px 7px; overflow-wrap: anywhere }
.presets b { font: italic 800 21px/1 var(--arena-numbers) }
.mods summary,.mods label { min-height: 44px; padding: 11px 0; cursor: pointer; font-weight: 650 }
.mods label { display: flex; gap: 8px; align-items: center }
.mods input { accent-color: var(--arena-track); width: 18px; height: 18px }
.mods .line { margin-top: 6px }
.mods select { flex-basis: 72px }
.proposal { display: grid; gap: 10px; padding: 12px; background: var(--accent-soft); border-radius: var(--radius-sm) }
.proposal .line > :is(a,button),.links a { flex: 1 1 auto }
.adjust { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--text-secondary) }
.adjust input[type=range] { flex: 1; min-width: 64px; width: 0; height: 44px; padding: 0; border: 0; accent-color: var(--arena-track) }
.adjust b { min-width: 2ch; font-size: 15px; color: var(--text-primary) }
.goal b { display: inline-block; margin-right: 6px }
.goal-heading { margin-top: 6px }
.goal { border-top: 1px solid var(--border); padding-top: 10px; overflow-wrap: anywhere }
@container (max-width: 440px) {
  .body { padding: 10px; gap: 9px }
  .line > select.rival-select { flex-basis: 100% }
  .line > .pick-rival, .line :deep(.common-rivals) { flex: 1 1 auto }
  .body :is(button,a) { padding: 6px 8px }
  .body .presets button { font-size: 12px; flex-direction: column; padding: 5px 2px }
  .body :is(input:not([type=checkbox]),select) { font-size: 16px }
  .lane { grid-template-columns: 40px minmax(0,1fr) auto; gap: 6px }
  .lane img { width: 40px; height: 40px }
  .lane small { display: block }
  .proposal { padding: 9px }
}
</style>
