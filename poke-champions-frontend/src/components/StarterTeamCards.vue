<script setup>
import { vOpeningView } from '../utils/openingView'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import { practiceOptions, practicePlan } from '../utils/starterPractice'
import { journey } from '../utils/teamJourney'
import { draftKey } from '../utils/teamGeneration/request'
import { trackEvent } from '../utils/analytics'
import { useI18n } from 'vue-i18n'
import { loadStarterTeams, recheckStarter } from '../api/starterTeams'
import { useLocalePath } from '../composables/useLocalePath'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { STAT_KEYS } from '../utils/teamStats'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const props = defineProps({ initialId: String, appliedId: String, singles: Boolean, stale: Boolean })
const emit = defineEmits(['close', 'apply'])
const stage = ref(props.appliedId ? 'trial' : 'lesson')
const cards = shallowRef([])
const verifying = ref(false)
const error = ref('')
const top = ref(null)
const opponentId = ref('practice')
let closed = false
function close() {
  closed = true
  emit('close')
}
onBeforeUnmount(() => { closed = true })

const selected = ref(props.appliedId || props.initialId || '')
const loading = ref(true)
const team = computed(() => cards.value.find(card => card.id === selected.value))
const groups = computed(() => {
  if (!team.value?.ready) return {}
  const { members, basic: { lead, back } } = team.value
  return { lead, back, bench: members.filter(m => !lead.includes(m) && !back.includes(m)) }
})
const lesson = key => t('starter.' + selected.value + '.' + key)
const name = m => {
  const label = localizedName(m.display) || m.display.apiName
  // Some Japanese roster rows share the same label across forms.
  if (locale.value === 'ja' && m.display.mega && !label.startsWith('メガ')) {
    return 'メガ' + label + (m.display.apiName.match(/-mega-([xyz])$/)?.[1]?.toUpperCase() || '')
  }
  if (locale.value === 'ja' && m.display.apiName.endsWith('-female')) return label + '♀'
  if (locale.value === 'ja' && m.display.apiName === 'rotom-wash') return 'ウォッシュロトム'
  if (locale.value === 'en' && m.display.mega) return label.replace(/ [xyz]$/, suffix => suffix.toUpperCase())
  return label
}
const names = list => list.map(name).join(' / ')
const points = m => STAT_KEYS.filter(k => m.statPoints[k]).map(k => t('pokemon.stats.' + k) + ' ' + m.statPoints[k]).join(' · ')
function target(value, side) {
  if (typeof value !== 'string') return name(value)
  if (side === 'theirs' && value === 'foes') return t('starter.allies')
  return t('starter.' + value)
}

const options = computed(() => team.value?.ready ? practiceOptions(team.value, cards.value) : [])
const opponent = computed(() => options.value.find(o => o.id === opponentId.value))
const plan = computed(() => stage.value === 'trial' ? practicePlan(team.value, opponent.value) : null)

function show(stageName) {
  stage.value = stageName
  nextTick(() => {
    top.value?.scrollIntoView({ block: 'start' })
    top.value?.focus({ preventScroll: true })
  })
}
function issue(action, reason) {
  const status = ['stale', 'data'].includes(reason) ? reason : 'unavailable'
  trackEvent('builder_issue', { battle_format: 'doubles', source: 'starter', action, status })
}
async function refresh() {
  if (!props.appliedId) trackEvent('starter_open', { battle_format: 'doubles' })
  loading.value = true
  error.value = ''
  cards.value = await loadStarterTeams()
  if (closed) return
  selected.value = cards.value.find(c => c.id === selected.value)?.id ||
    cards.value.find(c => c.ready)?.id || cards.value[0]?.id
  if (!cards.value.some(card => card.ready)) issue('load', team.value?.reason)
  loading.value = false
}
async function apply() {
  if (verifying.value || props.stale || props.appliedId || !team.value?.ready) return
  verifying.value = true
  try {
    const result = await recheckStarter(team.value)
    if (closed || props.stale) return
    if (result.error) {
      error.value = result.error
      issue('recheck', result.error)
    } else emit('apply', { id: selected.value, members: result.members })
  } catch {
    if (closed || props.stale) return
    issue('recheck', 'data')
    error.value = 'data'
  } finally {
    verifying.value = false
  }
}

watch(() => !loading.value && !props.appliedId && !props.stale && team.value?.ready && selected.value, id => {
  if (!id || closed || error.value) return
  trackEvent('starter_preview', { battle_format: 'doubles', source: id })
  journey.advice('doubles', 'starter')
}, { flush: 'post' })
watch(plan, current => {
  if (!current || closed || props.stale || loading.value || error.value) return
  trackEvent('tactic_run', { battle_format: 'doubles', action: 'practice' })
  journey.advice('doubles', 'starter', props.appliedId ? draftKey('doubles', team.value.members) : null)
}, { flush: 'post' })
watch(selected, () => { opponentId.value = 'practice' })
onMounted(refresh)
</script>

<template>
  <BaseModal open :title="t(stage === 'trial' ? 'starter.trial' : 'starter.title')" max-width="840px" @close="close">
  <section ref="top" tabindex="-1" class="starters" :aria-label="t('starter.title')" :aria-busy="loading">
    <p v-if="stale" role="alert">{{ t('starter.stale') }}</p>
    <p v-else-if="loading || verifying" role="status">{{ t('starter.loading') }}</p>
    <template v-else>
      <div v-if="stage === 'trial' && team.ready && !error" class="trial">
        <strong>{{ lesson('title') }} · {{ t('starter.trialHint') }}</strong>
        <label>{{ t('starter.opponent') }}
          <select v-model="opponentId">
            <option v-for="o in options" :key="o.id" :value="o.id">
              {{ t(o.id === 'practice' || o.id === 'variant' ? 'starter.' + o.id : 'starter.' + o.id + '.title') }} · {{ names(o.lead) }}
            </option>
          </select>
        </label>
        <p>{{ t('starter.assumption') }}</p>
        <details>
          <summary>{{ t('starter.back') }} · {{ names(opponent.back) }}</summary>
          <div v-for="m in [...opponent.lead, ...opponent.back]" :key="m.slotIdx" class="set">
            <b>{{ name(m) }}</b> · {{ localizedName(m.ability) }} · {{ localizedName(m.heldItem) }}
            <p>{{ m.moves.map(localizedName).join(' / ') }}</p>
            <small>{{ t('pokemon.natures.' + m.nature) }} · {{ points(m) }}</small>
          </div>
        </details>
        <div v-if="plan" aria-live="polite" aria-atomic="true">
          <h3>{{ t('starter.recommended') }}</h3>
          <div class="lineup">
            <div v-for="group in ['lead', 'back']" :key="group" class="pair">
              <strong>{{ t('starter.' + group) }}</strong>
              <div v-for="m in plan[group]" :key="m.slotIdx" class="member">
                <img :src="getPokemonImageUrl(m.display)" width="56" height="56" alt="">
                {{ name(m) }}
              </div>
            </div>
          </div>
          <h3>{{ t('starter.answers') }}</h3>
          <div v-for="row in plan.answers" :key="row.foe.slotIdx" class="answer">
            <span>{{ name(row.foe) }}</span><span>→</span><b>{{ name(row.answer) }}</b>
          </div>
          <p>{{ t('starter.estimate') }}</p>
        </div>
        <p v-else role="alert">{{ t('starter.errors.picks') }}</p>
      </div>
      <div v-if="stage === 'lesson' && !appliedId && !error" class="choices" role="group" :aria-label="t('starter.title')">
        <button v-for="card in cards" :key="card.id" type="button" :aria-pressed="card.id === selected" @click="selected = card.id">
          {{ t('starter.' + card.id + '.title') }}
          <small v-if="!card.ready">{{ t('starter.unavailable') }}</small>
        </button>
      </div>
      <article v-if="team.ready && stage === 'lesson' && !error" :key="team.id">
        <p class="intro">{{ lesson('intro') }}</p>
        <div class="lineup">
          <div v-for="(pair, group) in groups" :key="group" class="pair">
            <strong>{{ t('starter.' + group) }}</strong>
            <div v-for="m in pair" :key="m.slotIdx" class="member">
              <img :src="getPokemonImageUrl(m.display)" width="56" height="56" alt="">
              {{ name(m) }}
            </div>
          </div>
        </div>
        <details>
          <summary>{{ t('starter.sets') }}</summary>
          <div v-for="m in team.members" :key="m.slotIdx" class="set">
            <b>{{ name(m) }}</b> · {{ localizedName(m.heldItem) }} ·
            {{ m.baseAbility ? localizedName(m.baseAbility) + ' → ' : '' }}{{ localizedName(m.ability) }}
            <p>{{ m.moves.map(localizedName).join(' / ') }}</p>
            <small>{{ t('pokemon.natures.' + m.nature) }} · {{ points(m) }}</small>
          </div>
        </details>
        <h3 v-opening-view="{ plan: team, format: 'doubles', source: 'starter' }">{{ t('starter.lesson') }}</h3>
        <p>{{ t('starter.scenario') }}</p>
        <details>
          <summary>{{ t('starter.practice') }} · {{ names(team.practice.lead) }}</summary>
          <p>{{ t('starter.back') }} · {{ names(team.practice.back) }}</p>
          <p>{{ t('starter.bench') }} · {{ names(team.practice.members.filter(m => !team.practice.lead.includes(m) && !team.practice.back.includes(m))) }}</p>
        </details>
        <ol>
          <li v-for="(turn, i) in team.turns" :key="i">
            <h4>{{ t('starter.turn', { n: i + 1 }) }}</h4>
            <p>{{ lesson('t' + (i + 1)) }}</p>
            <div class="exchange">
              <div v-for="(actions, side) in (i ? { ours: turn } : { ours: turn, theirs: team.practice.opening })" :key="side">
                <small>{{ t('starter.' + side) }}</small>
                <div v-for="a in actions" :key="a.actor.slotIdx">
                  {{ name(a.actor) }} · <b>{{ localizedName(a.move) }}</b> → {{ target(a.target, side) }}
                </div>
              </div>
            </div>
          </li>
        </ol>
        <aside>
          <h4>{{ t('starter.backup') }}</h4>
          <p>{{ lesson('fail') }}</p>
          <div v-for="(pair, group) in team.alternative" :key="group">
            <b>{{ t('starter.' + group) }}</b> · {{ names(pair) }}
          </div>
        </aside>
        <footer>
          <span>{{ team.rulesVersion }} · {{ team.season }} · v{{ team.version }} · {{ t('starter.date', { date: team.reviewedAt }) }}</span>
          <p v-if="team.adapted">{{ t('starter.adapted') }}</p>
          <a :href="team.sourceUrl" target="_blank" rel="noopener noreferrer">{{ t('starter.source') }} ↗</a>
          <a :href="team.reviewUrl" target="_blank" rel="noopener noreferrer">{{ t('starter.review') }} ↗</a>
        </footer>
      </article>
      <div v-if="error || !team.ready" class="blocked">
        <p role="status">{{ t(error === 'stale' ? 'starter.stale' : 'starter.errors.' + (error || team.reason)) }}</p>
        <button type="button" @click="refresh">{{ t('starter.retry') }}</button>
        <p>{{ t('starter.other') }}</p>
        <RouterLink :to="localePath('/pokemon')">{{ t('starter.dex') }}</RouterLink>
        <button type="button" @click="close">{{ t('starter.builder') }}</button>
      </div>
    </template>
  </section>
  <template #footer>
    <template v-if="!stale && !loading && !verifying && team?.ready && !error">
      <small v-if="!appliedId" class="notice">{{ t(singles ? 'starter.switch' : 'starter.temporary') }}</small>
      <BaseButton v-if="stage === 'lesson'" @click="show('trial')">{{ t('starter.trial') }}</BaseButton>
      <BaseButton v-else @click="show('lesson')">{{ t('starter.return') }}</BaseButton>
      <BaseButton v-if="!appliedId" variant="primary" @click="apply">{{ t('starter.use') }}</BaseButton>
      <BaseButton v-else @click="close">{{ t('generation.close') }}</BaseButton>
    </template>
    <BaseButton v-else @click="close">{{ t('generation.close') }}</BaseButton>
  </template>
  </BaseModal>
</template>

<style scoped>
.notice { flex: 1 0 100%; }
.trial label, .trial select { display: block; width: 100%; margin: 8px 0; }
.trial select { color: inherit; background: var(--bg-primary); padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border-light); font: inherit; }
.trial .lineup { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.answer { display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center; padding: 6px 0; border-top: 1px solid var(--border-light); }
.answer b { color: var(--info); }
.starters {
  flex: none;
  color: var(--text-primary);
  background: var(--bg-secondary);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
  padding: clamp(12px, 2.5vw, 24px);
  font-size: var(--fs-sm);
  line-height: 1.55;
  overflow-wrap: anywhere;
  container-type: inline-size;
}
.choices, .lineup { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
button, summary { cursor: pointer; font: inherit; font-weight: 700; color: var(--text-primary); }
button { min-height: 44px; padding: 6px; background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm); }
button[aria-pressed="true"], button:hover { border-color: var(--info); color: var(--info); }
p, h3, h4 { margin: 0; }
.intro, h3 { margin: 18px 0 8px; font-size: var(--fs-md); font-weight: 700; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 10px 4px; background: var(--bg-primary); border-radius: var(--radius-sm); }
.pair strong { grid-column: 1 / -1; text-align: center; color: var(--text-secondary); }
.pair:first-child strong, li h4 { color: var(--info); }
.member { text-align: center; font-size: 0.85rem; }
.member img { display: block; object-fit: contain; margin: auto; }
summary { padding: 10px 0; color: var(--info); }
.set, footer { border-top: 1px solid var(--border-light); padding: 10px 0; }
small, footer { display: block; color: var(--text-secondary); font-size: 0.82rem; }
ol { margin: 8px 0 0 5px; padding: 0; list-style: none; }
li { position: relative; padding: 0 0 18px 18px; border-left: 2px solid var(--border-light); }
li:last-child { border-color: transparent; }
li::before { content: ''; position: absolute; left: -6px; top: 6px; width: 10px; height: 10px; background: var(--info); border-radius: 50%; }
h4 { font-size: var(--fs-md); margin-bottom: 4px; }
.exchange { display: flex; flex-wrap: wrap; gap: 8px 16px; padding-top: 6px; }
.exchange > div { flex: 1 1 255px; }
aside { background: var(--bg-card); padding: 14px; border-radius: var(--radius-sm); margin-bottom: 16px; }
aside h4 { color: var(--accent-text); }
aside p, footer p { margin-bottom: 8px; }
a { color: var(--info); margin-right: 16px; text-decoration: underline; }
.blocked p { margin: 14px 0; }
.blocked button { padding-inline: 14px; }
@container (max-width: 570px) {
  .lineup, .trial .lineup { grid-template-columns: 1fr; }
  .pair { align-items: center; grid-template-columns: 22% 1fr 1fr; padding: 6px; }
  .pair strong { grid-column: auto; }
  .member img { width: 40px; height: 40px; }
  .choices { gap: 4px; grid-template-columns: 1fr 1fr 1.35fr; }
  .choices button { font-size: 0.83rem; padding: 4px; }
}
</style>
