<script setup>
import BattleEditor from '../components/BattleEditor.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import { newBattle } from '../utils/battleLog'
import { useLocalTeams } from '../composables/useLocalTeams'
import { useBattlePreference } from '../composables/useBattlePreference'
import PageHeader from '../components/ui/PageHeader.vue'
import { buildMegaCandidatesByDex, isMegaPokemon, resolveEffectivePokemon, resolveTypesFromPayload as resolveTypes } from '../utils/battleRules'
import PokemonPicker from '../components/ui/PokemonPicker.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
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
import { analyzeMatchups, isLosing, isWinning, slugOf } from '../utils/battleMatchup'
import { buildMoveLookupMap, metaStringLookupKeys } from '../utils/moveCatalog'
import { getItemLookupMap, itemFromMetaLabel } from '../utils/itemCatalog'
import { getAbilityLookupMap } from '../utils/abilityCatalog'
import { MAX_OPPONENTS, fromAdvisorQuery, parseOpponentNames, toAdvisorQuery } from '../utils/opponentInput'
import { copyText } from '../utils/clipboard'
import { useLocalePath } from '../composables/useLocalePath'
import BattleMatchupTable from '../components/BattleMatchupTable.vue'
import OpponentQuickAdd from '../components/OpponentQuickAdd.vue'
import { recognizeScreenshot } from '../utils/screenshotImport'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import { DEFAULT_BATTLE_MODE, isOpggMetaSource, normalizeBattleMode } from '../api/vgcMeta'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'

const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const BUILDER_SOURCE = '__builder__'

const { t } = useI18n()
const { user, isLoggedIn, waitForInit } = useAuth()
const { teamMembers } = useTeamStore()
const { fetchSnapshot, fetchSpeciesBatch } = useVgcMetaCached()
const route = useRoute()
const router = useRouter()
const { localePath } = useLocalePath()

const loading = ref(true)
const { teamFormat } = useBattlePreference()
const format = ref(teamFormat.value)
const allPokemon = ref([])
const allMoves = ref([])
const myTeam = ref(Array.from({ length: 6 }, () => null))
const opponentTeam = ref(Array.from({ length: 6 }, () => null))
const myTeams = ref([])
const selectedSource = ref(BUILDER_SOURCE)
const importedTitle = ref('')
const { activeLocalTeamId, getTeam } = useLocalTeams()
const editor = ref(null)
const pending = ref(null)
function startBattle() {
  if (!plan.value || metaLoading.value || importLoading.value) return
  editor.value = pending.value || newBattle({
    format: format.value, myTeam: myTeam.value, opponentTeam: opponentTeam.value,
    plan: plan.value, title: importedTitle.value,
  })
}
function savedBattle(record) {
  editor.value = null
  pending.value = record.result === 'pending' ? record : null
  if (!pending.value) router.push(localePath('/battle-log'))
}
function builderTitle() {
  return getTeam(activeLocalTeamId.value)?.title || ''
}
const importLoading = ref(false)
const importError = ref('')
const metaLoading = ref(false)
const metaError = ref('')
const metaSource = ref(null)
const pickerOpen = ref(false)
const pickerIndex = ref(0)
const snapshotCache = new Map()
const itemLookup = ref(new Map())
const abilityLookup = ref(new Map())
/** 超級進化後的特性（apiName → 特性），排位資料只有進化前的特性 */
const megaAbilityCache = new Map()
/** 對手最常見的道具要達到這個採用率，才假設他帶著 */
const ASSUMED_ITEM_RATE = 0.3

// 對手選的是「隊伍裡的寶可夢」，Mega 型態要靠道具進化，不放進清單
const rosterSorted = computed(() =>
  [...allPokemon.value].filter((p) => !isMegaPokemon(p)).sort(comparePokemonByFormId),
)
// 同種規則：已在其他格選過的同一全國圖鑑編號不再出現
function opponentDexSet(exceptIndex = -1) {
  const set = new Set()
  opponentTeam.value.forEach((m, idx) => {
    if (idx === exceptIndex || !m?.pokemon) return
    const dex = Number(m.pokemon.nationalDexNumber)
    if (Number.isFinite(dex)) set.add(dex)
  })
  return set
}
const allOpponentDex = computed(() => opponentDexSet())
const takenOpponentDex = computed(() => opponentDexSet(pickerIndex.value))
function opponentDisabledReason(p) {
  return takenOpponentDex.value.has(Number(p?.nationalDexNumber)) ? t('battleAdvisor.alreadyPicked') : ''
}
const selectedCount = computed(() => myTeam.value.filter((m) => !!m?.pokemon).length)
const opponentCount = computed(() => opponentTeam.value.filter((m) => !!m?.pokemon).length)
const requiredPickCount = computed(() => (format.value === 'doubles' ? 4 : 3))
const requiredLeadCount = computed(() => (format.value === 'doubles' ? 2 : 1))
const canAnalyze = computed(() => selectedCount.value >= requiredPickCount.value && opponentCount.value > 0)
const advisorResult = computed(() => analyzeMatchups({
  format: format.value,
  myTeam: myTeam.value,
  opponentTeam: opponentTeam.value,
}))

/* ── 選出方案 ── */
const planKey = ref('balanced')
const plan = computed(() => {
  const plans = advisorResult.value.plans
  return plans.find((p) => p.key === planKey.value) || plans[0] || null
})
const planOptions = computed(() => advisorResult.value.plans.map((p) => ({ value: p.key, label: t(`battleAdvisor.plans.${p.key}`) })))

const sourceOptions = computed(() => [
  { value: BUILDER_SOURCE, label: t('battleAdvisor.currentBuilder') },
  ...myTeams.value.map((team) => ({
    value: team.shareCode,
    label: team.title || team.shareCode,
    battleFormat: team.battleFormat,
  })),
])

const moveLookup = computed(() => buildMoveLookupMap(allMoves.value))
const megaByDex = computed(() => buildMegaCandidatesByDex(allPokemon.value))

function lookup(map, name) {
  for (const key of metaStringLookupKeys(name)) {
    const hit = map.get(key)
    if (hit) return hit
  }
  return null
}

function normalizeName(name) {
  return String(name || '').trim().toLowerCase()
}

function pokemonLabel(pokemon) {
  return localizedName(pokemon) || pokemon?.displayName || pokemon?.apiName || ''
}

function moveLabel(move) {
  if (!move) return ''
  if (move._typeFallback) return t('battleAdvisor.typedMove', { type: t(`pokemon.types.${move.type}`) })
  return localizedName(move) || move.moveName || move.name || ''
}

/** 某隻寶可夢的優勢（或劣勢）對手名單，差距最大的排前面 */
function opponentNames(row, test, limit) {
  const list = row.duels
    .map((duel, i) => ({ duel, name: pokemonLabel(advisorResult.value.opponents[i].member.pokemon) }))
    .filter((x) => test(x.duel))
    .sort((a, b) => Math.abs(b.duel.margin) - Math.abs(a.duel.margin))
  const names = list.slice(0, limit).map((x) => x.name).join(' · ')
  return list.length > limit ? t('battleAdvisor.andMore', { names, n: list.length - limit }) : names
}
function uncountedText(row) {
  if (!row.fighter.moves.length) return t('battleAdvisor.noAttackMoves')
  if (!row.uncountedMoves.length) return ''
  return t('battleAdvisor.statusNotCounted', { names: row.uncountedMoves.map(moveLabel).join(' · ') })
}

function benchText({ row, reason }) {
  if (reason === 'noAttack') return t('battleAdvisor.noAttackMoves')
  return t(`battleAdvisor.benchReasons.${reason}`, { names: opponentNames(row, isLosing, 2) })
}

function displayTypes(payload) {
  return resolveTypes(payload)
}

/** 存檔或分享的招式可能缺威力、分類，用招式圖鑑補齊 */
function withCatalogMove(move) {
  if (!move) return null
  const name = typeof move === 'string' ? move : move.name || move.displayName
  const catalog = lookup(moveLookup.value, name)
  if (catalog) return catalog
  return typeof move === 'string' ? null : move
}

function normalizeMember(raw) {
  if (!raw?.pokemon) return null
  const base = allPokemon.value.find((p) => p.apiName === raw.pokemon.apiName) || raw.pokemon
  const effective = resolveEffectivePokemon({ pokemon: base, heldItem: raw.heldItem }, megaByDex.value) || base
  const changedByMegaStone = effective?.apiName && effective.apiName !== base?.apiName
  return {
    pokemon: effective,
    basePokemon: base,
    types: !changedByMegaStone && Array.isArray(raw.types) && raw.types.length ? raw.types : resolveTypes(effective),
    statPoints: raw.statPoints || {},
    nature: raw.nature || 'serious',
    moves: (Array.isArray(raw.moves) ? raw.moves.slice(0, 4) : []).map(withCatalogMove),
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

async function applyMembers(members, owner) {
  const normalized = Array.from({ length: 6 }, (_, idx) => normalizeMember(members?.[idx]))
  await Promise.all(normalized.filter(Boolean).map(async (member) => {
    await ensureMemberTypes(member)
    // 分享或舊存檔的隊伍可能只記錄進化前的特性
    if (member.pokemon !== member.basePokemon) member.ability = (await megaAbility(member.pokemon.apiName)) || member.ability
  }))
  if (owner && user.value?.uid !== owner) return
  myTeam.value = normalized
}

async function importSelectedTeam() {
  importLoading.value = true
  importError.value = ''
  try {
    if (selectedSource.value === BUILDER_SOURCE) {
      format.value = teamFormat.value
      await applyMembers(teamMembers)
      importedTitle.value = builderTitle()
      return
    }
    const owner = user.value?.uid
    if (!owner) return
    const selected = myTeams.value.find((team) => team.shareCode === selectedSource.value)
    if (selected?.battleFormat === 'doubles' || selected?.battleFormat === 'singles') {
      format.value = selected.battleFormat
    }
    let snapshot = snapshotCache.get(selectedSource.value)
    if (!snapshot) {
      const { data } = await teamShareApi.getByShareCode(selectedSource.value)
      if (user.value?.uid !== owner) return
      snapshot = data?.teamSnapshot || []
      snapshotCache.set(selectedSource.value, snapshot)
      if (data?.battleFormat === 'doubles' || data?.battleFormat === 'singles') {
        format.value = data.battleFormat
      }
    }
    await applyMembers(snapshot, owner)
    if (user.value?.uid !== owner) return
    importedTitle.value = selected?.title || selectedSource.value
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
    const uid = user.value.uid
    const { data } = await teamShareApi.getMyTeams()
    if (uid !== user.value?.uid) return
    myTeams.value = Array.isArray(data) ? data : []
  } catch (e) {
    importError.value = t('battleAdvisor.loadTeamsError')
    console.error('Battle advisor teams failed', e)
  }
}

function openPicker(index) {
  pickerIndex.value = index
  pickerOpen.value = true
}

function closePicker() {
  pickerOpen.value = false
}

/** 放入指定的格子；先同步佔位，連續加入時才不會搶到同一格 */
function placeOpponent(pokemon, index) {
  opponentTeam.value[index] = { pokemon, types: resolveTypes(pokemon), moves: [] }
}

function selectOpponentPokemon(pokemon) {
  if (takenOpponentDex.value.has(Number(pokemon?.nationalDexNumber))) return
  unsureSlots.value.delete(pickerIndex.value)
  placeOpponent(pokemon, pickerIndex.value)
  closePicker()
  scheduleOpponentMeta()
}

/** 依序填入空格，回傳實際加入的數量 */
function addOpponents(list) {
  let added = 0
  for (const pokemon of list) {
    const index = opponentTeam.value.findIndex((m) => !m?.pokemon)
    if (index < 0) break
    if (allOpponentDex.value.has(Number(pokemon.nationalDexNumber))) continue
    placeOpponent(pokemon, index)
    added += 1
  }
  if (added) scheduleOpponentMeta()
  return added
}

const inputNotice = ref('')
function quickAdd(pokemon) {
  inputNotice.value = ''
  addOpponents([pokemon])
}
function pasteOpponents(text) {
  const { found, unknown } = parseOpponentNames(text, rosterSorted.value)
  const fresh = found.filter((p) => !allOpponentDex.value.has(Number(p.nationalDexNumber)))
  const added = addOpponents(fresh)
  inputNotice.value = [
    t('battleAdvisor.pasteAdded', { n: added }),
    fresh.length > added ? t('battleAdvisor.pasteFull', { n: fresh.length - added }) : '',
    unknown.length ? t('battleAdvisor.pasteUnknown', { names: unknown.slice(0, MAX_OPPONENTS).join(' · ') }) : '',
  ].filter(Boolean).join(' ')
}

/* ── 從選出畫面截圖讀取對手 ── */
const screenshotInput = ref(null)
const screenshotBusy = ref(false)
const unsureSlots = ref(new Set())
async function importScreenshot(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || screenshotBusy.value) return
  screenshotBusy.value = true
  inputNotice.value = t('battleAdvisor.screenshotReading')
  try {
    const result = await recognizeScreenshot(file, allPokemon.value, rosterSorted.value, resolveTypes)
    if (!result) {
      inputNotice.value = t('battleAdvisor.screenshotNotFound')
      return
    }
    // 截圖就是整隊，直接照順序覆蓋 6 格；認不出來或同種重複的格子留空
    const next = Array.from({ length: MAX_OPPONENTS }, () => null)
    const seen = new Set()
    const unsure = new Set()
    let found = 0
    result.slots.forEach(({ pokemon, confident }, i) => {
      if (!pokemon || seen.has(Number(pokemon.nationalDexNumber))) return
      seen.add(Number(pokemon.nationalDexNumber))
      next[i] = { pokemon, types: resolveTypes(pokemon), moves: [] }
      found++
      if (!confident) unsure.add(i)
    })
    opponentTeam.value = next
    unsureSlots.value = unsure
    inputNotice.value = [
      t('battleAdvisor.screenshotDone', { n: found }),
      found < MAX_OPPONENTS ? t('battleAdvisor.screenshotMissing', { n: MAX_OPPONENTS - found }) : '',
      unsure.size ? t('battleAdvisor.screenshotUnsure', { slots: [...unsure].map((i) => i + 1).join('、') }) : '',
    ].filter(Boolean).join(' ')
    loadOpponentMeta()
  } catch (err) {
    console.error(err)
    inputNotice.value = t('battleAdvisor.screenshotFailed')
  } finally {
    screenshotBusy.value = false
  }
}

function clearAllOpponents() {
  unsureSlots.value = new Set()
  opponentTeam.value = Array.from({ length: MAX_OPPONENTS }, () => null)
  inputNotice.value = ''
  loadOpponentMeta()
}

/* ── 熱門排名：輸入框的預設清單與搜尋排序 ── */
const popularity = ref(new Map())
async function loadPopularity() {
  if (!isOpggMetaSource()) return
  const mode = normalizeBattleMode(format.value, DEFAULT_BATTLE_MODE)
  try {
    const snapshot = await fetchSnapshot({ battleMode: mode, compact: true })
    if (mode !== normalizeBattleMode(format.value, DEFAULT_BATTLE_MODE)) return
    popularity.value = new Map((snapshot?.speciesRankings || []).map((x) => [normalizeName(x.speciesId), Number(x.rank)]))
  } catch {
    // 排名只影響清單順序，讀不到就照圖鑑順序
  }
}
const popularityOf = (p) => popularity.value.get(normalizeName(limitlessSpeciesIdFromPokemon(p))) ?? Infinity

/* ── 網址：重新整理不會消失，也能直接分享 ── */
const restored = ref(false)
const advisorQuery = computed(() => toAdvisorQuery({
  format: format.value,
  opponents: opponentTeam.value.map((m) => m?.basePokemon || m?.pokemon),
}))
watch(() => JSON.stringify(advisorQuery.value), () => {
  pending.value = null
  if (!restored.value) return
  const { f: _f, opp: _opp, ...rest } = route.query
  router.replace({ query: { ...rest, ...advisorQuery.value }, hash: route.hash })
})
watch(myTeam, () => { pending.value = null })
function restoreFromUrl() {
  const saved = fromAdvisorQuery(route.query, allPokemon.value)
  if (route.query.f || route.query.opp) format.value = saved.format
  addOpponents(saved.opponents)
  restored.value = true
}

const copied = ref(false)
let copiedTimer = null
async function copyShareLink() {
  const params = new URLSearchParams(advisorQuery.value)
  copied.value = await copyText(`${window.location.origin}${route.path}?${params}`)
  inputNotice.value = copied.value ? '' : t('battleAdvisor.copyFailed')
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 2000)
}

function clearOpponent(index) {
  unsureSlots.value.delete(index)
  opponentTeam.value[index] = null
  loadOpponentMeta()
}

function enrichMetaMove(row) {
  const catalog = lookup(moveLookup.value, row?.moveName || row?.name)
  return {
    ...(catalog || {}),
    ...row,
    name: catalog?.name || row?.moveName || row?.name,
    displayName: catalog?.displayName || row?.moveName || row?.name,
    type: catalog?.type || row?.type || '',
  }
}

function rateOf(row) {
  const n = Number(row?.rate ?? row?.presenceRate) || 0
  return n > 1 ? n / 100 : n
}

async function megaAbility(apiName) {
  if (megaAbilityCache.has(apiName)) return megaAbilityCache.get(apiName)
  try {
    const { data } = await pokemonRosterApi.getPokemonAbilities(apiName)
    const ability = Array.isArray(data) ? data.find((a) => a?.name) || null : null
    megaAbilityCache.set(apiName, ability)
    return ability
  } catch {
    return null
  }
}

/** 套用常見的招式、道具與特性；常見道具是超級石時，直接以超級進化後的型態計算 */
async function applyMeta(member, row) {
  const base = member.basePokemon || member.pokemon
  const items = (Array.isArray(row?.items) ? row.items : [])
    .map((x) => ({ item: itemFromMetaLabel(x.itemLabel, itemLookup.value) || { name: x.itemLabel, displayName: x.itemLabel }, rate: rateOf(x) }))
  const heldItem = items[0]?.rate >= ASSUMED_ITEM_RATE ? items[0].item : null
  const pokemon = resolveEffectivePokemon({ pokemon: base, heldItem }, megaByDex.value) || base
  const topAbility = row?.abilities?.[0]?.abilityName
  const ability = pokemon !== base
    ? await megaAbility(pokemon.apiName)
    : topAbility ? lookup(abilityLookup.value, topAbility) || { name: topAbility, displayName: topAbility } : null
  const next = {
    ...member,
    pokemon,
    basePokemon: base,
    types: pokemon === member.pokemon ? member.types : resolveTypes(pokemon),
    moves: (Array.isArray(row?.moves) ? row.moves : []).map(enrichMetaMove),
    heldItem,
    itemRates: items.map((x) => ({ slug: slugOf(x.item), rate: x.rate })),
    ability,
  }
  return ensureMemberTypes(next)
}

let metaTimer = null
/** 連續加入對手時合併成一次請求 */
function scheduleOpponentMeta() {
  clearTimeout(metaTimer)
  metaTimer = setTimeout(loadOpponentMeta, 250)
}
onUnmounted(() => {
  clearTimeout(metaTimer)
  clearTimeout(copiedTimer)
})

let metaRequest = 0
async function loadOpponentMeta() {
  // 連續選擇或切換賽制時，只採用最後一次的結果
  const request = ++metaRequest
  const members = [...opponentTeam.value]
  const speciesIds = members
    .filter((m) => m?.pokemon)
    .map((m) => limitlessSpeciesIdFromPokemon(m.basePokemon || m.pokemon))
    .filter(Boolean)
  metaError.value = ''
  if (!speciesIds.length) {
    metaLoading.value = false
    return
  }
  metaLoading.value = true
  let rows = new Map()
  try {
    const batch = await fetchSpeciesBatch({
      format: VGC_FORMAT,
      battleMode: isOpggMetaSource()
        ? normalizeBattleMode(format.value, DEFAULT_BATTLE_MODE)
        : DEFAULT_BATTLE_MODE,
      speciesIds,
      topMoves: 8,
      topItems: 5,
      topAbilities: 1,
    })
    rows = new Map((Array.isArray(batch?.species) ? batch.species : [])
      .map((row) => [normalizeName(row.speciesId), row]))
    if (request === metaRequest) {
      metaSource.value = batch?.sourceLabel ? { label: batch.sourceLabel, url: batch.sourceUrl } : null
    }
  } catch (e) {
    if (request === metaRequest) metaError.value = t('battleAdvisor.metaError')
    console.error('Battle advisor meta failed', e)
  }
  const next = await Promise.all(members.map((member) => (member?.pokemon
    ? applyMeta(member, rows.get(normalizeName(limitlessSpeciesIdFromPokemon(member.basePokemon || member.pokemon))))
    : member)))
  if (request !== metaRequest) return
  opponentTeam.value = next
  metaLoading.value = false
}

// 單打與雙打的常見配置不同，切換後要重新讀取
watch(format, () => {
  loadOpponentMeta()
  loadPopularity()
})

watch(() => user.value?.uid, (uid, previous) => {
  editor.value = null
  pending.value = null
  myTeams.value = []
  snapshotCache.clear()
  selectedSource.value = BUILDER_SOURCE
  if (previous) {
    myTeam.value = []
    importedTitle.value = builderTitle()
    applyMembers(teamMembers)
  }
  if (uid && !loading.value) fetchMyTeams()
}, { flush: 'sync' })

onMounted(async () => {
  try {
    const [pokRes, moveRes] = await Promise.all([
      pokemonRosterApi.getPokemonList(),
      moveRosterApi.getMoves(),
      waitForInit(),
    ])
    // 名稱對照表載不到時仍可用原始名稱計算，不擋住整頁
    await Promise.all([
      getItemLookupMap().then((map) => { itemLookup.value = map }).catch(() => {}),
      getAbilityLookupMap().then((map) => { abilityLookup.value = map }).catch(() => {}),
    ])
    allPokemon.value = Array.isArray(pokRes.data) ? pokRes.data : []
    allMoves.value = Array.isArray(moveRes.data) ? moveRes.data : []
    restoreFromUrl()
    loadPopularity()
    await applyMembers(teamMembers)
    importedTitle.value = builderTitle()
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
    <PageHeader icon="psychology_alt" :title="t('battleAdvisor.title')" :desc="t('battleAdvisor.subtitle')">
      <template #actions>
        <div class="format-switch">
          <button type="button" :class="{ active: format === 'singles' }" :aria-pressed="format === 'singles'" @click="format = 'singles'">
            {{ t('battleAdvisor.singles') }}
          </button>
          <button type="button" :class="{ active: format === 'doubles' }" :aria-pressed="format === 'doubles'" @click="format = 'doubles'">
            {{ t('battleAdvisor.doubles') }}
          </button>
        </div>
      </template>
    </PageHeader>

    <div class="log-actions">
      <BaseButton icon="sports_score" :to="localePath('/battle-log')">{{ t('nav.battleLog') }}</BaseButton>
      <BaseButton v-if="pending" variant="primary" @click="editor = pending">{{ t('log.finish') }}</BaseButton>
    </div>
    <p v-if="pending" class="hint" role="status">{{ t('log.pendingHint') }}</p>
    <BattleEditor v-if="editor" :uid="user?.uid || ''" :battle="editor" @close="editor = null" @saved="savedBattle" />
    <div v-if="loading" class="state-card">
      <span translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
      {{ t('common.loading') }}
    </div>

    <template v-else>
      <section class="panel">
        <div class="panel-header">
          <h2>{{ t('battleAdvisor.myTeam') }}</h2>
          <div class="import-controls">
            <select v-model="selectedSource">
              <option v-for="opt in sourceOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <button :disabled="importLoading" @click="importSelectedTeam">
              <span v-if="importLoading" translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
              {{ t('battleAdvisor.importTeam') }}
            </button>
          </div>
        </div>
        <p v-if="!isLoggedIn" class="hint">{{ t('battleAdvisor.loginHint') }}</p>
        <p v-if="importError" class="error-text">{{ importError }}</p>
        <router-link v-if="!selectedCount" class="empty-team" :to="localePath('/team-builder')">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">group_add</span>
          {{ t('home.dashboard.team.start') }}
        </router-link>
        <div v-else class="team-grid">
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
            <span v-else class="slot-label">{{ t('battleAdvisor.emptySlot', { n: idx + 1 }) }}</span>
          </article>
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>{{ t('battleAdvisor.opponentTeam') }}</h2>
            <p>{{ t('battleAdvisor.opponentHint') }}</p>
          </div>
          <div class="opponent-actions">
            <span class="count-pill">{{ opponentCount }}/6</span>
            <button type="button" class="text-btn" :disabled="screenshotBusy" @click="screenshotInput?.click()">
              <span translate="no" class="material-symbols-rounded" :class="{ spin: screenshotBusy }" aria-hidden="true">{{ screenshotBusy ? 'progress_activity' : 'add_photo_alternate' }}</span>
              <span>{{ t('battleAdvisor.screenshotButton') }}</span>
            </button>
            <input ref="screenshotInput" type="file" accept="image/*" hidden @change="importScreenshot">
            <button v-if="opponentCount" type="button" class="text-btn" @click="copyShareLink">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ copied ? 'check' : 'link' }}</span>
              <span aria-live="polite">{{ t(copied ? 'battleAdvisor.copied' : 'battleAdvisor.copyLink') }}</span>
            </button>
            <button v-if="opponentCount" type="button" class="text-btn" @click="clearAllOpponents">{{ t('battleAdvisor.clearAll') }}</button>
          </div>
        </div>
        <OpponentQuickAdd
          :pokemon="rosterSorted"
          :taken-dex="allOpponentDex"
          :rank-of="popularityOf"
          :full="opponentCount >= MAX_OPPONENTS"
          @add="quickAdd"
          @paste="pasteOpponents"
        />
        <p v-if="inputNotice" class="hint" role="status">{{ inputNotice }}</p>
        <p v-if="metaLoading" class="hint">
          <span translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
          {{ t('battleAdvisor.loadingMeta') }}
        </p>
        <p v-if="metaError" class="error-text">{{ metaError }}</p>
        <div class="team-grid">
          <article
            v-for="(member, idx) in opponentTeam"
            :key="`opp-${idx}`"
            class="pokemon-card picker-card"
            :class="{ empty: !member?.pokemon, unsure: member?.pokemon && unsureSlots.has(idx) }"
            role="button"
            tabindex="0"
            :aria-label="member?.pokemon
              ? t('battleAdvisor.changeOpponent', { n: idx + 1, name: pokemonLabel(member.pokemon) })
              : t('battleAdvisor.pickOpponent', { n: idx + 1 })"
            @click="openPicker(idx)"
            @keydown.enter.self.prevent="openPicker(idx)"
            @keydown.space.self.prevent="openPicker(idx)"
          >
            <template v-if="member?.pokemon">
              <button
                type="button"
                class="clear-btn"
                :aria-label="t('battleAdvisor.clearOpponent', { name: pokemonLabel(member.pokemon) })"
                @click.stop="clearOpponent(idx)"
                @keydown.stop
              >
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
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
                  {{ member.moves?.length ? t('battleAdvisor.metaConfig') : t('battleAdvisor.typeFallback') }}
                </small>
              </div>
            </template>
            <span v-else>
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">add</span>
              <span class="slot-label">{{ t('battleAdvisor.pickOpponent', { n: idx + 1 }) }}</span>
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
          <BaseButton v-if="canAnalyze && plan" icon="sports_score" variant="primary"
            :disabled="metaLoading || importLoading || screenshotBusy" class="record-btn" @click="startBattle">
            {{ t(pending ? 'log.finish' : 'log.record') }}
          </BaseButton>
          <span v-else class="count-pill">{{ selectedCount }}/6</span>
        </div>

        <div v-if="!canAnalyze" class="state-card muted">
          {{ t('battleAdvisor.notReady', { picks: requiredPickCount }) }}
          <router-link v-if="selectedCount < requiredPickCount" :to="localePath('/team-builder')">{{ t('battleAdvisor.goBuilder') }}</router-link>
        </div>

        <template v-else-if="plan">
          <div class="plan-switch">
            <SegmentedControl v-if="planOptions.length > 1" :model-value="plan.key" :options="planOptions" :aria-label="t('battleAdvisor.planLabel')" @update:model-value="planKey = $event" />
            <p>{{ t(`battleAdvisor.planDesc.${plan.key}`) }}</p>
          </div>
          <div class="result-list">
            <article v-for="row in plan.picks" :key="`rec-${row.index}`" class="result-card" :class="{ lead: plan.leads.includes(row) }">
              <img :src="getPokemonImageUrl(row.member.pokemon)" alt="" />
              <div class="result-body">
                <div class="result-title">
                  <strong>{{ pokemonLabel(row.member.pokemon) }}</strong>
                  <span class="lead-tag" :class="{ back: !plan.leads.includes(row) }">{{ t(plan.leads.includes(row) ? 'battleAdvisor.leadTag' : 'battleAdvisor.backTag') }}</span>
                </div>
                <p class="tally">{{ t('battleAdvisor.tally', { good: row.good, even: row.even, bad: row.bad }) }}</p>
                <p v-if="row.good" class="line is-good">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">check</span>
                  <span><span class="sr-only">{{ t('battleAdvisor.beats') }}</span>{{ opponentNames(row, isWinning, 3) }}</span>
                </p>
                <p v-if="row.bad" class="line is-bad">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
                  <span>{{ t('battleAdvisor.fears') }}{{ opponentNames(row, isLosing, 2) }}</span>
                </p>
                <p v-for="note in plan.supportNotes.get(row.index) || []" :key="note.key" class="line is-support">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">group_add</span>
                  <span>{{ t('battleAdvisor.supportNote', { effect: t(`battleAdvisor.support.${note.key}`), n: note.improved }) }}</span>
                </p>
              </div>
            </article>
          </div>

          <p v-if="plan.picks.some(uncountedText)" class="assumptions">
            <template v-for="row in plan.picks" :key="`note-${row.index}`">
              <span v-if="uncountedText(row)" class="note-item">{{ pokemonLabel(row.member.pokemon) }}：{{ uncountedText(row) }}</span>
            </template>
          </p>

          <p v-for="x in plan.friendlyFire" :key="`${x.user.index}-${x.ally.index}-${x.move.name}`" class="uncovered">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
            {{ t('battleAdvisor.friendlyFire', { user: pokemonLabel(x.user.member.pokemon), move: moveLabel(x.move), ally: pokemonLabel(x.ally.member.pokemon), pct: x.pct }) }}
          </p>

          <div class="plan-notes">
            <div>
              <h3>{{ t('battleAdvisor.toughTitle') }}</h3>
              <ul>
                <li v-for="x in plan.answers.slice(0, 3)" :key="x.opponent.member.pokemon.apiName">
                  <strong>{{ pokemonLabel(x.opponent.member.pokemon) }}</strong>
                  {{ t('battleAdvisor.answer', { name: pokemonLabel(x.row.member.pokemon), verdict: t(`battleAdvisor.verdict.${x.duel.verdict}`) }) }}
                </li>
              </ul>
            </div>
            <div v-if="plan.bench.length">
              <h3>{{ t('battleAdvisor.benchTitle') }}</h3>
              <ul>
                <li v-for="x in plan.bench" :key="`bench-${x.row.index}`">
                  <strong>{{ pokemonLabel(x.row.member.pokemon) }}</strong>
                  {{ benchText(x) }}
                  <small v-for="note in plan.supportNotes.get(x.row.index) || []" :key="note.key">
                    {{ t('battleAdvisor.supportNote', { effect: t(`battleAdvisor.support.${note.key}`), n: note.improved }) }}
                  </small>
                </li>
              </ul>
            </div>
          </div>
        </template>

        <div v-if="advisorResult.rows.length" class="table-block">
          <h3>{{ t('battleAdvisor.tableTitle') }}</h3>
          <BattleMatchupTable :analysis="advisorResult" :picks="plan?.picks" />
          <p class="assumptions">
            {{ t('battleAdvisor.assumptions') }}
            <a v-if="metaSource?.url" :href="metaSource.url" target="_blank" rel="noopener noreferrer">{{ t('battleAdvisor.sourceLink', { name: metaSource.label }) }}</a>
          </p>
        </div>
      </section>
    </template>

    <PokemonPicker
      :open="pickerOpen"
      :title="t('battleAdvisor.pickOpponentTitle')"
      :pokemon="rosterSorted"
      :disabled-reason="opponentDisabledReason"
      :hint="takenOpponentDex.size ? t('battleAdvisor.speciesClauseHint') : ''"
      @select="selectOpponentPokemon"
      @close="closePicker"
    />

    <ToolInfoPanel section-key="battleAdvisor" />
  </div>
</template>

<style scoped>
.battle-advisor-page {
  padding-top: 8px;
  padding-bottom: 40px;
}

.panel,
.state-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-card);
}

.panel-header p,
.hint,
.pokemon-card small,
.result-card small {
  color: var(--text-muted);
}

.format-switch {
  display: flex;
  align-items: center;
  gap: 8px;
}

.format-switch button,
.import-controls button {
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-secondary);
  padding: 10px 16px;
  white-space: nowrap;
  cursor: pointer;
}

.format-switch button.active,
.import-controls button {
  background: var(--accent-strong);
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
  border-radius: var(--radius-md);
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
.result-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  min-height: 86px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius);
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

/* 截圖辨識沒把握的格子：提醒使用者點開確認 */
.pokemon-card.unsure {
  border-color: var(--warning, #e0a106);
  border-style: dashed;
}

.pokemon-card img,
.result-card img {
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
  border-radius: var(--radius-pill);
  color: white;
  font-size: var(--fs-2xs);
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
  color: var(--accent-text);
  background: var(--accent-soft);
  border-radius: var(--radius-pill);
  padding: 6px 12px;
  font-weight: 700;
}

.state-card {
  flex-wrap: wrap;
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
  color: var(--danger);
}

.hint {
  display: flex;
  align-items: center;
  gap: 6px;
}

.result-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.result-title {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

/* 首發用邊框和標籤標示，不只靠顏色 */
.result-card { align-items: flex-start; }
.result-card.lead { border-color: var(--accent); }
.result-body { flex: 1; min-width: 0; }
.lead-tag {
  padding: 2px 10px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: var(--fs-xs);
  font-weight: 700;
}
.tally { margin: 2px 0 0; color: var(--text-secondary); font-size: var(--fs-sm); }
.line { display: flex; align-items: flex-start; gap: 4px; margin: 4px 0 0; color: var(--text-primary); font-size: var(--fs-sm); line-height: 1.5; }
.line .material-symbols-rounded { flex-shrink: 0; margin-top: 2px; font-size: 16px; }
.line.is-good .material-symbols-rounded { color: var(--success); }
.line.is-bad .material-symbols-rounded { color: var(--danger); }
.line.is-support { color: var(--text-secondary); }
.note-item { display: block; }

.uncovered {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 14px 0 0;
  color: var(--danger);
  font-size: var(--fs-sm);
}
.plan-switch { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 14px; }
.plan-switch p { margin: 0; color: var(--text-secondary); font-size: var(--fs-sm); }
.lead-tag.back { background: none; border: 1px solid var(--border); color: var(--text-secondary); }
.table-block,
.plan-notes { margin-top: 20px; }
.plan-notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
.plan-notes h3,
.table-block h3 { margin: 0 0 8px; color: var(--text-primary); }
.plan-notes ul { margin: 0; padding-left: 18px; color: var(--text-secondary); font-size: var(--fs-sm); line-height: 1.7; }
.plan-notes strong { color: var(--text-primary); }
.plan-notes small { margin-left: 6px; color: var(--text-secondary); }
.opponent-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.text-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--fs-sm);
  cursor: pointer;
}
.text-btn:hover { background: var(--bg-glass); }
.text-btn .material-symbols-rounded { font-size: 18px; }
.assumptions { margin: 10px 0 0; color: var(--text-secondary); font-size: var(--fs-xs); line-height: 1.6; }

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.log-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: -8px 0 16px; }
.log-actions + .hint { margin-bottom: 16px; }
@media (max-width: 768px) {
  .record-btn { width: 100%; }
  .log-actions .btn { flex: 1; padding: 0 8px; white-space: normal; }
}
.empty-team {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  min-height: 52px;
  margin-top: 12px;
  border: 1px dashed var(--border-light);
  border-radius: var(--radius-sm);
  color: var(--accent-text);
  font-weight: 700;
}

@media (max-width: 768px) {
  .battle-advisor-page { padding-inline: 14px; }
  .battle-advisor-page :deep(.ph-actions) { width: 100%; }
  .import-controls select { flex: 1 1 155px; min-width: 0; font-size: 16px; }
  .format-switch button, .import-controls > * { min-height: 44px; }
  .format-switch button { flex: 1; padding-inline: 6px; white-space: normal; }
  .import-controls button { flex: 1 0 auto; }

  .panel-header {
    flex-direction: column;
  }

  .format-switch,
  .import-controls {
    width: 100%;
  }

  .panel { padding: 16px; }

  /* 手機改成 3 欄小卡：只留圖片與名稱，兩隊不用捲很遠 */
  .team-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .pokemon-card {
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    min-height: 100px;
    padding: 8px 4px;
    text-align: center;
    font-size: var(--fs-xs);
  }
  .pokemon-card > div { width: 100%; min-width: 0; }
  .pokemon-card .type-row,
  .pokemon-card small { display: none; }
  .pokemon-card strong { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .pokemon-card img { width: 48px; height: 48px; }
  .clear-btn { top: 0; right: 0; width: 36px; height: 36px; }
  .result-card { padding: 10px; }
  .result-card img { width: 44px; height: 44px; }
}
</style>
