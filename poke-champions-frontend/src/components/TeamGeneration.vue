<script setup>
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { SUPPORTED_LOCALES } from '../i18n'
import { journey, startGenerationRun } from '../utils/teamJourney'
import { validSelection } from '../utils/teamGeneration/validation'
import { trackEvent } from '../utils/analytics'
import TeamImprovements from './TeamImprovements.vue'
import TeamOpening from './TeamOpening.vue'
import { parseOpponentNames } from '../utils/opponentInput'
import TeamPlanDetails from './TeamPlanDetails.vue'
import TeamOptionComparison from './TeamOptionComparison.vue'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import BattleModeSwitch from './ui/BattleModeSwitch.vue'
import { createGenerationSource, freshCatalog } from '../api/teamGeneration'
import { createRequest, draftKey, TACTICS } from '../utils/teamGeneration/request'
import { confirmPlan, createGenerationSession, preparePreviews } from '../utils/teamGeneration/session'
import { speciesKey } from '../utils/teamCheckup'
import { STAT_KEYS } from '../utils/teamStats'
import { buildMegaCandidatesByDex, isMegaPokemon, resolveEffectivePokemon } from '../utils/battleRules'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { withFormLabel } from '../data/pokemonFormLabels'
import { localizedName } from '../utils/localizedName'
import { searchMatchRank } from '../utils/searchNormalize'

const props = defineProps({ members: Array, format: String, roster: Array, rulesVersion: String, invalidated: Boolean })
const emit = defineEmits(['apply', 'close'])
const { t, te, locale } = useI18n()
const route = useRoute()
const router = useRouter()
function switchLocale(to) {
  if (to === locale.value) return
  trackEvent('language_switch', { from_locale: locale.value, to_locale: to })
  router.replace({ name: route.name, params: { ...route.params, locale: to }, query: route.query, hash: route.hash })
}
const mode = format => t('vgcMetaPage.' + (format === 'singles' ? 'modeSingle' : 'modeDouble'))
const label = value => localizedName(value) || value?.name || value?.apiName || '—'
const pokemonName = p => withFormLabel(p.apiName, label(p), locale.value)
const byDex = buildMegaCandidatesByDex(props.roster)
const display = m => resolveEffectivePokemon(m, byDex)
const before = draftKey(props.format, props.members)
const input = { slots: props.members, rulesVersion: props.rulesVersion, dataVersion: new Date().toISOString() }
const initial = createRequest({ ...input, format: props.format })
const locks = ref(initial.locks)
const fixed = new Set(props.members.filter(m => m.pokemon).map(m => speciesKey(m.pokemon)))
const editing = ref(null)
const format = ref(props.format)
const tactic = ref('auto')
const megaSlots = ref(null)
const confirmed = ref(!initial.confirmations.length)
const query = ref('')
const excluded = ref([])
const matches = computed(() => {
  if (!query.value.trim()) return []
  const banned = new Set([...fixed, ...excluded.value.map(speciesKey)])
  return props.roster.filter(p => !isMegaPokemon(p) && !banned.has(speciesKey(p)))
    .map(p => ({ p, rank: searchMatchRank([p.apiName, p.chineseName, p.displayName, p.japaneseName], query.value) }))
    .filter(row => row.rank >= 0).sort((a, b) => a.rank - b.rank).slice(0, 6)
})

const session = createGenerationSession(createGenerationSource())
const progress = ref(null)
const error = ref(props.invalidated ? { code: 'stale' } : null)
const stale = ref(props.invalidated)
const result = shallowRef(null)
const opponentText = ref('')
const updating = ref(false)
const unavailable = ref(false)
const opponents = computed(() => parseOpponentNames(opponentText.value, props.roster))
const invalid = computed(() => opponents.value.unknown.length > 0 || opponents.value.found.length > 6 ||
  opponents.value.found.some(isMegaPokemon))
const index = ref(0)
const trial = shallowRef(null)
const history = shallowRef([])
const feedback = ref('')
const editingPlan = ref(false)
const shown = computed(() => trial.value?.result || result.value)
const preview = computed(() => shown.value?.members[index.value])
const plan = computed(() => shown.value?.plans[index.value])
const improvements = ref(null)
const focusImprovements = () => nextTick(() => improvements.value?.focus())
watch(index, () => { feedback.value = '' })
const direction = computed(() => result.value && t('generation.compare.' + result.value.plans[index.value].direction))
const review = ref(false)
const action = ref(null)
watch([() => !!progress.value, stale, review], () => {
  if (action.value?.parentElement) action.value.parentElement.scrollTop = 0
  action.value?.focus({ preventScroll: true })
}, { flush: 'post' })
watch(plan, current => {
  if (!current || review.value || stale.value) return
  const { lead, back } = current.selection
  const members = preview.value.map((m, slotIdx) => ({ ...m, display: display(m), slotIdx }))
  if (lead.length !== (format.value === 'singles' ? 1 : 2) ||
      !validSelection(format.value, members, [...lead, ...back])) return
  trackEvent('team_gen_advice', { battle_format: format.value, source: current.advice.source })
  journey.advice(format.value, 'generated')
}, { flush: 'post' })
let finishRun
let revision = 0

function stopUpdate() {
  revision++
  session.cancel()
  updating.value = editingPlan.value = false
  feedback.value = ''
}

function cancel() {
  finishRun?.('cancelled')
  stopUpdate()
  trial.value = null
  history.value = []
  progress.value = null
  result.value = null
  updating.value = unavailable.value = false
  opponentText.value = ''
  review.value = false
}
onBeforeUnmount(cancel)
watch([() => draftKey(props.format, props.members), () => props.invalidated, () => props.rulesVersion], () => {
  cancel()
  stale.value = true
  error.value = { code: 'stale' }
}, { flush: 'sync' })

async function search() {
  cancel()
  const id = revision
  error.value = null
  progress.value = { phase: 'load' }
  finishRun = startGenerationRun(format.value, fixed.size)
  try {
    const request = createRequest({ ...input, format: format.value, tactic: tactic.value, megaSlots: megaSlots.value,
      excluded: excluded.value, locks: locks.value })
    const response = await session.start(request, id, message => { progress.value = message })
    if (!response || revision !== id) return
    if (response.error) {
      error.value = response.error
      editing.value = error.value.slot ?? null
      return
    }
    index.value = 0
    result.value = { request, data: response.data, members: preparePreviews(request, response.data, response.plans),
      plans: response.plans, names: [], source: response.data.source, asOf: response.data.asOf.slice(0, 10) }
  } catch {
    if (revision === id) error.value = { code: 'data' }
  } finally {
    if (revision === id) {
      progress.value = null
      finishRun(error.value?.code, result.value?.plans.length)
    }
  }
}

function restore() {
  if (trial.value) return
  stopUpdate()
  opponentText.value = ''
  refresh([])
}

function recalculate() {
  if (invalid.value || !opponents.value.found.length) return
  refresh(opponents.value.found.map(p => p.apiName))
}

function adopt() {
  if (!trial.value || updating.value) return
  const i = index.value
  history.value = [...history.value, { i, plan: result.value.plans[i] }]
  result.value = trial.value.result
  trial.value = null
  feedback.value = 'adopted'
  focusImprovements()
}

function discard() {
  trial.value = null
  feedback.value = ''
  focusImprovements()
}

// Rebuild on undo too: the opponent list may have changed since adoption.
async function refresh(names, edit = null, undo = false) {
  if (trial.value || updating.value || stale.value) return
  const { request, data } = result.value
  const plans = result.value.plans.slice()
  const i = index.value
  const previous = history.value.findLastIndex(entry => entry.i === i)
  if (undo) {
    if (previous < 0) return
    plans[i] = history.value[previous].plan
  }
  const id = ++revision
  updating.value = true
  editingPlan.value = !!edit || undo
  feedback.value = ''
  unavailable.value = false
  try {
    const response = await session.start(request, id, undefined, { data, plans, names, edit })
    if (!response || id !== revision) return
    if (response.error || response.plans.length !== plans.length ||
        response.plans.some((p, j) => (!edit || j !== i) && p.key !== plans[j].key)) throw new Error('invalidPlan')
    if (response.unchanged) {
      feedback.value = response.unchanged
      return
    }
    const updated = { ...result.value, names, plans: response.plans,
      members: preparePreviews(request, data, response.plans) }
    if (edit) {
      if (!response.change) throw new Error('invalidChange')
      trial.value = { result: updated, change: response.change }
    } else {
      result.value = updated
      if (undo) {
        history.value = history.value.filter((_, j) => j !== previous)
        feedback.value = 'undone'
      }
    }
  } catch {
    if (revision !== id) return
    if (editingPlan.value) feedback.value = 'failed'
    else unavailable.value = true
  } finally {
    if (revision === id) {
      if (editingPlan.value) focusImprovements()
      updating.value = editingPlan.value = false
    }
  }
}

async function apply() {
  if (trial.value || updating.value || !review.value || progress.value || stale.value || props.invalidated) return
  const id = revision
  const { request, data, plans } = result.value
  const selected = index.value
  progress.value = { phase: 'recheck' }
  try {
    const catalog = await freshCatalog()
    if (revision !== id) return
    if (props.invalidated || draftKey(props.format, props.members) !== before) throw new Error('stale')
    const members = confirmPlan(request, { ...data, ...catalog }, plans[selected], preview.value, format.value, props.rulesVersion)
    emit('apply', { before, format: request.format, members })
  } catch {
    if (revision !== id) return
    cancel()
    stale.value = true
    trackEvent('builder_issue', { battle_format: request.format, source: 'generated', action: 'recheck', status: 'data' })
    error.value = { code: 'recheckFailed' }
  } finally {
    if (revision === id) progress.value = null
  }
}

const problem = computed(() => {
  const { code, slot, field = '' } = error.value
  const [key, part] = field.split('.')
  const name = key === 'moves' && part ? t('generation.move', { n: Number(part) + 1 })
    : key === 'statPoints' && part ? t('pokemon.stats.' + part)
    : te('generation.' + key) ? t('generation.' + key) : ''
  return [slot != null && t('generation.slot', { n: slot + 1 }), name,
    t('generation.' + (te('generation.' + code) ? code : 'data'))].filter(Boolean).join(' · ')
})
</script>

<template>
  <BaseModal open :title="t('generation.title')" :max-width="preview && !review ? '1020px' : '680px'" @close="emit('close')">
    <div v-if="progress" class="working" role="status" aria-live="polite" aria-atomic="true" ref="action" tabindex="-1">
      {{ t('generation.' + progress.phase) }}
      <progress :aria-label="t('generation.' + progress.phase)" v-if="progress.total > 1" :value="progress.done" :max="progress.total" />
      <progress :aria-label="t('generation.' + progress.phase)" v-else />
    </div>
    <div v-else-if="preview" class="panel" ref="action" tabindex="-1">
      <div class="row">
        <strong>{{ review ? t('generation.notes.review') : t('library.comparison') }} · {{ mode(format) }}</strong>
        <select class="language" :value="locale" :aria-label="t('nav.language')" @change="switchLocale($event.target.value)">
          <option v-for="loc in SUPPORTED_LOCALES" :key="loc" :value="loc">{{ t('langSwitcher.' + loc) }}</option>
        </select>
      </div>
      <template v-if="!review">
        <p>{{ result.source }} · {{ result.asOf }}</p>
        <details v-if="!trial" class="opponents">
          <summary>{{ t('generation.advice.choose') }}</summary>
          <form @submit.prevent="recalculate">
            <label>{{ t('generation.advice.input') }}
              <input v-model="opponentText" type="search" autocomplete="off" :disabled="updating" @input="unavailable = false">
            </label>
            <p v-if="invalid || unavailable" role="alert">{{ t('generation.advice.invalid') }}</p>
            <p v-else-if="opponents.found.length">{{ opponents.found.map(pokemonName).join(' / ') }}</p>
            <div class="pins">
              <button type="submit" :disabled="!opponents.found.length || invalid || updating">{{ t('generation.advice.run') }}</button>
              <button type="button" :disabled="editingPlan" @click="restore">{{ t('generation.advice.reset') }}</button>
              <span v-if="updating && !editingPlan" role="status">{{ t('generation.advice.wait') }}</span>
            </div>
          </form>
        </details>
        <p v-if="!trial" role="status">{{ t('generation.advice.' + plan.advice.source, { n: plan.advice.count }) }}</p>
        <TeamOptionComparison :locked="!!trial || updating" :plans="shown.plans" :members="shown.members" :cores="initial.slots" :roster="result.data.roster"
          :display="display" :name="pokemonName" :index="index" @select="index = $event" />
        <div ref="improvements" tabindex="-1" class="improvements">
          <TeamImprovements :plan="plan" :change="trial?.change" :members="preview" :previous="result.members[index]"
            :direction="direction" :roster="result.data.roster" :name="pokemonName" :display="display"
            :busy="editingPlan" :disabled="updating" :feedback="feedback" :can-undo="history.some(entry => entry.i === index)"
            @try="refresh(result.names, { index, issueIndex: $event })"
            @undo="refresh(result.names, null, true)" @stop="stopUpdate" />
        </div>
        <TeamOpening :key="index" :plan="plan" :members="preview" :name="pokemonName" :display="display" />
        <p v-if="plan.advice.source !== 'roles'">{{ t('generation.notes.assumptions') }}</p>
        <p v-if="!plan.evidence.partners.samples">{{ t('generation.notes.noSample') }}</p>
      </template>
      <template v-else>
        <p v-if="props.format !== format">{{ mode(props.format) }} → {{ mode(format) }}</p>
        <p>{{ t('generation.notes.confirm') }}</p>
      </template>
      <strong aria-live="polite">{{ direction }} · {{ t('generation.preview') }}</strong>
      <TeamPlanDetails :key="index" :plan="plan" :members="preview" :original="members"
        :display="display" :name="pokemonName" :review="review" />
      <p>{{ t('generation.estimate') }}</p>
    </div>
    <div v-else class="panel" ref="action" tabindex="-1">
      <p v-if="error" role="alert">{{ problem }}</p>
      <template v-if="!stale">
        <div class="row">
          <strong>{{ t('generation.cores', { n: initial.slots.filter(Boolean).length }) }}</strong>
          <BattleModeSwitch v-model="format" team-format />
        </div>
        <div class="slots" :class="{ dense: initial.slots.filter(Boolean).length > 1 }">
          <template v-for="(m, i) in members" :key="i">
            <button v-if="m.pokemon" :title="pokemonName(display(m))" :aria-expanded="editing === i" @click="editing = editing === i ? null : i">
              <img :src="getPokemonImageUrl(display(m))" alt="" width="48" height="48">
              <span>{{ pokemonName(display(m)) }}</span>
            </button>
            <div v-else class="hole"><b>+</b>{{ i + 1 }}</div>
          </template>
        </div>
        <p>{{ t('generation.hint') }}</p>
        <section v-if="editing != null">
          <strong>{{ pokemonName(members[editing].pokemon) }} · {{ t('generation.keep') }}</strong>
          <div class="pins">
            <label><input v-model="locks[editing].nature" type="checkbox">{{ t('pokemon.natures.' + members[editing].nature) }}</label>
            <label v-for="field in ['ability', 'baseAbility', 'heldItem'].filter(f => f === 'heldItem' || members[editing][f])" :key="field">
              <input v-model="locks[editing][field]" type="checkbox">{{ t('generation.' + field) }} · {{ label(members[editing][field]) }}
            </label>
            <template v-for="(move, j) in members[editing].moves" :key="j">
              <label v-if="move"><input v-model="locks[editing].moves[j]" type="checkbox">{{ j + 1 }} · {{ label(move) }}</label>
            </template>
          </div>
          <div class="pins">
            <label v-for="key in STAT_KEYS" :key="key">
              <input v-model="locks[editing].statPoints[key]" type="checkbox">{{ t('pokemon.stats.' + key) }} {{ members[editing].statPoints[key] }}
            </label>
          </div>
        </section>
        <label v-if="initial.confirmations.length" class="confirm">
          <input v-model="confirmed" type="checkbox">{{ t('generation.confirm') }}
        </label>
        <div class="options">
          <label>{{ t('generation.tactic') }}
            <select v-model="tactic">
              <option v-for="id in TACTICS" :key="id" :value="id">{{ t('generation.' + id) }}</option>
            </select>
          </label>
          <label>{{ t('generation.megaSlots') }}
            <select v-model="megaSlots">
              <option :value="null">{{ t('generation.auto') }}</option>
              <option v-for="n in [0, 1, 2]" :key="n" :value="n">{{ n }}</option>
            </select>
          </label>
        </div>
        <label>{{ t('generation.exclude') }}
          <input v-model="query" type="search" :placeholder="t('generation.find')">
        </label>
        <div v-if="query.trim()" class="pins">
          <button v-for="{ p } in matches" :key="p.apiName" @click="excluded.push(p); query = ''">{{ pokemonName(p) }} ＋</button>
          <p v-if="!matches.length">{{ t('generation.none') }}</p>
        </div>
        <div v-if="excluded.length" class="pins">
          <button v-for="(p, i) in excluded" :key="p.apiName" @click="excluded.splice(i, 1)">{{ pokemonName(p) }} ×</button>
        </div>
      </template>
    </div>
    <template #footer>
      <BaseButton v-if="progress" class="cancel-generation" @click="cancel">{{ t(progress.phase === 'recheck' ? 'common.cancel' : 'generation.cancel') }}</BaseButton>
      <BaseButton v-else-if="stale" @click="emit('close')">{{ t('generation.close') }}</BaseButton>
      <template v-else-if="review">
        <BaseButton class="preview-button" @click="review = false">{{ t('generation.notes.return') }}</BaseButton>
        <BaseButton class="preview-button" variant="primary" @click="apply">{{ t('generation.compare.apply', { name: direction }) }}</BaseButton>
      </template>
      <template v-else-if="trial">
        <BaseButton @click="discard">{{ t('generation.fix.discard') }}</BaseButton>
        <BaseButton variant="primary" @click="adopt">{{ t('generation.fix.adopt') }}</BaseButton>
      </template>
      <template v-else-if="preview">
        <BaseButton class="preview-button" @click="cancel">{{ t('generation.back') }}</BaseButton>
        <BaseButton class="preview-button" variant="primary" :disabled="updating" @click="review = true">{{ t('generation.notes.reviewName', { name: direction }) }}</BaseButton>
      </template>
      <BaseButton v-else variant="primary" :disabled="!confirmed" @click="search">{{ t('generation.start') }}</BaseButton>
    </template>
  </BaseModal>
</template>

<style scoped>
.panel, .working { flex: none; display: grid; gap: 12px; padding: 16px; color: var(--text-primary); font-size: var(--fs-sm); line-height: 1.5; }
.improvements, .opponents { min-width: 0; }
.improvements { scroll-margin: 12px; }
.opponents form { padding: 6px 0; }
.opponents summary { cursor: pointer; font-weight: 700; color: var(--accent-text); }
.opponents button:disabled { opacity: .55; cursor: default; }
.working { justify-items: center; padding: 48px 12px; }
progress { accent-color: var(--accent-strong); width: 70%; }
.row, .pins, .pins label, .confirm { display: flex; align-items: center; gap: 8px; }
.row { justify-content: space-between; flex-wrap: wrap; }
strong { font-size: var(--fs-md); }
p { margin: 0; color: var(--text-secondary); }
[role="alert"] { color: var(--accent-text); }
.slots, .options { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.options { grid-template-columns: 1fr 1fr; gap: 12px; }
button, select, input[type="search"], .hole, section { color: inherit; font: inherit; border-radius: var(--radius-sm); background: var(--bg-primary); border: 1px solid var(--border-light); padding: 8px; min-height: 38px; }
button, select, .confirm, .pins label { cursor: pointer; }
.slots > * { display: grid; justify-items: center; align-content: center; padding: 4px 1px; overflow: hidden; font-size: 12px; }
.slots span { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.hole { border-style: dashed; color: var(--text-secondary); background: transparent; }
.hole b { font-size: 21px; font-weight: 400; line-height: 48px; }
button:hover, [aria-pressed="true"], [aria-expanded="true"], .confirm { border-color: var(--accent-text); background: var(--accent-soft); }
.pins { flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; }
.pins label { min-height: 34px; }
.confirm { padding: 10px; border-radius: var(--radius-sm); }
input[type="checkbox"] { flex: none; width: 17px; height: 17px; accent-color: var(--accent-strong); }
select, input[type="search"] { display: block; width: 100%; margin-top: 5px; min-height: 42px; }
.language { width: auto; margin: 0; min-height: 36px; }
/* Keep cancel away from the review/apply button that replaces it. */
.cancel-generation { margin-inline-end: auto; }
@media (max-width: 768px) {
  button, .pins label, .confirm, select, input[type="search"], .language { min-height: 44px; }
  select, input[type="search"] { font-size: 16px; }
}
@media (max-width: 520px) {
  .preview-button { padding-inline: 10px; }
  .panel { padding: 12px; gap: 10px; }
  .slots { gap: 3px; grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .slots.dense { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slots:not(.dense) { display: flex; }
  .slots:not(.dense) .hole { flex: 1; }
  .slots:not(.dense) button { width: 30%; }
  .slots img { width: 38px; object-fit: contain; }
  .slots > * { font-size: 11px; }
}
</style>
