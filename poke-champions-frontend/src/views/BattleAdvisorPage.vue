<script setup>
import { isMegaPokemon } from '../utils/battleRules'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { moveRosterApi } from '../api/moveRoster'
import { teamShareApi } from '../api/teamShareApi'
import { useAuth } from '../composables/useAuth'
import { useTeamStore } from '../composables/useTeamStore'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { limitlessSpeciesIdFromPokemon } from '../utils/limitlessSpeciesId'
import { recommendBattlePicks, resolveTypes } from '../utils/battleAdvisor'
import { DEFAULT_BATTLE_MODE, isOpggMetaSource, normalizeBattleMode } from '../api/vgcMeta'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'

const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const BUILDER_SOURCE = '__builder__'

const { t } = useI18n()
const { isLoggedIn, waitForInit } = useAuth()
const { teamMembers } = useTeamStore()
const { fetchSpeciesBatch } = useVgcMetaCached()

const loading = ref(true)
const format = ref('singles')
const allPokemon = ref([])
const allMoves = ref([])
const myTeam = ref(Array.from({ length: 6 }, () => null))
const opponentTeam = ref(Array.from({ length: 6 }, () => null))
const myTeams = ref([])
const selectedSource = ref(BUILDER_SOURCE)
const importLoading = ref(false)
const importError = ref('')
const metaLoading = ref(false)
const metaError = ref('')
const pickerOpen = ref(false)
const pickerIndex = ref(0)
const search = ref('')
const snapshotCache = new Map()

// 對手選的是「隊伍裡的寶可夢」，Mega 型態要靠道具進化，不放進清單
const rosterSorted = computed(() =>
  [...allPokemon.value].filter((p) => !isMegaPokemon(p)).sort(comparePokemonByFormId),
)
// 同種規則：已在其他格選過的同一全國圖鑑編號不再出現
const takenOpponentDex = computed(() => {
  const set = new Set()
  opponentTeam.value.forEach((m, idx) => {
    if (idx === pickerIndex.value || !m?.pokemon) return
    const dex = Number(m.pokemon.nationalDexNumber)
    if (Number.isFinite(dex)) set.add(dex)
  })
  return set
})
const filteredPokemon = computed(() => {
  const q = search.value.trim().toLowerCase()
  const pool = rosterSorted.value.filter((p) => !takenOpponentDex.value.has(Number(p.nationalDexNumber)))
  if (!q) return pool
  return pool.filter((p) =>
    (p.displayName || '').toLowerCase().includes(q) ||
    (p.chineseName || '').toLowerCase().includes(q) ||
    (p.japaneseName || '').toLowerCase().includes(q) ||
    (p.apiName || '').toLowerCase().includes(q),
  )
})
const selectedCount = computed(() => myTeam.value.filter((m) => !!m?.pokemon).length)
const opponentCount = computed(() => opponentTeam.value.filter((m) => !!m?.pokemon).length)
const requiredPickCount = computed(() => (format.value === 'doubles' ? 4 : 3))
const requiredLeadCount = computed(() => (format.value === 'doubles' ? 2 : 1))
const canAnalyze = computed(() => selectedCount.value >= requiredPickCount.value && opponentCount.value > 0)
const advisorResult = computed(() => recommendBattlePicks({
  format: format.value,
  myTeam: myTeam.value,
  opponentTeam: opponentTeam.value,
}))

const sourceOptions = computed(() => [
  { value: BUILDER_SOURCE, label: t('battleAdvisor.currentBuilder') },
  ...myTeams.value.map((team) => ({
    value: team.shareCode,
    label: team.title || team.shareCode,
    battleFormat: team.battleFormat,
  })),
])

const moveByName = computed(() => {
  const map = new Map()
  for (const move of allMoves.value) {
    const names = [move.name, move.displayName, move.chineseName, move.japaneseName]
    names.forEach((name) => {
      const key = normalizeName(name)
      if (key && !map.has(key)) map.set(key, move)
    })
  }
  return map
})

const megaCandidatesByDex = computed(() => {
  const map = new Map()
  for (const pokemon of allPokemon.value) {
    if (!pokemon || !(pokemon.isMega || pokemon.mega)) continue
    const dex = Number(pokemon.nationalDexNumber)
    if (!Number.isFinite(dex)) continue
    const list = map.get(dex) || []
    list.push(pokemon)
    map.set(dex, list)
  }
  return map
})

function normalizeName(name) {
  return String(name || '').trim().toLowerCase()
}

function normalizeAlphaNumLower(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function scoreStonePrefixToBase(prefix, base) {
  if (!prefix || !base) return -1
  if (prefix === base) return 10000 + base.length
  if (base.startsWith(prefix)) return 5000 + prefix.length * 100 + (base.length - prefix.length)
  if (prefix.startsWith(base)) return 2000 + base.length
  if (
    prefix.length === base.length &&
    prefix.length >= 4 &&
    prefix.slice(0, prefix.length - 1) === base.slice(0, base.length - 1)
  ) {
    return 1500 + base.length
  }
  return -1
}

function parseMegaStoneInfo(item) {
  if (!item) return null
  const candidates = [
    item.name,
    item.displayName,
    item.chineseName,
    item.japaneseName,
  ]
  for (const raw of candidates) {
    const compact = normalizeAlphaNumLower(raw)
    if (!compact) continue
    const hit = compact.match(/^([a-z0-9]+?)ite([xy])?$/)
    if (!hit) continue
    return {
      prefix: hit[1] || '',
      variant: hit[2] || '',
    }
  }
  return null
}

function resolveEffectivePokemon(member) {
  const base = member?.pokemon
  if (!base) return null
  if (base.isMega || base.mega) return base
  const stone = parseMegaStoneInfo(member?.heldItem)
  if (!stone?.prefix) return base
  const baseSlug = normalizeAlphaNumLower(base.apiName)
  if (!baseSlug || scoreStonePrefixToBase(stone.prefix, baseSlug) < 0) return base
  const dex = Number(base.nationalDexNumber)
  const candidates = Number.isFinite(dex) ? (megaCandidatesByDex.value.get(dex) || []) : []
  if (!candidates.length) return base

  let pick = null
  if (stone.variant === 'x') {
    pick = candidates.find((p) => String(p.apiName || '').toLowerCase().endsWith('-mega-x'))
  } else if (stone.variant === 'y') {
    pick = candidates.find((p) => String(p.apiName || '').toLowerCase().endsWith('-mega-y'))
  }
  if (!pick) {
    pick = candidates.find((p) => {
      const api = String(p.apiName || '').toLowerCase()
      return api.endsWith('-mega') && !api.endsWith('-mega-x') && !api.endsWith('-mega-y')
    })
  }
  if (!pick && candidates.length === 1) {
    pick = candidates[0]
  }
  return pick || base
}

function pokemonLabel(pokemon) {
  return localizedName(pokemon) || pokemon?.displayName || pokemon?.apiName || ''
}

function moveLabel(move) {
  if (!move) return ''
  if (move._typeFallback) return t(`pokemon.types.${move.type}`, move.type)
  return localizedName(move) || move.moveName || move.name || ''
}

function reasonText(reason) {
  return t(`battleAdvisor.reasons.${reason.key}`, { value: reason.value ?? '' })
}

function scoreText(score) {
  const n = Number(score)
  if (!Number.isFinite(n)) return '0.0'
  return n.toFixed(1)
}

function displayTypes(payload) {
  return resolveTypes(payload)
}

function formatMultiplier(multiplier) {
  const n = Number(multiplier)
  if (!Number.isFinite(n)) return '1'
  if (Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n))
  return n.toFixed(2)
}

function hardMatchups(row) {
  const entries = Array.isArray(row?.perOpponent) ? row.perOpponent : []
  return entries
    .filter((entry) => entry.score <= -1 || entry.threat?.multiplier >= 2)
    .map((entry) => ({
      opponent: entry.opponent?.pokemon,
      threatMove: entry.threat?.move,
      multiplier: entry.threat?.multiplier || 1,
      score: entry.score,
      source: entry.threat?.source || 'typeFallback',
    }))
    .filter((entry) => !!entry.opponent)
    .sort((a, b) => a.score - b.score || b.multiplier - a.multiplier)
    .slice(0, 2)
}

function normalizeMember(raw) {
  if (!raw?.pokemon) return null
  const base = allPokemon.value.find((p) => p.apiName === raw.pokemon.apiName) || raw.pokemon
  const effective = resolveEffectivePokemon({ pokemon: base, heldItem: raw.heldItem }) || base
  const changedByMegaStone = effective?.apiName && effective.apiName !== base?.apiName
  return {
    pokemon: effective,
    basePokemon: base,
    types: !changedByMegaStone && Array.isArray(raw.types) && raw.types.length ? raw.types : resolveTypes(effective),
    statPoints: raw.statPoints || {},
    nature: raw.nature || 'serious',
    moves: Array.isArray(raw.moves) ? raw.moves.slice(0, 4) : [null, null, null, null],
    ability: raw.ability || null,
    heldItem: raw.heldItem || null,
  }
}

async function ensureMemberTypes(member) {
  if (!member?.pokemon?.apiName || resolveTypes(member).length) return member
  try {
    const { data } = await pokemonRosterApi.getPokemonTypes(member.pokemon.apiName)
    member.types = Array.isArray(data) ? data.map((x) => x.type || x.name).filter(Boolean) : []
  } catch {
    member.types = resolveTypes(member.pokemon)
  }
  return member
}

async function applyMembers(members) {
  const normalized = Array.from({ length: 6 }, (_, idx) => normalizeMember(members?.[idx]))
  await Promise.all(normalized.filter(Boolean).map(ensureMemberTypes))
  myTeam.value = normalized
}

async function importSelectedTeam() {
  importLoading.value = true
  importError.value = ''
  try {
    if (selectedSource.value === BUILDER_SOURCE) {
      await applyMembers(teamMembers)
      return
    }
    const selected = myTeams.value.find((team) => team.shareCode === selectedSource.value)
    if (selected?.battleFormat === 'doubles' || selected?.battleFormat === 'singles') {
      format.value = selected.battleFormat
    }
    let snapshot = snapshotCache.get(selectedSource.value)
    if (!snapshot) {
      const { data } = await teamShareApi.getByShareCode(selectedSource.value)
      snapshot = data?.teamSnapshot || []
      snapshotCache.set(selectedSource.value, snapshot)
      if (data?.battleFormat === 'doubles' || data?.battleFormat === 'singles') {
        format.value = data.battleFormat
      }
    }
    await applyMembers(snapshot)
  } catch (e) {
    importError.value = t('battleAdvisor.importError')
    console.error('Battle advisor import failed', e)
  } finally {
    importLoading.value = false
  }
}

async function fetchMyTeams() {
  if (!isLoggedIn.value) return
  try {
    const { data } = await teamShareApi.getMyTeams()
    myTeams.value = Array.isArray(data) ? data : []
  } catch (e) {
    importError.value = t('battleAdvisor.loadTeamsError')
    console.error('Battle advisor teams failed', e)
  }
}

function openPicker(index) {
  pickerIndex.value = index
  pickerOpen.value = true
  search.value = ''
}

function closePicker() {
  pickerOpen.value = false
  search.value = ''
}

async function selectOpponentPokemon(pokemon) {
  if (takenOpponentDex.value.has(Number(pokemon?.nationalDexNumber))) return
  const member = { pokemon, types: resolveTypes(pokemon), moves: [] }
  await ensureMemberTypes(member)
  opponentTeam.value[pickerIndex.value] = member
  closePicker()
  await loadOpponentMeta()
}

function clearOpponent(index) {
  opponentTeam.value[index] = null
  loadOpponentMeta()
}

function enrichMetaMove(row) {
  const catalog = moveByName.value.get(normalizeName(row?.moveName)) || moveByName.value.get(normalizeName(row?.name))
  return {
    ...(catalog || {}),
    ...row,
    name: catalog?.name || row?.moveName || row?.name,
    displayName: catalog?.displayName || row?.moveName || row?.name,
    type: catalog?.type || row?.type || '',
  }
}

async function loadOpponentMeta() {
  const selected = opponentTeam.value.filter((m) => !!m?.pokemon)
  if (!selected.length) return
  metaLoading.value = true
  metaError.value = ''
  try {
    const speciesIds = selected
      .map((m) => limitlessSpeciesIdFromPokemon(m.pokemon))
      .filter(Boolean)
    if (!speciesIds.length) return
    const batch = await fetchSpeciesBatch({
      format: VGC_FORMAT,
      battleMode: isOpggMetaSource()
        ? normalizeBattleMode(format.value, DEFAULT_BATTLE_MODE)
        : DEFAULT_BATTLE_MODE,
      speciesIds,
      topMoves: 4,
      topItems: 0,
      topAbilities: 0,
    })
    const rows = new Map((Array.isArray(batch?.species) ? batch.species : [])
      .map((row) => [normalizeName(row.speciesId), row]))
    opponentTeam.value = opponentTeam.value.map((member) => {
      if (!member?.pokemon) return member
      const speciesId = limitlessSpeciesIdFromPokemon(member.pokemon)
      const row = rows.get(normalizeName(speciesId))
      const moves = Array.isArray(row?.moves) ? row.moves.slice(0, 4).map(enrichMetaMove) : []
      return { ...member, speciesId, moves, metaSource: moves.length ? 'meta' : 'typeFallback' }
    })
  } catch (e) {
    metaError.value = t('battleAdvisor.metaError')
    opponentTeam.value = opponentTeam.value.map((member) =>
      member?.pokemon ? { ...member, moves: [], metaSource: 'typeFallback' } : member,
    )
    console.error('Battle advisor meta failed', e)
  } finally {
    metaLoading.value = false
  }
}

watch(isLoggedIn, (value) => {
  if (value) fetchMyTeams()
})

onMounted(async () => {
  try {
    const [pokRes, moveRes] = await Promise.all([
      pokemonRosterApi.getPokemonList(),
      moveRosterApi.getMoves(),
      waitForInit(),
    ])
    allPokemon.value = Array.isArray(pokRes.data) ? pokRes.data : []
    allMoves.value = Array.isArray(moveRes.data) ? moveRes.data : []
    await applyMembers(teamMembers)
    await fetchMyTeams()
  } catch (e) {
    importError.value = t('battleAdvisor.loadError')
    console.error('Battle advisor load failed', e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="container battle-advisor-page">
    <section class="hero-card">
      <div>
        <p class="eyebrow">{{ t('battleAdvisor.eyebrow') }}</p>
        <h1>{{ t('battleAdvisor.title') }}</h1>
        <p>{{ t('battleAdvisor.subtitle') }}</p>
        <p class="disclaimer">
          <span class="material-symbols-rounded">info</span>
          {{ t('battleAdvisor.disclaimer') }}
        </p>
      </div>
      <div class="format-switch">
        <button :class="{ active: format === 'singles' }" @click="format = 'singles'">
          {{ t('battleAdvisor.singles') }}
        </button>
        <button :class="{ active: format === 'doubles' }" @click="format = 'doubles'">
          {{ t('battleAdvisor.doubles') }}
        </button>
      </div>
    </section>

    <div v-if="loading" class="state-card">
      <span class="material-symbols-rounded spin">progress_activity</span>
      {{ t('common.loading') }}
    </div>

    <template v-else>
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>{{ t('battleAdvisor.myTeam') }}</h2>
            <p>{{ t('battleAdvisor.myTeamHint') }}</p>
          </div>
          <div class="import-controls">
            <select v-model="selectedSource">
              <option v-for="opt in sourceOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <button :disabled="importLoading" @click="importSelectedTeam">
              <span v-if="importLoading" class="material-symbols-rounded spin">progress_activity</span>
              {{ t('battleAdvisor.importTeam') }}
            </button>
          </div>
        </div>
        <p v-if="!isLoggedIn" class="hint">{{ t('battleAdvisor.loginHint') }}</p>
        <p v-if="importError" class="error-text">{{ importError }}</p>
        <div class="team-grid">
          <article v-for="(member, idx) in myTeam" :key="`my-${idx}`" class="pokemon-card" :class="{ empty: !member?.pokemon }">
            <template v-if="member?.pokemon">
              <img :src="getPokemonImageUrl(member.pokemon)" :alt="pokemonLabel(member.pokemon)" />
              <div>
                <strong>{{ pokemonLabel(member.pokemon) }}</strong>
                <div class="type-row">
                  <span v-for="tp in displayTypes(member)" :key="tp" class="type-badge" :class="typeBadgeClasses(tp)">
                    {{ t(`pokemon.types.${tp}`, tp) }}
                  </span>
                </div>
                <small>{{ t('battleAdvisor.moveCount', { n: (member.moves || []).filter(Boolean).length }) }}</small>
              </div>
            </template>
            <span v-else>{{ t('battleAdvisor.emptySlot', { n: idx + 1 }) }}</span>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>{{ t('battleAdvisor.opponentTeam') }}</h2>
            <p>{{ t('battleAdvisor.opponentHint') }}</p>
          </div>
          <span class="count-pill">{{ opponentCount }}/6</span>
        </div>
        <p v-if="metaLoading" class="hint">
          <span class="material-symbols-rounded spin">progress_activity</span>
          {{ t('battleAdvisor.loadingMeta') }}
        </p>
        <p v-if="metaError" class="error-text">{{ metaError }}</p>
        <div class="team-grid">
          <article v-for="(member, idx) in opponentTeam" :key="`opp-${idx}`" class="pokemon-card picker-card" :class="{ empty: !member?.pokemon }" @click="openPicker(idx)">
            <template v-if="member?.pokemon">
              <button class="clear-btn" @click.stop="clearOpponent(idx)">
                <span class="material-symbols-rounded">close</span>
              </button>
              <img :src="getPokemonImageUrl(member.pokemon)" :alt="pokemonLabel(member.pokemon)" />
              <div>
                <strong>{{ pokemonLabel(member.pokemon) }}</strong>
                <div class="type-row">
                  <span v-for="tp in displayTypes(member)" :key="tp" class="type-badge" :class="typeBadgeClasses(tp)">
                    {{ t(`pokemon.types.${tp}`, tp) }}
                  </span>
                </div>
                <small>
                  {{ member.moves?.length ? t('battleAdvisor.metaMoveSource', { n: member.moves.length }) : t('battleAdvisor.typeFallback') }}
                </small>
              </div>
            </template>
            <span v-else>
              <span class="material-symbols-rounded">add</span>
              {{ t('battleAdvisor.pickOpponent', { n: idx + 1 }) }}
            </span>
          </article>
        </div>
      </section>

      <section class="panel result-panel">
        <div class="panel-header">
          <div>
            <h2>{{ t('battleAdvisor.resultTitle') }}</h2>
            <p>{{ t('battleAdvisor.resultHint', { picks: requiredPickCount, leads: requiredLeadCount }) }}</p>
          </div>
          <span class="count-pill">{{ selectedCount }}/6</span>
        </div>

        <div v-if="!canAnalyze" class="state-card muted">
          {{ t('battleAdvisor.notReady', { picks: requiredPickCount }) }}
        </div>

        <template v-else-if="advisorResult.ready">
          <div class="lead-box">
            <h3>{{ t('battleAdvisor.leads') }}</h3>
            <div class="result-list compact">
              <article v-for="row in advisorResult.leads" :key="`lead-${row.index}`" class="result-card">
                <img :src="getPokemonImageUrl(row.member.pokemon)" :alt="pokemonLabel(row.member.pokemon)" />
                <div>
                  <strong>{{ pokemonLabel(row.member.pokemon) }}</strong>
                  <small>{{ t('battleAdvisor.score', { score: scoreText(row.total) }) }}</small>
                </div>
              </article>
            </div>
          </div>

          <h3>{{ t('battleAdvisor.recommendedPicks') }}</h3>
          <div class="result-list">
            <article v-for="row in advisorResult.recommendations" :key="`rec-${row.index}`" class="result-card">
              <img :src="getPokemonImageUrl(row.member.pokemon)" :alt="pokemonLabel(row.member.pokemon)" />
              <div>
                <div class="result-title">
                  <strong>{{ pokemonLabel(row.member.pokemon) }}</strong>
                  <span>{{ t('battleAdvisor.score', { score: scoreText(row.total) }) }}</span>
                </div>
                <ul>
                  <li v-for="reason in row.reasons" :key="reason.key">{{ reasonText(reason) }}</li>
                </ul>
                <div v-if="hardMatchups(row).length" class="hard-matchups">
                  <span class="hard-title">{{ t('battleAdvisor.hardMatchups') }}</span>
                  <span v-for="matchup in hardMatchups(row)" :key="matchup.opponent.apiName" class="hard-chip">
                    {{ pokemonLabel(matchup.opponent) }}
                    <small v-if="matchup.threatMove">
                      {{ t('battleAdvisor.threatBy', {
                        move: moveLabel(matchup.threatMove),
                        mult: formatMultiplier(matchup.multiplier),
                      }) }}
                    </small>
                  </span>
                </div>
              </div>
            </article>
          </div>

          <details class="source-details">
            <summary>{{ t('battleAdvisor.sourceTitle') }}</summary>
            <div class="source-grid">
              <article v-for="row in advisorResult.opponentSources" :key="row.opponent.pokemon.apiName" class="source-card">
                <strong>{{ pokemonLabel(row.opponent.pokemon) }}</strong>
                <span>{{ row.source === 'meta' ? t('battleAdvisor.metaSource') : t('battleAdvisor.fallbackSource') }}</span>
                <small>{{ row.moves.map(moveLabel).filter(Boolean).join('、') || t('battleAdvisor.noMoveData') }}</small>
              </article>
            </div>
          </details>
        </template>
      </section>
    </template>

    <Teleport to="body">
      <Transition name="modal">
        <div v-if="pickerOpen" class="modal-overlay" @click.self="closePicker">
          <div class="picker-modal">
            <div class="picker-header">
              <h3>{{ t('battleAdvisor.pickOpponentTitle') }}</h3>
              <button @click="closePicker">
                <span class="material-symbols-rounded">close</span>
              </button>
            </div>
            <input v-model="search" class="search-input" :placeholder="t('battleAdvisor.searchPokemon')" />
            <div class="picker-list">
              <button v-for="pokemon in filteredPokemon" :key="pokemon.apiName" class="picker-row" @click="selectOpponentPokemon(pokemon)">
                <img :src="getPokemonImageUrl(pokemon)" :alt="pokemonLabel(pokemon)" />
                <span>{{ pokemonLabel(pokemon) }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <ToolInfoPanel section-key="battleAdvisor" />
  </div>
</template>

<style scoped>
.battle-advisor-page {
  padding-top: 8px;
  padding-bottom: 40px;
}

.hero-card,
.panel,
.state-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 24px;
  box-shadow: var(--shadow-card);
}

.hero-card {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  padding: 28px;
  margin-bottom: 20px;
}

.eyebrow {
  color: var(--accent);
  font-weight: 700;
  font-size: 0.8rem;
  margin: 0 0 8px;
}

.hero-card h1 {
  color: var(--text-primary);
  margin: 0 0 8px;
}

.hero-card p,
.panel-header p,
.hint,
.pokemon-card small,
.result-card small,
.source-card small {
  color: var(--text-muted);
}

.disclaimer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 10px 0 0;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bg-glass);
  font-size: 0.84rem;
}

.disclaimer .material-symbols-rounded {
  font-size: 18px;
  color: var(--accent);
}

.format-switch {
  display: flex;
  align-items: center;
  gap: 8px;
}

.format-switch button,
.import-controls button,
.picker-header button {
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bg-glass);
  color: var(--text-secondary);
  padding: 10px 16px;
  cursor: pointer;
}

.format-switch button.active,
.import-controls button {
  background: var(--accent);
  color: white;
  border-color: var(--accent);
}

.panel {
  padding: 22px;
  margin-bottom: 18px;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 16px;
}

.panel-header h2 {
  margin: 0 0 4px;
  color: var(--text-primary);
}

.panel-header p {
  margin: 0;
}

.import-controls {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.import-controls select {
  min-width: 180px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-primary);
  color: var(--text-primary);
  padding: 10px 12px;
}

.team-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}

.pokemon-card,
.result-card,
.source-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  min-height: 86px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: 18px;
  color: var(--text-primary);
}

.pokemon-card.empty {
  justify-content: center;
  color: var(--text-muted);
  border-style: dashed;
}

.picker-card {
  cursor: pointer;
}

.pokemon-card img,
.result-card img,
.picker-row img {
  width: 56px;
  height: 56px;
  object-fit: contain;
}

.type-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 4px 0;
}

.type-badge {
  padding: 2px 8px;
  border-radius: 999px;
  color: white;
  font-size: 0.7rem;
  font-weight: 700;
}

.clear-btn {
  position: absolute;
  right: 8px;
  top: 8px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.count-pill {
  color: var(--accent);
  background: var(--accent-soft);
  border-radius: 999px;
  padding: 6px 12px;
  font-weight: 700;
}

.state-card {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px;
  color: var(--text-secondary);
}

.state-card.muted {
  background: var(--bg-glass);
}

.error-text {
  color: #ff6b6b;
}

.hint {
  display: flex;
  align-items: center;
  gap: 6px;
}

.lead-box {
  background: var(--accent-soft);
  border-radius: 18px;
  padding: 14px;
  margin-bottom: 18px;
}

.result-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.result-list.compact {
  grid-template-columns: repeat(auto-fit, minmax(180px, 240px));
}

.result-title {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

.result-card ul {
  margin: 8px 0 0;
  padding-left: 18px;
  color: var(--text-secondary);
  font-size: 0.85rem;
}

.hard-matchups {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
}

.hard-title {
  color: var(--text-muted);
  font-size: 0.78rem;
}

.hard-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(239, 68, 68, 0.12);
  color: #ff8a8a;
  border: 1px solid rgba(239, 68, 68, 0.28);
  font-size: 0.78rem;
  font-weight: 700;
}

.hard-chip small {
  color: inherit;
  opacity: 0.85;
  font-weight: 600;
}

.source-details {
  margin-top: 18px;
  color: var(--text-secondary);
}

.source-details summary {
  cursor: pointer;
  color: var(--text-primary);
  font-weight: 700;
}

.source-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.source-card {
  align-items: flex-start;
  flex-direction: column;
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 18px;
}

.picker-modal {
  width: min(560px, 100%);
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 22px;
  padding: 18px;
}

.picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.picker-header h3 {
  color: var(--text-primary);
  margin: 0;
}

.search-input {
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--bg-primary);
  color: var(--text-primary);
  padding: 12px 14px;
  margin: 14px 0;
}

.picker-list {
  overflow: auto;
  display: grid;
  gap: 8px;
}

.picker-row {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--bg-glass);
  color: var(--text-primary);
  padding: 8px 10px;
  cursor: pointer;
  text-align: left;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 720px) {
  .hero-card,
  .panel-header {
    flex-direction: column;
  }

  .format-switch,
  .import-controls {
    width: 100%;
  }

  .format-switch button,
  .import-controls select,
  .import-controls button {
    flex: 1;
  }
}
</style>
