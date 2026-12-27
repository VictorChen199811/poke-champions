<script setup>
import { BUILDER_SOURCE, useTeamSources } from '../composables/useTeamSources'
import BuildPlanner from '../components/BuildPlanner.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { trackEvent, createSettledTracker } from '../utils/analytics'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { findPokemonByApiName, queryString } from '../utils/pokemonHandoff'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { calcSpeeds } from '../utils/speedTiersCalc'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { useTeamStore } from '../composables/useTeamStore'
import { useAuth } from '../composables/useAuth'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'
import PokemonPicker from '../components/ui/PokemonPicker.vue'
import ShareActions from '../components/ShareActions.vue'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { teamMembers } = useTeamStore()
const { isLoggedIn, waitForInit } = useAuth()

const loading = ref(true)
const allPokemon = ref([])
const allySlots = ref(Array.from({ length: 6 }, () => ({ pokemon: null })))
const foeSlots = ref(Array.from({ length: 6 }, () => ({ pokemon: null })))
const myTeams = ref([])
const myTeamsLoading = ref(false)
const myTeamsError = ref('')
const selectedImportSource = ref(BUILDER_SOURCE)
const selectedSavedTeamMembers = ref(Array.from({ length: 6 }, () => null))
const selectedSavedTeamLoading = ref(false)
const selectedSavedTeamError = ref('')
const savedTeamSnapshotCache = new Map()

const pickerOpen = ref(false)
const pickerSide = ref('ally')
const pickerIndex = ref(0)
const sortMetric = ref('extreme')

/** 含超級進化形態；依圖鑑／形態排序 */
const rosterSorted = computed(() =>
  [...allPokemon.value].sort(comparePokemonByFormId),
)
const { options: importSourceOptions, current: importSource } = useTeamSources(myTeams, selectedImportSource, 'speedCompare.sourceBuilder')
const importedAllyCount = computed(() => allySlots.value.filter((x) => !!x.pokemon).length)

function openPicker(side, index) {
  pickerSide.value = side
  pickerIndex.value = index
  pickerOpen.value = true
}

function closePicker() {
  pickerOpen.value = false
}

function selectPokemon(p) {
  const slots = pickerSide.value === 'ally' ? allySlots.value : foeSlots.value
  slots[pickerIndex.value].pokemon = p
  closePicker()
}

function compareRival(pokemon) {
  const open = foeSlots.value.find(s => !s.pokemon)
  if (open) open.pokemon = pokemon
}

function clearSlot(side, index) {
  const slots = side === 'ally' ? allySlots.value : foeSlots.value
  slots[index].pokemon = null
}
function resolvePokemonFromTeamMember(member) {
  const apiName = member?.pokemon?.apiName
  if (!apiName) return null
  return allPokemon.value.find((x) => x.apiName === apiName) || member.pokemon
}
function buildImportedAllySlots(members) {
  const list = Array.isArray(members) ? members : []
  return Array.from({ length: 6 }, (_, idx) => {
    const member = list[idx]
    const pokemon = resolvePokemonFromTeamMember(member)
    return { pokemon: pokemon || null }
  })
}
function applyImportedMembersToAlly(members) {
  allySlots.value = buildImportedAllySlots(members)
}
function normalizeImportedTeamMembers(snapshot) {
  const list = Array.isArray(snapshot) ? snapshot : []
  return Array.from({ length: 6 }, (_, idx) => {
    const raw = list[idx]
    if (!raw?.pokemon) return null
    return { pokemon: raw.pokemon }
  })
}
async function loadSavedTeamSnapshot(shareCode) {
  if (!shareCode || shareCode === BUILDER_SOURCE) return
  selectedSavedTeamLoading.value = true
  selectedSavedTeamError.value = ''
  try {
    const cached = savedTeamSnapshotCache.get(shareCode)
    if (cached) {
      selectedSavedTeamMembers.value = cached
      return cached
    }
    const { data } = await teamShareApi.getByShareCode(shareCode)
    if (selectedImportSource.value !== shareCode) return
    const members = normalizeImportedTeamMembers(data?.teamSnapshot)
    savedTeamSnapshotCache.set(shareCode, members)
    selectedSavedTeamMembers.value = members
    return members
  } catch {
    if (selectedImportSource.value !== shareCode) return
    selectedSavedTeamMembers.value = Array.from({ length: 6 }, () => null)
    selectedSavedTeamError.value = t('speedCompare.loadSavedTeamError')
    return null
  } finally {
    selectedSavedTeamLoading.value = false
  }
}
async function fetchMyTeamsForImport() {
  myTeamsLoading.value = true
  myTeamsError.value = ''
  try {
    const { data } = await teamShareApi.getMyTeams()
    myTeams.value = Array.isArray(data) ? data : []
  } catch {
    myTeams.value = []
    myTeamsError.value = t('speedCompare.loadTeamsError')
  } finally {
    myTeamsLoading.value = false
  }
}

function pokeLabel(p) {
  return localizedName(p) || p.displayName || p.apiName
}

const comparisonRows = computed(() => {
  const rows = []
  const push = (side, slots) => {
    slots.forEach((slot, slotIndex) => {
      const p = slot.pokemon
      if (!p || !p.statsSynced || !(Number(p.speed) > 0)) return
      const speeds = calcSpeeds(p.speed)
      rows.push({
        key: `${side}-${slotIndex}-${p.apiName}`,
        side,
        slotIndex: slotIndex + 1,
        pokemon: p,
        ...speeds,
      })
    })
  }
  push('ally', allySlots.value)
  push('foe', foeSlots.value)
  const metric = sortMetric.value
  rows.sort((a, b) => (b[metric] || 0) - (a[metric] || 0) || b.base - a.base)
  return rows
})

/* GA4：我方、對手各至少一隻才算一次比較；陣容穩定 1.5 秒後送，同一陣容不重複送 */
const compareTracker = createSettledTracker(1500)
onUnmounted(() => compareTracker.cancel())
watch(
  () => {
    const rows = comparisonRows.value
    const keys = (side) => rows.filter((r) => r.side === side).map((r) => r.pokemon.apiName).sort().join(',')
    const ally = keys('ally')
    const foe = keys('foe')
    return ally && foe ? `${ally}|${foe}` : ''
  },
  (key) => {
    compareTracker.schedule(key, () => trackEvent('speed_compare', {
      ally_count: comparisonRows.value.filter((r) => r.side === 'ally').length,
      foe_count: comparisonRows.value.filter((r) => r.side === 'foe').length,
      sort_metric: sortMetric.value,
    }))
  },
)

const maxForBars = computed(() => {
  const rows = comparisonRows.value
  if (!rows.length) return 1
  return Math.max(...rows.map((r) => r.extreme), 1)
})


watch(
  selectedImportSource,
  async (source) => {
    selectedSavedTeamError.value = ''
    if (source === BUILDER_SOURCE) {
      applyImportedMembersToAlly(teamMembers)
      return
    }
    const option = importSource.value
    if (!option) return
    const members = option.local
      ? normalizeImportedTeamMembers(option.local.members)
      : await loadSavedTeamSnapshot(source)
    if (members && source === selectedImportSource.value) applyImportedMembersToAlly(members)
  },
  { immediate: false },
)

watch(isLoggedIn, async (loggedIn) => {
  if (loggedIn && myTeams.value.length === 0 && !myTeamsLoading.value) {
    await fetchMyTeamsForImport()
  }
  if (!loggedIn) {
    myTeams.value = []
    selectedImportSource.value = BUILDER_SOURCE
    selectedSavedTeamMembers.value = Array.from({ length: 6 }, () => null)
    selectedSavedTeamError.value = ''
    applyImportedMembersToAlly(teamMembers)
  }
})

/** 工具互通：把帶入的寶可夢放進對手方第一個空位（?foe=），我方沿用目前隊伍 */
function applyHandoffFromQuery() {
  const p = findPokemonByApiName(allPokemon.value, queryString(route.query.foe))
  if (!p) return
  const slots = foeSlots.value
  if (slots.some((s) => s.pokemon?.apiName === p.apiName)) return
  const empty = slots.findIndex((s) => !s.pokemon)
  slots[empty < 0 ? 0 : empty].pokemon = p
}

watch(
  () => route.query.foe,
  () => { if (allPokemon.value.length) applyHandoffFromQuery() },
)

/**
 * 分享連結：?ally=a,b,c&foes=x,y（apiName，各最多 6 隻）。只放寶可夢代碼，不含隊伍名稱或代碼。
 * 開啟分享連結時，網址裡的陣容取代原本匯入的我方隊伍；名冊裡找不到的名稱略過。
 */
function namesFromQuery(value) {
  const seen = new Set()
  return queryString(value)
    .split(',')
    .map((name) => findPokemonByApiName(allPokemon.value, name.trim()))
    .filter((p) => p && !seen.has(p.apiName) && seen.add(p.apiName))
    .slice(0, 6)
}
function applySharedLineupFromQuery() {
  const allies = namesFromQuery(route.query.ally)
  const foes = namesFromQuery(route.query.foes)
  if (allies.length) allySlots.value = Array.from({ length: 6 }, (_, i) => ({ pokemon: allies[i] || null }))
  if (foes.length) foeSlots.value = Array.from({ length: 6 }, (_, i) => ({ pokemon: foes[i] || null }))
}
function lineupNames(slots) {
  return slots.map((s) => s.pokemon?.apiName).filter(Boolean)
}
// The link carries a frozen matchup. Hide it as soon as either lineup changes.
const matchup = computed(() => {
  const parts = queryString(route.query.matchup).split(',')
  const allies = lineupNames(allySlots.value)
  const foes = lineupNames(foeSlots.value)
  if (parts.length !== 3 || allies.length !== 1 || foes.length !== 1 ||
    allies[0] !== route.query.ally || foes[0] !== route.query.foes ||
    !parts.slice(0,2).every(v => /^[1-9]\d{0,3}$/.test(v)) || !['normal','wind','room'].includes(parts[2])) return null
  const own = Number(parts[0]), rival = Number(parts[1])
  const first = parts[2] === 'room' ? own < rival : own > rival
  return { own,rival,rule:parts[2],order:own === rival ? 'tie' : first ? 'faster' : 'slower',
    ally:pokeLabel(allySlots.value.find(s=>s.pokemon).pokemon), foe:pokeLabel(foeSlots.value.find(s=>s.pokemon).pokemon) }
})
const roundNumber = computed(() => /^[1-9]\d{0,4}$/.test(queryString(route.query.turn)) ? route.query.turn : null)
const opening = computed(() => {
  const speeds = queryString(route.query.opening).split(',')
  const slots = [...allySlots.value,...foeSlots.value].filter(s => s.pokemon)
  const allies = lineupNames(allySlots.value).length
  const foes = lineupNames(foeSlots.value).length
  if (speeds.length !== allies+foes || !speeds.every(s => /^[1-9]\d{0,3}$/.test(s)) ||
      [allies,foes].some(n => n>2 || n<(roundNumber.value ? 1 : 2)) ||
      lineupNames(allySlots.value).join(',') !== route.query.ally ||
      lineupNames(foeSlots.value).join(',') !== route.query.foes ||
      !['normal','wind','room'].includes(route.query.rule)) return null
  return slots.map((s,i) => ({ name:pokeLabel(s.pokemon),speed:speeds[i],ally:i<allies }))
})
function speedShareUrl() {
  const query = {}
  const allies = lineupNames(allySlots.value)
  const foes = lineupNames(foeSlots.value)
  if (allies.length) query.ally = allies.join(',')
  if (foes.length) query.foes = foes.join(',')
  if (opening.value) Object.assign(query,{ opening:route.query.opening,rule:route.query.rule })
  if (opening.value && roundNumber.value) query.turn = roundNumber.value
  if (matchup.value) query.matchup = route.query.matchup
  return new URL(router.resolve({ path: route.path, query }).href, window.location.origin).href
}

onMounted(async () => {
  loading.value = true
  try {
    const { data } = await pokemonRosterApi.getPokemonList()
    allPokemon.value = Array.isArray(data) ? data : []
    applyImportedMembersToAlly(teamMembers)
    applySharedLineupFromQuery()
    applyHandoffFromQuery()
    await waitForInit()
    if (isLoggedIn.value) await fetchMyTeamsForImport()
  } catch (e) {
    console.error(e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="container arena-page speed-compare-page">
    <PageHeader icon="compare_arrows" :title="t('speedCompare.title')" />

    <AsyncState v-if="loading" />

    <template v-else>
      <section v-if="opening" class="speed-snapshot arena-strip">
        <h2 v-if="roundNumber">{{ t('rounds.turn',{n:roundNumber}) }} · {{ t('nav.speedCompare') }}</h2>
        <h2 v-else>{{ t('leads.opening') }} · {{ t('duel.' + route.query.rule) }}</h2>
        <div class="four-speeds">
          <span v-for="(p,i) in opening" :key="i" :class="{ally:p.ally}">{{ t(p.ally?'duel.attack':'duel.incoming') }} · {{ p.name }} <b>{{ p.speed }}</b></span>
        </div>
      </section>
      <section v-if="matchup" class="speed-snapshot arena-strip">
        <h2>{{ t('checkup.title') }} · {{ t('duel.' + matchup.rule) }}</h2>
        <div>
          <span>{{ matchup.ally }} <b>{{ matchup.own }}</b></span>
          <strong>{{ t('duel.' + matchup.order) }}</strong>
          <span>{{ matchup.foe }} <b>{{ matchup.rival }}</b></span>
        </div>
      </section>
      <BuildPlanner :roster="rosterSorted" :allies="allySlots.map(s => s.pokemon).filter(Boolean)"
        :foes="foeSlots.map(s => s.pokemon).filter(Boolean)" @compare="compareRival" />
      <section class="team-import-card arena-strip">
        <div class="team-import-head">
          <h2 class="team-import-title">{{ t('speedCompare.importTeamTitle') }}</h2>
          <div class="team-import-source">
            <label class="field-label" for="speed-source">{{ t('speedCompare.importSourceLabel') }}</label>
            <select id="speed-source" v-model="selectedImportSource" class="field-select team-source-select">
              <option v-for="opt in importSourceOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
        </div>
        <p v-if="!isLoggedIn" class="team-import-hint">{{ t('speedCompare.loginForSavedTeams') }}</p>
        <p v-else-if="myTeamsLoading" class="team-import-hint">{{ t('speedCompare.loadingTeams') }}</p>
        <p v-else-if="myTeamsError" class="team-import-hint error">{{ myTeamsError }}</p>
        <p v-else-if="myTeams.length === 0" class="team-import-hint">{{ t('speedCompare.noSavedTeams') }}</p>
        <p v-if="selectedImportSource !== BUILDER_SOURCE && selectedSavedTeamLoading" class="team-import-hint">
          {{ t('common.loading') }}
        </p>
        <p v-if="selectedImportSource !== BUILDER_SOURCE && selectedSavedTeamError" class="team-import-hint error">
          {{ selectedSavedTeamError }}
        </p>
        <p
          v-if="!selectedSavedTeamLoading && !selectedSavedTeamError"
          class="team-import-hint success"
        >
          {{ t('speedCompare.importAppliedToAlly', { count: importedAllyCount }) }}
        </p>
      </section>

      <section class="slots-section">
        <div class="slots-column">
          <h2 class="slots-heading ally">{{ t('speedCompare.allyTitle') }}</h2>
          <div class="slot-grid">
            <div
              v-for="(slot, idx) in allySlots"
              :key="'a-' + idx"
              role="button"
              tabindex="0"
              class="slot-tile"
              :class="{ filled: slot.pokemon }"
              @click="openPicker('ally', idx)"
              @keydown.enter.self.prevent="openPicker('ally', idx)"
              @keydown.space.self.prevent="openPicker('ally', idx)"
            >
              <template v-if="slot.pokemon">
                <img :src="getPokemonImageUrl(slot.pokemon)" class="slot-img" alt="" />
                <span class="slot-name">{{ pokeLabel(slot.pokemon) }}</span>
                <span class="slot-spd">{{ slot.pokemon.speed }}</span>
                <button type="button" class="slot-clear" :aria-label="t('common.remove')" @click.stop="clearSlot('ally', idx)">×</button>
              </template>
              <template v-else>
                <span translate="no" class="material-symbols-rounded slot-plus" aria-hidden="true">add</span>
                <span class="slot-placeholder">{{ t('speedCompare.slotEmpty', { n: idx + 1 }) }}</span>
              </template>
            </div>
          </div>
        </div>
        <div class="slots-column">
          <h2 class="slots-heading foe">{{ t('speedCompare.foeTitle') }}</h2>
          <div class="slot-grid">
            <div
              v-for="(slot, idx) in foeSlots"
              :key="'f-' + idx"
              role="button"
              tabindex="0"
              class="slot-tile"
              :class="{ filled: slot.pokemon }"
              @click="openPicker('foe', idx)"
              @keydown.enter.self.prevent="openPicker('foe', idx)"
              @keydown.space.self.prevent="openPicker('foe', idx)"
            >
              <template v-if="slot.pokemon">
                <img :src="getPokemonImageUrl(slot.pokemon)" class="slot-img" alt="" />
                <span class="slot-name">{{ pokeLabel(slot.pokemon) }}</span>
                <span class="slot-spd">{{ slot.pokemon.speed }}</span>
                <button type="button" class="slot-clear" :aria-label="t('common.remove')" @click.stop="clearSlot('foe', idx)">×</button>
              </template>
              <template v-else>
                <span translate="no" class="material-symbols-rounded slot-plus" aria-hidden="true">add</span>
                <span class="slot-placeholder">{{ t('speedCompare.slotEmpty', { n: idx + 1 }) }}</span>
              </template>
            </div>
          </div>
        </div>
      </section>

      <section v-if="comparisonRows.length" class="result-section">
        <div class="result-toolbar">
          <h2>{{ t('speedCompare.resultTitle') }}</h2>
          <label class="sort-label">
            <span>{{ t('speedCompare.sortBy') }}</span>
            <select v-model="sortMetric" class="sort-select">
              <option value="extreme">{{ t('speedCompare.sortExtreme') }}</option>
              <option value="maxSpd">{{ t('speedCompare.sortMax') }}</option>
              <option value="noEv">{{ t('speedCompare.sortNoEv') }}</option>
              <option value="base">{{ t('speedCompare.sortBase') }}</option>
            </select>
          </label>
          <ShareActions
            class="result-share"
            size="sm"
            content-type="speed_compare"
            :url="speedShareUrl"
            :text="t('speedCompare.shareText')"
          />
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('speedCompare.colSide') }}</th>
                <th>{{ t('speedCompare.colPokemon') }}</th>
                <th>{{ t('speedCompare.colBase') }}</th>
                <th>{{ t('speedCompare.colNoEv') }}</th>
                <th>{{ t('speedCompare.colMax') }}</th>
                <th>{{ t('speedCompare.colExtreme') }}</th>
                <th>{{ t('speedCompare.colBar') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.key">
                <td>
                  <span class="side-tag" :class="row.side">{{ row.side === 'ally' ? t('speedCompare.sideAlly') : t('speedCompare.sideFoe') }}</span>
                  <span class="slot-num">#{{ row.slotIndex }}</span>
                </td>
                <td class="col-poke">
                  <img :src="getPokemonImageUrl(row.pokemon)" class="poke-mini" alt="" />
                  <span>{{ pokeLabel(row.pokemon) }}</span>
                </td>
                <td>{{ row.base }}</td>
                <td>{{ row.noEv }}</td>
                <td>{{ row.maxSpd }}</td>
                <td class="highlight">{{ row.extreme }}</td>
                <td class="bar-cell">
                  <div class="bar-track">
                    <div
                      class="bar-fill"
                      :class="row.side"
                      :style="{ width: `${(row.extreme / maxForBars) * 100}%` }"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p v-else class="empty-hint">{{ t('speedCompare.emptyHint') }}</p>
    </template>

    <PokemonPicker
      :open="pickerOpen"
      :title="t('speedCompare.pickerTitle')"
      :pokemon="rosterSorted"
      @select="selectPokemon"
      @close="closePicker"
    >
      <template #sub="{ pokemon: p }">
        {{ t('speedCompare.colBase') }} {{ p.speed }}
        <span v-if="p.mega || p.isMega" class="mega-tag">Mega</span>
      </template>
      <template #extra="{ pokemon: p }">
        <span
          v-for="tn in (p.types || [])"
          :key="tn"
          class="type-chip"
          :class="typeBadgeClasses(tn)"
        >{{ t('pokemon.types.' + String(tn || '').toLowerCase(), tn) }}</span>
      </template>
    </PokemonPicker>

    <ToolInfoPanel section-key="speedCompare" />
  </div>
</template>

<style scoped>
.speed-snapshot { padding:12px; margin:0 0 16px; }
.speed-snapshot h2 { font-size:var(--fs-sm); color:var(--text-secondary); }
.speed-snapshot div { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; text-align:center; gap:8px; font-size:var(--fs-sm); overflow-wrap:anywhere; }
.speed-snapshot .four-speeds { grid-template-columns:repeat(4,1fr); gap:8px; }
.four-speeds .ally { color:var(--eff-resist); }
@media(max-width:620px) { .speed-snapshot .four-speeds { grid-template-columns:1fr 1fr; } }
.speed-snapshot b { display:block; font:italic 800 26px var(--arena-numbers); }
.speed-snapshot strong { color:var(--accent-text); }
.speed-compare-page {
  padding-bottom: 48px;
}

.team-import-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  margin-bottom: 18px;
}

.team-import-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.team-import-title {
  margin: 0;
  font-size: var(--fs-md);
  font-weight: 700;
}

.team-import-source {
  width: min(360px, 100%);
}

.field-label {
  display: block;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 6px;
}

.field-select {
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-family: inherit;
}

.team-source-select {
  min-width: 240px;
}

.team-import-hint {
  margin: 0 0 8px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.team-import-hint.error {
  color: var(--danger);
}
.team-import-hint.success {
  color: var(--accent-text);
  margin-bottom: 0;
}

.slots-section {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-bottom: 32px;
}

@media (max-width: 768px) {
  .team-import-head {
    flex-direction: column;
  }

  .team-import-source {
    width: 100%;
  }

  .team-source-select {
    min-width: 0;
  }

  .slots-section {
    grid-template-columns: 1fr;
  }
}

.slots-heading {
  font-size: var(--fs-md);
  margin: 0 0 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.slots-heading.ally {
  color: var(--side-ally);
}

.slots-heading.foe {
  color: var(--side-enemy);
}

.slot-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

@media (max-width: 640px) {
  .slot-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

.slot-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 100px;
  padding: 10px 8px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  cursor: pointer;
  font-family: inherit;
  color: var(--text-secondary);
  transition: border-color 0.15s, background 0.15s;
}

.slot-tile:hover {
  border-color: var(--accent);
  background: var(--bg-glass);
}

.slot-tile.filled {
  border-style: solid;
  border-color: var(--border);
}

.slot-img {
  width: 48px;
  height: 48px;
  image-rendering: pixelated;
}

.slot-name {
  font-size: var(--fs-xs);
  font-weight: 600;
  text-align: center;
  line-height: 1.25;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot-spd {
  font-size: var(--fs-2xs);
  color: var(--text-muted);
}

.slot-plus {
  font-size: 28px;
  opacity: 0.5;
}

.slot-placeholder {
  font-size: var(--fs-xs);
}

.slot-clear {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--radius-xs);
  background: rgba(0, 0, 0, 0.35);
  color: var(--on-accent);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.slot-clear:hover {
  background: rgba(229, 57, 53, 0.85);
}

.result-section {
  margin-top: 8px;
}

.result-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.result-toolbar h2 {
  margin: 0;
  font-size: var(--fs-lg);
}

.sort-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}

.sort-select {
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-glass);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.data-table th,
.data-table td {
  padding: 10px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}

.data-table th {
  background: var(--bg-glass);
  color: var(--text-secondary);
  font-weight: 600;
  white-space: nowrap;
}

.data-table td.highlight {
  font-weight: 700;
  color: var(--accent-text);
}

.col-poke {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 140px;
}

.poke-mini {
  width: 32px;
  height: 32px;
  image-rendering: pixelated;
  flex-shrink: 0;
}

.side-tag {
  display: inline-block;
  font-size: var(--fs-2xs);
  font-weight: 700;
  padding: 2px 6px;
  border-radius: var(--radius-xs);
  text-transform: uppercase;
}

.side-tag.ally {
  background: rgba(74, 144, 217, 0.2);
  color: var(--side-ally);
}

.side-tag.foe {
  background: rgba(229, 83, 79, 0.2);
  color: var(--side-enemy);
}

.slot-num {
  margin-left: 6px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.bar-cell {
  min-width: 100px;
  vertical-align: middle;
}

.bar-track {
  height: 8px;
  border-radius: var(--radius-xs);
  background: var(--bg-glass);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: var(--radius-xs);
  min-width: 4px;
  transition: width 0.25s ease;
}

.bar-fill.ally {
  background: linear-gradient(90deg, #4a90d9, #62bc5a);
}

.bar-fill.foe {
  background: linear-gradient(90deg, #e55353, #ff9741);
}

.empty-hint {
  text-align: center;
  color: var(--text-muted);
  padding: 32px;
  font-size: var(--fs-sm);
}

.picker-overlay {
  position: fixed;
  inset: 0;
  z-index: 400;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 48px 16px;
  overflow-y: auto;
}

.picker-modal {
  width: 100%;
  max-width: 420px;
  max-height: min(80vh, 560px);
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
}

.picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}

.picker-header h3 {
  margin: 0;
  font-size: var(--fs-md);
}

.picker-close {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 4px;
  border-radius: var(--radius-sm);
}

.picker-close:hover {
  background: var(--bg-glass);
  color: var(--text-primary);
}

.picker-search {
  margin: 12px 16px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}

.picker-list {
  flex: 1;
  overflow-y: auto;
  padding: 0 8px 12px;
  max-height: 400px;
}

.picker-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 8px;
  margin-bottom: 4px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-family: inherit;
  color: var(--text-primary);
}

.picker-row:hover {
  background: var(--bg-glass);
}

.picker-sprite {
  width: 40px;
  height: 40px;
  image-rendering: pixelated;
  flex-shrink: 0;
}

.picker-row-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.picker-name {
  font-weight: 600;
  font-size: var(--fs-sm);
}

.picker-meta {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.mega-tag {
  font-size: var(--fs-2xs);
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: linear-gradient(135deg, #ab6ac8, #7e6bc4);
  color: var(--on-accent);
}

.type-chip {
  font-size: var(--fs-2xs);
  padding: 2px 5px;
  border-radius: var(--radius-xs);
  text-transform: capitalize;
}

.picker-empty {
  padding: 24px;
  text-align: center;
  color: var(--text-muted);
  margin: 0;
}


.slots-column { min-width: 0; --side: var(--side-ally-solid); }
.slots-column + .slots-column { --side: var(--side-enemy-solid); }
.slots-heading { border-bottom: 3px solid var(--side); }
.slot-grid .slot-tile { background: linear-gradient(115deg, transparent 72%, color-mix(in srgb, var(--side) 14%, transparent) 72%), var(--arena-surface); }
.slot-tile.filled .slot-spd { font: italic 900 22px/1 var(--arena-numbers); }
.slot-tile:not(.filled) .slot-plus { color: var(--side); }
.team-source-select { min-height: 44px; }
@media (max-width: 768px) {
  .slot-grid .slot-tile:not(.filled) { min-height: 68px; padding: 8px 4px; }
  .slots-section { gap: 14px; }
  .team-import-card { padding: 14px; }
}
</style>
