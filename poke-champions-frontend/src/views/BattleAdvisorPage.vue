<script setup>
import { BUILDER_SOURCE, useTeamSources } from '../composables/useTeamSources'
import BattleModeSwitch from '../components/ui/BattleModeSwitch.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import BattleEditor from '../components/BattleEditor.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import { newBattle } from '../utils/battleLog'
import { useLocalTeams } from '../composables/useLocalTeams'
import { useBattlePreference } from '../composables/useBattlePreference'
import BaseModal from '../components/ui/BaseModal.vue'
import { battleProfile } from '../utils/checkupBattle'
import { buildMegaCandidatesByDex, isMegaPokemon, resolveEffectivePokemon, resolveTypesFromPayload as resolveTypes } from '../utils/battleRules'
import PokemonPicker from '../components/ui/PokemonPicker.vue'
import { journey, validAdvisorPlan } from '../utils/teamJourney'
import { draftKey } from '../utils/teamGeneration/request'
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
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
import { analyzeAdvisor } from '../utils/advisorAnalysis'
import { isLosing, isWinning, slugOf } from '../utils/battleMatchup'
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

const DoublesLab = defineAsyncComponent(() => import('../components/DoublesLab.vue'))
const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'

const { t, te } = useI18n()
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
const recommendation = ref(null)
async function showResults() {
  await nextTick()
  recommendation.value?.focus({ preventScroll: true })
  recommendation.value?.scrollIntoView({ block: 'start' })
}
const pinned = ref([])
const labOpen = ref(false)
const labRule = ref('normal')
const inSequence = ref(false)
let opponentRevision = 0
watch([format, myTeam, () => opponentTeam.value.map(m => (m?.basePokemon || m?.pokemon)?.apiName).join(',')], () => {
  opponentRevision++
  pinned.value = []
  labOpen.value = false
})
const advisorResult = computed(() => analyzeAdvisor({
  format: format.value,
  myTeam: myTeam.value,
  pinned: pinned.value,
  opponentTeam: opponentTeam.value,
}))

/* ── 選出方案 ── */
const planKey = ref('balanced')
const plan = computed(() => {
  const plans = advisorResult.value.plans
  return plans.find((p) => p.key === planKey.value) || plans[0] || null
})
const planOptions = computed(() => advisorResult.value.plans.map((p) => ({ value: p.key, label: t(`battleAdvisor.plans.${p.key}`) })))
const selectionSummary = computed(() => {
  const current = plan.value
  if (!canAnalyze.value || !current || metaLoading.value || importLoading.value) return ''
  const names = rows => rows.map(row => pokemonLabel(row.member.pokemon)).join(t('common.listSep'))
  return [
    t('battleAdvisor.leadTag') + t('common.labelSep') + names(current.leads),
    t('battleAdvisor.backTag') + t('common.labelSep') + names(current.picks.filter(row => !current.leads.includes(row))),
  ].join(' · ')
})

const { options: sourceOptions, current: importSource } = useTeamSources(myTeams, selectedSource, 'battleAdvisor.currentBuilder')

const moveLookup = computed(() => buildMoveLookupMap(allMoves.value))
const megaByDex = computed(() => buildMegaCandidatesByDex(allPokemon.value))

// Keep slot indices aligned with the plan, even when the builder has gaps.
// Use observed moves in the turn simulator, never the advisor's synthetic attacks.
const labOwn = computed(() => myTeam.value.map(member =>
  member?.pokemon ? battleProfile(member, moveLookup.value) : null))
const labColumns = computed(() => advisorResult.value.opponents.map(({ member, fighter }) => ({
  foe: battleProfile({ ...member, ...fighter.spread, moves: member.moves.slice(0, 4), source: 'estimate' }, moveLookup.value),
})))
const labSeed = computed(() => plan.value?.leads.map(row => row.index) || [])
function backLine(ids) {
  const options = advisorResult.value.plansWith?.(ids) || []
  return (options.find(p => p.key===planKey.value) || options[0])?.back.map(r => r.index) || []
}
function allowPin(ids) {
  return !!advisorResult.value.canLead?.(ids)
}
function pinLeads(ids) {
  if (!allowPin(ids)) return
  pinned.value = ids
  labOpen.value = false
}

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

function positionText(row) {
  const { key, effect, target } = plan.value.positionNotes.get(row.index)
  const partner = plan.value.leads.find(lead => lead.index !== row.index)
  const label = effect && (te(`battleAdvisor.support.${effect}`)
    ? t(`battleAdvisor.support.${effect}`) : t(`rounds.${effect}`))
  return t(`battleAdvisor.position.${key}`, {
    foe: target == null ? '' : pokemonLabel(advisorResult.value.opponents[target].member.pokemon),
    effect: label, partner: partner ? pokemonLabel(partner.member.pokemon) : '',
  })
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

const importedDraft = ref(null)
async function applyMembers(members, owner) {
  const key = members === teamMembers ? draftKey(format.value, members) : null
  const normalized = Array.from({ length: 6 }, (_, idx) => normalizeMember(members?.[idx]))
  await Promise.all(normalized.filter(Boolean).map(async (member) => {
    await ensureMemberTypes(member)
    // 分享或舊存檔的隊伍可能只記錄進化前的特性
    if (member.pokemon !== member.basePokemon) member.ability = (await megaAbility(member.pokemon.apiName)) || member.ability
  }))
  if (owner && user.value?.uid !== owner) return
  importedDraft.value = key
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
    const local = importSource.value?.local
    if (local) {
      format.value = local.battleFormat === 'doubles' ? 'doubles' : 'singles'
      await applyMembers(local.members)
      importedTitle.value = local.title
      return
    }
    const owner = user.value?.uid
    const selected = importSource.value?.account
    if (!owner || !selected) return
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
  const revision = opponentRevision
  inputNotice.value = t('battleAdvisor.screenshotReading')
  try {
    const result = await recognizeScreenshot(file, allPokemon.value, rosterSorted.value, resolveTypes)
    if (revision !== opponentRevision) {
      inputNotice.value = t('battleAdvisor.screenshotChanged')
      return
    }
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
    if (!found) {
      inputNotice.value = t('battleAdvisor.screenshotNotFound')
      return
    }
    opponentTeam.value = next
    unsureSlots.value = unsure
    inputNotice.value = [
      t('battleAdvisor.screenshotDone', { n: found }),
      found < MAX_OPPONENTS ? t('battleAdvisor.screenshotMissing', { n: MAX_OPPONENTS - found }) : '',
      unsure.size ? t('battleAdvisor.screenshotUnsure', { slots: [...unsure].map((i) => i + 1).join(t('common.listSep')) }) : '',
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
  const baseAbility = topAbility ? lookup(abilityLookup.value, topAbility) || { name: topAbility, displayName: topAbility } : null
  const ability = pokemon !== base ? await megaAbility(pokemon.apiName) : baseAbility
  const next = {
    ...member,
    pokemon,
    basePokemon: base,
    baseAbility,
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
  // Invalidate any older response now, including during the debounce window.
  metaRequest++
  metaLoading.value = true
  clearTimeout(metaTimer)
  metaTimer = setTimeout(loadOpponentMeta, 250)
}
onUnmounted(() => {
  opponentRevision++
  clearTimeout(metaTimer)
  clearTimeout(copiedTimer)
})

let metaRequest = 0
async function loadOpponentMeta() {
  clearTimeout(metaTimer)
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

// Import a builder selection once, after the roster and opponent estimates settle.
// Resolve by name instead of slot number since the builder can have gaps.
function receiveLeads() {
  const names = window.history.state?.openingLeads
  if (!Array.isArray(names) || ![2,4].includes(names.length)) return
  window.history.replaceState({ ...window.history.state, openingLeads: null }, '')
  const stop = watch([loading, metaLoading], ([busy, estimating]) => {
    if (busy || estimating) return
    stop()
    const ids = names.map(name => myTeam.value.findIndex(m => m?.pokemon?.apiName === name))
    if (opponentCount.value >= 2 && ids.every(i => i >= 0)) pinLeads(ids)
  }, { flush: 'post' })
}

watch([plan, loading, metaLoading, importLoading, canAnalyze], async ([current, busy, estimating, importing, ready], _, onCleanup) => {
  if (busy || estimating || importing || !ready || !current || !validAdvisorPlan(format.value, current)) return
  let stale = false
  onCleanup(() => { stale = true })
  if (!await journey.syncSession() || stale) return
  const key = draftKey(format.value, teamMembers)
  journey.advice(format.value, 'advisor', importedDraft.value === key ? key : null)
}, { flush: 'post' })

onMounted(async () => {
  receiveLeads()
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
  <div class="container arena-page battle-advisor-page">
    <PageHeader icon="psychology_alt" :title="t('battleAdvisor.title')">
      <template #actions>
        <BattleModeSwitch
          v-model="format"
          team-format
          class="format-switch"
          :singles-label="t('battleAdvisor.singles')"
          :doubles-label="t('battleAdvisor.doubles')"
          stretch
        />
        <div class="log-actions">
          <BaseButton v-if="canAnalyze" icon="south" class="jump" @click="showResults">
            {{ t('battleAdvisor.resultTitle') }}
          </BaseButton>
          <BaseButton icon="sports_score" :to="localePath('/battle-log')">{{ t('nav.battleLog') }}</BaseButton>
          <BaseButton v-if="pending" variant="primary" @click="editor = pending">{{ t('log.finish') }}</BaseButton>
        </div>
      </template>
    </PageHeader>
    <p v-if="pending" class="hint" role="status">{{ t('log.pendingHint') }}</p>
    <BattleEditor v-if="editor" :uid="user?.uid || ''" :battle="editor" @close="editor = null" @saved="savedBattle" />
    <div v-if="loading" class="state-card">
      <span translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
      {{ t('common.loading') }}
    </div>

    <template v-else>
      <section class="panel own-side">
        <div class="panel-header">
          <h2>{{ t('battleAdvisor.myTeam') }} <span class="count-pill">{{ selectedCount }}<small>/6</small></span></h2>
          <div class="import-controls">
            <select v-model="selectedSource" :aria-label="t('battleAdvisor.importTeam')">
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
        <p v-if="importError" class="error-text" role="alert">{{ importError }}</p>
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

      <div class="versus" aria-hidden="true"><b>VS</b></div>
      <section class="panel opponent-side">
        <div class="panel-header">
          <h2>{{ t('battleAdvisor.opponentTeam') }} <span class="count-pill">{{ opponentCount }}<small>/6</small></span></h2>
          <div class="opponent-actions">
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
        <p v-if="!opponentCount" class="hint">{{ t('battleAdvisor.opponentHint') }}</p>
        <OpponentQuickAdd
          v-show="opponentCount < MAX_OPPONENTS"
          :pokemon="rosterSorted"
          :taken-dex="allOpponentDex"
          :rank-of="popularityOf"
          :full="opponentCount >= MAX_OPPONENTS"
          :can-analyze="canAnalyze"
          @results="showResults"
          @add="quickAdd"
          @paste="pasteOpponents"
        />
        <p v-if="inputNotice" class="hint" role="status">{{ inputNotice }}</p>
        <p v-if="metaLoading" class="hint">
          <span translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
          {{ t('battleAdvisor.loadingMeta') }}
        </p>
        <p v-if="metaError" class="error-text" role="alert">{{ metaError }}</p>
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

      <section ref="recommendation" class="panel result-panel" tabindex="-1" :aria-label="t('battleAdvisor.resultTitle')">
        <span class="sr-only" role="status" aria-atomic="true">{{ selectionSummary }}</span>
        <div class="panel-header">
          <div>
            <h2>{{ t('battleAdvisor.resultTitle') }}</h2>
            <p>{{ t('battleAdvisor.resultHint', { picks: requiredPickCount, leads: requiredLeadCount }) }}</p>
            <p v-if="format === 'doubles' && (selectedCount < 2 || opponentCount < 2)">{{ t('leads.minimum') }}</p>
          </div>
          <div class="result-actions">
            <BaseButton v-if="format === 'doubles'" icon="swords" class="lab-open" variant="primary"
              :disabled="selectedCount < 2 || opponentCount < 2 || metaLoading || importLoading || screenshotBusy"
              @click="labOpen = true">{{ t('leads.tab') }}</BaseButton>
            <BaseButton v-if="canAnalyze && plan" icon="sports_score"
              :disabled="metaLoading || importLoading || screenshotBusy" class="record-btn" @click="startBattle">
              {{ t(pending ? 'log.finish' : 'log.record') }}
            </BaseButton>
          </div>
        </div>

        <div v-if="!canAnalyze" class="state-card muted">
          {{ t('battleAdvisor.notReady', { picks: requiredPickCount }) }}
          <router-link v-if="selectedCount < requiredPickCount" :to="localePath('/team-builder')">{{ t('battleAdvisor.goBuilder') }}</router-link>
        </div>

        <template v-else-if="plan">
          <div class="plan-switch">
            <button v-if="pinned.length" class="text-btn unpin" @click="pinned = []">
              <span class="material-symbols-rounded" aria-hidden="true" translate="no">lock_open</span>{{ t(pinned.length===4?'rounds.unlock':'leads.unlock') }}
            </button>
            <SegmentedControl v-if="planOptions.length > 1" :model-value="plan.key" :options="planOptions" :aria-label="t('battleAdvisor.planLabel')" @update:model-value="planKey = $event" />
            <p>{{ pinned.length===4 ? t('rounds.locked') : t(`battleAdvisor.planDesc.${plan.key}`) }}</p>
          </div>
          <div class="result-list" :class="format">
            <article v-for="row in plan.picks" :key="`rec-${row.index}`" class="result-card" :class="{ lead: plan.leads.includes(row) }">
              <img :src="getPokemonImageUrl(row.member.pokemon)" alt="" />
              <div class="result-body">
                <div class="result-title">
                  <strong>{{ pokemonLabel(row.member.pokemon) }}</strong>
                  <span class="lead-tag" :class="{ back: !plan.leads.includes(row) }">{{ t(plan.leads.includes(row) ? 'battleAdvisor.leadTag' : 'battleAdvisor.backTag') }}</span>
                </div>
                <p class="line position-reason">{{ positionText(row) }}</p>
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
              <span v-if="uncountedText(row)" class="note-item">{{ pokemonLabel(row.member.pokemon) }}{{ t('common.labelSep') }}{{ uncountedText(row) }}</span>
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

    <BaseModal v-model:open="labOpen" max-width="960px">
      <template #title>
        <span class="lab-heading">{{ t('leads.tab') }}
          <select :disabled="inSequence" v-model="labRule" class="lab-rule" :aria-label="t('duel.speed')">
            <option v-for="k in ['normal','wind','room']" :key="k" :value="k">{{ t('duel.' + k) }}</option>
          </select>
        </span>
      </template>
      <DoublesLab v-if="labOpen" :own="labOwn" :columns="labColumns" :seed="labSeed"
        :rule="labRule" :locked="pinned" :back-line="backLine" @sequence="inSequence = $event" :allow-pin="allowPin" @pin="pinLeads" @grid="labOpen = false" />
    </BaseModal>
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

.battle-advisor-page { padding-block: 8px 40px; }
.panel-header, .lab-heading, .log-actions, .result-actions, .import-controls {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
}
.panel-header { justify-content: space-between; margin-bottom: 12px; }
.log-actions .jump { color: var(--accent-text); }
.import-controls button {
  min-height: 40px; padding-inline: 16px; border: 0; border-radius: 7px;
  font: inherit; font-size: var(--fs-sm); font-weight: 700; cursor: pointer;
  color: var(--text-secondary); background: none;
}
.import-controls button { color: white; background: var(--accent-strong); }
.import-controls select, .lab-rule {
  max-width: min(42vw, 320px); min-width: 0; min-height: 40px; padding-inline: 10px; font: inherit;
  background: var(--arena-base); color: var(--text-primary); border: 1px solid var(--border); border-radius: 7px;
}
.panel, .state-card {
  padding: 16px; border: 1px solid var(--border); border-radius: var(--radius);
  background: var(--arena-surface); color: var(--text-primary);
}
.own-side { --side: var(--eff-resist); }
.opponent-side { --side: var(--eff-weak); }
.own-side, .opponent-side { border-left: 4px solid var(--side); }
.versus { display: flex; align-items: center; justify-content: center; height: 16px; position: relative; pointer-events: none; }
.versus b { transform: skew(-12deg); background: var(--arena-track); color: white; font: 800 20px/26px var(--arena-numbers); padding: 0 14px; }
.result-panel { scroll-margin-top: 84px; margin-top: 18px; border-top: 3px solid var(--arena-track); }
.panel-header h2 { display: flex; align-items: center; gap: 12px; margin: 0; font-size: var(--fs-lg); font-weight: 850; }
.count-pill { font: 800 26px/1 var(--arena-numbers); color: var(--side); }
.count-pill small { font-size: 18px; color: var(--text-muted); }
.panel-header p, .hint, .pokemon-card small, .result-card small { color: var(--text-secondary); font-size: var(--fs-xs); }
.panel-header p { margin: 3px 0 0; }
.hint { margin: 6px 0 10px; }
.team-grid { display: grid; grid-template-columns: repeat(6,minmax(0,1fr)); gap: 6px; }
.pokemon-card, .result-card {
  position: relative; display: flex; align-items: center; gap: 10px;
  padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--arena-base);
}
.pokemon-card {
  flex-direction: column; justify-content: center; text-align: center; gap: 2px;
  min-height: 112px; padding: 6px 2px; font-size: var(--fs-sm); overflow-wrap: anywhere;
  background: linear-gradient(0deg, var(--arena-base) 48%, transparent), var(--arena-dots), var(--arena-base);
}
.pokemon-card img, .result-card img { width: 56px; height: 56px; object-fit: contain; }
.pokemon-card.empty { border-style: dashed; color: var(--text-muted); }
.picker-card { cursor: pointer; }
.picker-card.empty > span { display: grid; }
.picker-card:hover, .picker-card:focus-visible { border-color: var(--side); }
.picker-card.unsure { border-color: var(--warning, #e0a106); border-style: dashed; }
.type-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 3px; margin-block: 3px; }
.type-badge { padding: 1px 6px; border-radius: 4px; color: white; font-size: var(--fs-2xs); font-weight: 700; }
.clear-btn {
  position: absolute; top: 0; right: 0; width: 44px; height: 44px;
  display: grid; place-items: center; border: none; background: transparent; color: var(--text-secondary); cursor: pointer;
}
.clear-btn span { background: var(--arena-surface); border-radius: 50%; font-size: 18px; padding: 2px; }
.clear-btn:hover { color: var(--eff-weak); }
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
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.result-list.singles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.result-title {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

/* 首發用邊框和標籤標示，不只靠顏色 */
.result-card { align-items: flex-start; flex-wrap: wrap; overflow-wrap: anywhere; }
.result-card.lead {
  border-color: var(--arena-track);
  background: linear-gradient(120deg, var(--accent-soft), transparent 60%), var(--arena-base);
}
.result-card .lead-tag { flex: none; border-radius: 5px; }
.result-card.lead .lead-tag { background: var(--accent-strong); color: white; }
.result-card img { width: 44px; height: 44px; }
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
.line.position-reason { color: var(--text-primary); }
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
.plan-notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%,280px), 1fr)); gap: 16px; }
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
  border-radius: 7px;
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


@media (max-width: 1100px) {
  .result-list.doubles { grid-template-columns: repeat(2, minmax(0,1fr)); }
}
@media (max-width: 860px) {
  .panel { padding: 12px; }
  :deep(.ph-actions) { width: 100%; }
  .format-switch { flex: 1 1 250px; }
  .log-actions { gap: 4px; }
  .log-actions .btn { font-size: var(--fs-xs); }
  .import-controls, .opponent-actions, .result-actions { width: 100%; }
  .import-controls select { flex: 1 1 0; max-width: none; }
  .import-controls select, .lab-rule { font-size: 16px; }
  .log-actions .btn, .result-actions .btn, .text-btn { padding-inline: 7px; white-space: normal; }
  .result-actions .btn { flex: 1 1 0; }
  .opponent-actions { gap: 4px; }
  .opponent-actions .text-btn { flex: 1 1 auto; justify-content: center; }
  .import-controls > *, .text-btn, .result-actions .btn { min-height: 44px; }
  .team-grid { gap: 4px; }
  .pokemon-card { min-height: 82px; font-size: var(--fs-xs); padding: 4px 1px; }
  .pokemon-card strong { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .pokemon-card img { width: min(100%,48px); height: 48px; }
  .pokemon-card .type-row, .pokemon-card small { display: none; }
  .opponent-side .team-grid { grid-template-columns: repeat(3,minmax(0,1fr)); }
  .result-list.singles { grid-template-columns: 1fr; }
  .plan-switch :deep(.segment) { min-width: 0; min-height: 44px; white-space: normal; padding-inline: 6px; }
}
@media (max-width: 580px) {
  .result-list.doubles { grid-template-columns: 1fr; }
  .result-list { gap: 6px; }
  .result-card { padding: 9px; }
  .panel-header { margin-bottom: 8px; }
  .own-side .pokemon-card { min-height: 66px; font-size: 11px; line-height: 1.25; }
  .own-side .pokemon-card img { height: 40px; }
  .own-side .team-grid { gap: 2px; }
  .own-side:lang(en) .team-grid { grid-template-columns: repeat(3,minmax(0,1fr)); }
  .own-side .slot-label { font-size: 0; }
  .own-side .slot-label::before { content: '—'; font-size: 13px; }
  .text-btn { font-size: var(--fs-xs); }
}
</style>
