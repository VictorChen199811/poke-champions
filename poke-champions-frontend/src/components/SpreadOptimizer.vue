<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { calcStat, MAX_PER, STAT_KEYS, STAT_COLORS, TOTAL_EV } from '../composables/useTeamStore'
import { evaluateGoal, optimizationInput } from '../utils/buildGoals'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import BaseModal from './ui/BaseModal.vue'

const props = defineProps({
  member: { type: Object, required: true },
  pokemon: { type: Object, required: true },
  goals: { type: Array, required: true },
})
const emit = defineEmits(['apply'])
const { t } = useI18n()
const open = ref(false)
const excluded = ref([])
const locks = ref([])
const selected = computed(() => props.goals.filter(g => !excluded.value.includes(g.id)))
const current = computed(() => Object.fromEntries(STAT_KEYS.map(k => [k, props.member.statPoints[k] || 0])))
const total = computed(() => STAT_KEYS.reduce((sum, k) => sum + current.value[k], 0))
const result = shallowRef(null)
const undo = shallowRef(null)
const proposed = computed(() => result.value?.points)
const changed = computed(() => proposed.value && STAT_KEYS.some(k => proposed.value[k] !== current.value[k]))
const preview = computed(() => {
  if (!proposed.value) return new Map()
  const member = { ...props.member, statPoints: proposed.value }
  return new Map(props.goals.map(g => [g.id, evaluateGoal(g, member, props.pokemon)]))
})
const status = computed(() => {
  if (!result.value) return 'working'
  if (result.value.status !== 'ok') return result.value.status
  if (!selected.value.every(g => preview.value.get(g.id)?.pass)) return 'error'
  return changed.value ? 'ok' : 'optimal'
})
const message = computed(() => t('optimizer.' + status.value, {
  count: selected.value.length, n: Math.abs(TOTAL_EV - (result.value?.used || 0)),
}))

// A new edit, account snapshot or closed dialog invalidates any in-flight solution.
const request = computed(() => open.value
  ? JSON.stringify(optimizationInput(props.member, props.pokemon, selected.value, locks.value)) : '')
watch(request, (payload, _, cleanup) => {
  result.value = null
  if (!payload) return
  if (!selected.value.length) {
    result.value = { status: 'empty' }
    return
  }
  let worker
  let active = true
  const timer = setTimeout(() => {
    try {
      worker = new Worker(new URL('../workers/spreadOptimizer.worker.js', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => {
        if (active) result.value = data
        worker.terminate()
      }
      worker.onerror = () => {
        if (active) result.value = { status:'error' }
        worker.terminate()
      }
      worker.postMessage(JSON.parse(payload))
    } catch {
      result.value = { status:'error' }
    }
  }, 75)
  cleanup(() => {
    active = false
    clearTimeout(timer)
    worker?.terminate()
  })
}, { flush: 'sync' })

watch(() => props.member, () => {
  open.value = false
  undo.value = null
  locks.value = []
  excluded.value = []
})
watch(current, () => {
  if (undo.value && STAT_KEYS.some(k => undo.value.after[k] !== current.value[k])) undo.value = null
}, { flush: 'sync' })

function toggle(list, value) {
  const i = list.indexOf(value)
  if (i === -1) list.push(value)
  else list.splice(i, 1)
}
function apply() {
  if (status.value !== 'ok') return
  const next = proposed.value
  if (STAT_KEYS.some(k => !Number.isInteger(next[k]) || next[k] < 0 || next[k] > MAX_PER ||
      (locks.value.includes(k) && next[k] !== current.value[k])) ||
      STAT_KEYS.reduce((sum,k) => sum + next[k], 0) > TOTAL_EV) return
  undo.value = { before: current.value, after: next }
  open.value = false
  emit('apply', { ...next })
}
function revert() {
  if (!undo.value) return
  emit('apply', { ...undo.value.before })
  undo.value = null
}
function metric(g, value) {
  if (!value) return '—'
  if (g.kind === 'speed') return value.current
  return value.range
}
function detail(g) {
  if (g.result?.missing) return t('planner.missing')
  if (g.kind === 'speed') return g.result ? (g.rules.reverse ? '≤ ' : '≥ ') + (g.result.foe + (g.rules.reverse ? -1 : 1)) : '—'
  return localizedName(g.move) || g.scenario.move.slug
}
const real = (k, pts) => calcStat(props.pokemon, k, pts, props.member.nature)
</script>

<template>
  <div class="opt-entry">
    <button class="open-optimizer" type="button" @click="open = true">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">tune</span>
      <strong>{{ t('optimizer.title') }}</strong>
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
    </button>
    <div v-if="undo" class="receipt" role="status">
      <span>{{ t('optimizer.applied', { n:total }) }}</span>
      <button type="button" class="revert-opt" @click="revert">{{ t('planner.undo') }}</button>
    </div>
    <BaseModal :open="open" :title="t('optimizer.title')" max-width="680px" @close="open = false">
      <div class="opt-body">
        <div class="scoreboard">
          <img :src="getPokemonImageUrl(pokemon)" alt="">
          <div class="identity">
            <strong>{{ localizedName(pokemon) }}</strong>
            <small>{{ t('pokemon.natures.' + member.nature) }}</small>
          </div>
          <div class="cost">
            <small>{{ t('optimizer.total') }}</small>
            <div>{{ total }} → <b :class="{ alert: status === 'over' }">{{ result?.used ?? '—' }}</b> / {{ TOTAL_EV }}</div>
          </div>
        </div>
        <div class="section-head">
          <h3>{{ t('planner.goals') }} · {{ selected.length }}/{{ goals.length }}</h3>
          <button type="button" @click="excluded = selected.length === goals.length ? goals.map(g => g.id) : []">
            {{ t(selected.length === goals.length ? 'common.clear' : 'log.selectAll') }}
          </button>
        </div>
        <label v-for="g in goals" :key="g.id" class="constraint"
          :class="{ off: excluded.includes(g.id), blocked: result?.ids?.includes(g.id) }">
          <input type="checkbox" :checked="!excluded.includes(g.id)" @change="toggle(excluded, g.id)">
          <img v-if="g.opponent" :src="getPokemonImageUrl(g.opponent)" alt="">
          <div class="match">
            <strong>{{ t('planner.' + (g.rules?.reverse ? 'reverse' : g.kind)) }} · {{ g.title }}</strong>
            <small>{{ detail(g) }}</small>
          </div>
          <div class="metric">
            <span>{{ metric(g, g.result) }}</span>
            <template v-if="proposed">
              <span aria-hidden="true">→</span>
              <b :class="{ pass: preview.get(g.id)?.pass }">{{ metric(g, preview.get(g.id)) }}</b>
              <span translate="no" class="material-symbols-rounded" :class="{ pass:preview.get(g.id)?.pass }"
                :aria-label="t(preview.get(g.id)?.pass ? 'planner.pass' : 'planner.fail')">{{ preview.get(g.id)?.pass ? 'check_circle' : 'cancel' }}</span>
            </template>
          </div>
        </label>
        <div class="section-head">
          <h3>{{ t('optimizer.spread') }}</h3>
          <button v-if="locks.length" type="button" @click="locks = []">{{ t('optimizer.unlock') }}</button>
          <small v-else>{{ t('optimizer.lockHint') }}</small>
        </div>
        <div class="spread-grid">
          <div class="columns">
            <span>{{ t('optimizer.stat') }}</span><span>{{ t('optimizer.points') }}</span>
            <span></span><span>{{ t('optimizer.actual') }}</span>
          </div>
          <button v-for="k in STAT_KEYS" :key="k" type="button" class="stat-option" :data-stat="k"
            :style="{ '--ink':STAT_COLORS[k] }" :aria-pressed="locks.includes(k)"
            :aria-label="t('optimizer.lock', { stat:t('pokemon.stats.' + k), n:current[k] })" @click="toggle(locks,k)">
            <span class="stat-name">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ locks.includes(k) ? 'lock' : 'lock_open' }}</span>
              {{ t('pokemon.stats.' + k) }}
            </span>
            <span class="shift">{{ current[k] }} → <b>{{ proposed?.[k] ?? '—' }}</b></span>
            <span class="bars" aria-hidden="true">
              <i :style="{ width:current[k] / MAX_PER * 100 + '%' }"></i>
              <i :style="{ width:(proposed?.[k] || 0) / MAX_PER * 100 + '%' }"></i>
            </span>
            <span class="values">{{ real(k,current) }} → <b>{{ proposed ? real(k,proposed) : '—' }}</b></span>
          </button>
        </div>
        <details class="method">
          <summary>{{ t('optimizer.how') }}</summary>
          {{ t('optimizer.method') }}
        </details>
      </div>
      <template #footer>
        <div class="opt-actions">
          <strong role="status" :class="{ pass: status === 'ok' || status === 'optimal', alert: !['working','empty','optimal','ok'].includes(status) }">{{ message }}</strong>
          <button type="button" class="apply-opt" :disabled="status !== 'ok'" @click="apply">{{ t('optimizer.apply') }}</button>
        </div>
      </template>
    </BaseModal>
  </div>
</template>

<style scoped>
.opt-entry { padding: 8px 12px 12px }
.open-optimizer, .receipt {
  width: 100%; display: flex; align-items: center; min-height: 46px; gap: 10px; padding: 7px 12px;
  border-radius: var(--radius-sm); font-size: var(--fs-sm); color: var(--text-primary);
}
.open-optimizer {
  background: linear-gradient(110deg, var(--accent-soft) 68%, transparent 68% 69%,var(--accent-soft) 69% 70%,transparent 70%),
    var(--arena-dots),var(--arena-base);
  border: 1px solid var(--border);
}
.open-optimizer:hover { border-color: var(--accent-text) }
.open-optimizer strong, .receipt > span { flex: 1; text-align: start }
.open-optimizer .material-symbols-rounded, .receipt button { color: var(--accent-text) }
.receipt { padding-bottom: 0; color:var(--success) }
.receipt button, .section-head button { min-height: 44px; font-weight: 700; font-size: 13px; background: none }
.opt-body {
  padding: 12px 18px; font-size: var(--fs-sm); line-height: 1.4;
  font-variant-numeric: tabular-nums; background: var(--arena-surface);
}
.scoreboard {
  display: flex; align-items: center; gap: 10px; padding: 6px 14px 6px 9px;
  background: linear-gradient(108deg, var(--arena-base) 53%, transparent 53%),
    var(--arena-dots),var(--arena-base);
  border-left: 4px solid var(--arena-track); border-radius: var(--radius-sm);
}
.scoreboard img { width: 52px; height: 52px; object-fit: contain }
.identity, .match { min-width: 0; flex: 1; overflow-wrap: anywhere }
small, .method, .columns { font-size: 12px; color: var(--text-secondary); font-weight: 500 }
small { display: block }
.identity strong { font-size: 16px }
.cost { text-align: end; font-weight: 650; white-space: nowrap }
.cost b { font: italic 900 28px/1 var(--arena-numbers); color: var(--accent-text) }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 44px }
.section-head h3 { font-size: 15px; margin: 0; font-weight: 800 }
.section-head button { color: var(--accent-text) }
.section-head small { max-width: 58%; text-align: end }
.constraint {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 9px; cursor: pointer;
  min-height: 52px; border-bottom: 1px solid var(--border); padding: 6px 0;
}
.constraint input { accent-color: var(--arena-track); width: 18px; height: 18px; margin: 0 }
.constraint img { width: 34px; height: 34px; object-fit: contain }
.constraint.off { color: var(--text-muted) }
.constraint.off img { filter: grayscale(1) }
.constraint.blocked { background: var(--accent-soft); color: var(--warning) }
.metric { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); white-space: nowrap }
.metric .material-symbols-rounded { font-size: 17px }
.pass { color: var(--success) }
.alert, .cost .alert { color: var(--warning) }
.columns, .stat-option {
  width: 100%; display: grid; grid-template-columns: 1.15fr .85fr 2fr 1.1fr; gap: 8px; align-items: center;
  border: 0; border-bottom: 1px solid var(--border); padding: 0 7px; text-align: end;
}
.columns { min-height: 26px; background: var(--arena-base) }
.columns span:first-child { text-align: start }
.stat-option { min-height: 44px; font: inherit; color: var(--text-secondary); background: none }
.stat-option:hover, .stat-option[aria-pressed=true] { background: var(--arena-base) }
.stat-name { display: flex; gap: 6px; align-items: center; text-align: start; color: var(--text-primary); font-weight: 650 }
.stat-name .material-symbols-rounded { font-size: 17px; color: var(--text-muted) }
.stat-option[aria-pressed=true] .material-symbols-rounded { color: var(--accent-text) }
.shift, .values { white-space: nowrap }
.shift b { color: var(--ink); display: inline-block; min-width: 2ch; font-size: 15px }
.values b { color: var(--text-primary) }
.bars { display: grid; gap: 3px; transform: skewX(-14deg); background: var(--border-light) }
.bars i { height: 4px; background: var(--text-muted) }
.bars i + i { height: 7px; background: var(--ink) }
.method { line-height: 1.55 }
.method summary { cursor: pointer; line-height: 44px; font-weight: 650 }
.opt-actions { display: flex; width: 100%; align-items: center; gap: 12px; font-size: var(--fs-sm) }
.opt-actions strong { flex: 1; line-height: 1.45 }
.apply-opt {
  min-height: 46px; padding: 8px 18px; max-width: 46%; font-weight: 750; font-size: 14px;
  color: white; background: var(--accent-strong); border-radius: var(--radius-sm);
}
.apply-opt:disabled { background: var(--bg-glass); color: var(--text-muted); cursor: default }
@media(min-width: 541px) and (pointer: fine) {
  .opt-body { padding-block: 8px 0 }
  .scoreboard img { width: 44px; height: 44px }
  .section-head, .section-head button, .stat-option { min-height: 36px }
  .constraint { min-height: 44px; padding-block: 3px }
  .method summary { line-height: 36px }
}
@media(max-width: 540px) {
  .opt-body { padding: 7px 12px 0 }
  .scoreboard { padding: 8px; gap: 6px }
  .identity strong { font-size: 14px }
  .scoreboard img { width: 40px; height: 40px }
  .columns,.stat-option { grid-template-columns: 1.1fr .85fr .9fr 1.1fr; gap: 6px; padding-inline: 2px; font-size: 12px }
  .metric { gap: 4px; font-size: 12px }
  .constraint { min-height: 46px; padding-block: 4px; display: grid; grid-template-columns: 18px 30px minmax(0,1fr); gap: 1px 7px }
  .constraint input,.constraint img { grid-row: 1 / span 2 }
  .metric { grid-column: 3 }
  .match { display: flex; gap: 3px 6px; align-items: baseline; flex-wrap: wrap; font-size: 13px }
  .section-head h3 { font-size: 14px }
  .stat-name { gap: 4px; overflow-wrap: anywhere }
  .apply-opt { padding-inline: 10px }
}
@media(max-width: 370px) {
  .columns,.stat-option { grid-template-columns: 1fr .8fr 1fr }
  .columns span:nth-child(3), .bars { display:none }
  .opt-actions { font-size: 12px }
}
</style>
