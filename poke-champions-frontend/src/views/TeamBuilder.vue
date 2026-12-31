<script setup>
import BattleModeSwitch from '../components/ui/BattleModeSwitch.vue'
import { useBuilderUsage } from '../composables/useBuilderUsage'
import CommonSpreads from '../components/CommonSpreads.vue'
import StatStepper from '../components/ui/StatStepper.vue'
import PokemonPicker from '../components/ui/PokemonPicker.vue'
import TeamCheckup from '../components/TeamCheckup.vue'
import { speciesKey } from '../utils/teamCheckup'
import BuildPlanner from '../components/BuildPlanner.vue'
import { useBattlePreference } from '../composables/useBattlePreference'
import BaseToast from '../components/ui/BaseToast.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import { useDraftReplacement } from '../composables/useDraftReplacement'
import { useAppInstall } from '../composables/useAppInstall'
import { starterEnabled, generationEnabled, rainPreviewEnabled } from '../utils/teamFeatureFlags'
import { useBuilderJourney } from '../composables/useBuilderJourney'
import { trackEvent } from '../utils/analytics'
import { defineAsyncComponent, shallowRef, ref, computed, onMounted, watch, onBeforeUnmount, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { moveRosterApi } from '../api/moveRoster'
import { itemRosterApi } from '../api/itemRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { localizedName, localizedTypeName, localizedDescription, localizedEffect } from '../utils/localizedName'
import { sortMoves } from '../utils/moveSort'
import NatureGridSelector from '../components/NatureGridSelector.vue'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import {
  useTeamStore, markTeamSource, ALL_TYPES, TYPE_ZH,
  STAT_KEYS, STAT_LABELS, STAT_COLORS, TOTAL_EV, MAX_PER, CATEGORY_LABELS,
  getAttackEffectiveness, calcStat,
} from '../composables/useTeamStore'
import { useLocalePath } from '../composables/useLocalePath'
import { useRoute, useRouter } from 'vue-router'
import { findPokemonByApiName, queryString, resolveBaseForm } from '../utils/pokemonHandoff'
import { buildPokemonByLimitlessSlugMap, limitlessSpeciesIdFromPokemon } from '../utils/limitlessSpeciesId'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { buildMoveLookupMap, localizedMoveLabelFromMeta, metaStringLookupKeys } from '../utils/moveCatalog'
import { buildItemLookupMap, localizedItemLabelFromMeta } from '../utils/itemCatalog'
import { normalizeSearchKeyword, includesNormalized } from '../utils/searchNormalize'
import ItemIcon from '../components/ItemIcon.vue'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'
import SaveSetModal from '../components/SaveSetModal.vue'
import SavedSetsPicker from '../components/SavedSetsPicker.vue'
import { useSavedSets } from '../composables/useSavedSets'
import ShareTeamModal from '../components/ShareTeamModal.vue'
import ScreenshotTeamImport from '../components/ScreenshotTeamImport.vue'
import { useAuth } from '../composables/useAuth'
import {
  parseShowdownPaste,
  evsToStatPoints,
  findByName,
  findSpecies,
  MAX_TEAM_SIZE,
} from '../utils/showdownTeamImport'
import { isOpggMetaSource, normalizeBattleMode } from '../api/vgcMeta'
import {
  attackType, defenseMultipliers, normalizeAlphaNumLower,
  resolveTypesFromPayload,
  isMegaPokemon,
  scoreStonePrefixToBase,
  parseMegaStoneInfo,
  buildMegaCandidatesByDex,
  resolveEffectivePokemon as resolveEffectivePokemonRule,
} from '../utils/battleRules'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const route = useRoute()
const router = useRouter()
const {
  teamMembers,
  clearSlot,
  restoreSlot,
  snapshotMember,
  saveStatus,
  emptyMember,
  pokemonDisplayName,
  refreshMemberData,
} = useTeamStore()

const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const { teamFormat, setTeamFormat } = useBattlePreference()
const battleMode = computed(() => normalizeBattleMode(teamFormat.value))
const checkupMode = ref(null)
const rankedSource = isOpggMetaSource()
const { fetchSnapshot: fetchVgcTeamMeta, fetchSpeciesBatch: fetchVgcSpeciesBatch } = useVgcMetaCached()
const vgcTeamMeta = ref(null)
const vgcTeamMetaLoading = ref(false)
const vgcTeamMetaErr = ref('')
let vgcTeamMetaReqId = 0
let vgcTeamMetaDebounce = null

const VGC_THREAT_POOL_LIMIT = 24
const VGC_THREAT_MOVE_LIMIT = 4
const vgcMatchupSnapshot = ref(null)
const vgcMatchupRows = ref([])
const vgcMatchupLoading = ref(false)
const vgcMatchupErr = ref('')

function formatVgcPct(r) {
  if (r == null || Number.isNaN(Number(r))) return '—'
  return `${(Number(r) * 100).toFixed(1)}%`
}

function normalizeMetaSpeciesId(raw) {
  return String(raw || '').trim().toLowerCase()
}

function buildThreatRowsFromSnapshot(snapshot, speciesIds = []) {
  const bringRows = rankedSource
    ? (Array.isArray(snapshot?.speciesRankings) ? snapshot.speciesRankings : [])
    : (Array.isArray(snapshot?.speciesBring) ? snapshot.speciesBring : [])
  const moveRows = Array.isArray(snapshot?.speciesMoves) ? snapshot.speciesMoves : []
  const itemRows = Array.isArray(snapshot?.speciesItems) ? snapshot.speciesItems : []
  const abilityRows = Array.isArray(snapshot?.speciesAbilities) ? snapshot.speciesAbilities : []
  const bringMap = new Map(bringRows.map((row) => [
    normalizeMetaSpeciesId(row.speciesId),
    Number(rankedSource ? row.rankScore : row.bringRate) || 0,
  ]))
  const rankMap = new Map(bringRows.map((row) => [normalizeMetaSpeciesId(row.speciesId), row.rank ?? null]))
  return speciesIds.map((speciesId) => {
    const sid = normalizeMetaSpeciesId(speciesId)
    const moves = moveRows
      .filter((row) => normalizeMetaSpeciesId(row.speciesId) === sid)
      .sort((a, b) => (Number(b.presenceRate) || 0) - (Number(a.presenceRate) || 0))
      .slice(0, VGC_THREAT_MOVE_LIMIT)
    const items = itemRows
      .filter((row) => normalizeMetaSpeciesId(row.speciesId) === sid)
      .sort((a, b) => (Number(b.rate) || 0) - (Number(a.rate) || 0))
      .slice(0, 4)
    const abilities = abilityRows
      .filter((row) => normalizeMetaSpeciesId(row.speciesId) === sid)
      .sort((a, b) => (Number(b.rate) || 0) - (Number(a.rate) || 0))
      .slice(0, 3)
    return {
      speciesId: sid,
      bringRate: bringMap.get(sid) || 0,
      rankScore: bringMap.get(sid) || 0,
      rank: rankMap.get(sid) ?? null,
      moves,
      items,
      abilities,
      _fallback: true,
    }
  })
}

let matchupRequest = 0
async function loadVgcMatchupData() {
  const request = ++matchupRequest
  const mode = battleMode.value
  vgcMatchupRows.value = []
  vgcMatchupSnapshot.value = null
  vgcMatchupLoading.value = true
  vgcMatchupErr.value = ''
  try {
    const snapshot = rankedSource
      ? await fetchVgcTeamMeta({ battleMode: mode })
      : await fetchVgcTeamMeta({ format: VGC_FORMAT })
    if (request !== matchupRequest) return
    vgcMatchupSnapshot.value = snapshot
    const bringRows = rankedSource
      ? (Array.isArray(snapshot?.speciesRankings)
        ? snapshot.speciesRankings.slice().sort((a, b) => (Number(a.rank) || 9999) - (Number(b.rank) || 9999))
        : [])
      : (Array.isArray(snapshot?.speciesBring)
        ? snapshot.speciesBring.slice().sort((a, b) => (Number(b.bringRate) || 0) - (Number(a.bringRate) || 0))
        : [])
    const speciesIds = bringRows
      .map((row) => normalizeMetaSpeciesId(row.speciesId))
      .filter(Boolean)
      .slice(0, VGC_THREAT_POOL_LIMIT)
    if (!speciesIds.length) {
      vgcMatchupRows.value = []
      return
    }
    try {
      const batch = await fetchVgcSpeciesBatch({
        format: VGC_FORMAT,
        battleMode: mode,
        speciesIds,
        topMoves: VGC_THREAT_MOVE_LIMIT,
        topItems: 4,
        topAbilities: 3,
      })
      if (request !== matchupRequest) return
      const rows = Array.isArray(batch?.species) ? batch.species : []
      vgcMatchupRows.value = rows.map((row) => ({
        ...row,
        speciesId: normalizeMetaSpeciesId(row.speciesId),
        rankScore: Number(row.rankScore ?? row.bringRate) || 0,
        bringRate: Number(row.rankScore ?? row.bringRate) || 0,
      }))
    } catch (e) {
      if (request !== matchupRequest) return
      // fallback：批次端點失敗時，改用既有 snapshot 內聚合資料完成分析
      vgcMatchupRows.value = buildThreatRowsFromSnapshot(snapshot, speciesIds)
      vgcMatchupErr.value = e?.response?.data?.message || e?.message || ''
    }
  } catch (e) {
    if (request !== matchupRequest) return
    vgcMatchupRows.value = []
    vgcMatchupSnapshot.value = null
    vgcMatchupErr.value = e?.response?.data?.message || e?.message || t('teamBuilder.metaMatchup.loadError')
  } finally {
    if (request === matchupRequest) vgcMatchupLoading.value = false
  }
}

// ═══════════════════════════════════════════════════
//  資料載入
// ═══════════════════════════════════════════════════
const allPokemon = ref([])
const allMoves = ref([])
const allItems = ref([])
const dataLoading = ref(true)
const pokemonTypesCache = ref(new Map())
const pokemonTypesInflight = new Set()

onMounted(async () => {
  try {
    const [pokRes, movRes, itmRes] = await Promise.all([
      pokemonRosterApi.getPokemonList(),
      moveRosterApi.getMoves(),
      itemRosterApi.getItems(),
    ])
    allPokemon.value = pokRes.data || []
    allMoves.value = movRes.data || []
    allItems.value = itmRes.data || []

    await refreshMemberData(allPokemon.value)

    await Promise.all(
      teamMembers.map(async (member) => {
        if (!member.pokemon) return
        try {
          const movRes = await pokemonRosterApi.getPokemonMoves(member.pokemon.apiName)
          member._learnableMoves = Array.isArray(movRes.data) ? movRes.data : []
        } catch (e) {
          member._learnableMoves = []
          console.error('補齊隊伍成員招式失敗', e)
        }
        await syncMemberAbilities(member)
      }),
    )
    await loadVgcMatchupData()
  } catch (e) {
    console.error('TeamBuilder 資料載入失敗', e)
  } finally {
    dataLoading.value = false
  }
  if (route.name === 'team-builder' && route.query.restore === 'showdown' && Object.keys(route.query).length === 1) {
    router.replace({ path: route.path, hash: route.hash })
    if (standalone.value && !filledCount.value && allPokemon.value.length) openImport(true)
  }
  await applyAddFromQuery()
  if (route.query.checkup && filledCount.value) {
    checkupMode.value = normalizeBattleMode(route.query.checkup, battleMode.value)
    checkupOpen.value = true
    const query = { ...route.query }
    delete query.checkup
    router.replace({ query })
  }
  const planned = teamMembers.findIndex(m => m.pokemon?.apiName === route.query.member)
  if (route.query.plan && route.query.member && planned >= 0) activeSlot.value = planned
})

// ═══════════════════════════════════════════════════
//  編輯狀態
// ═══════════════════════════════════════════════════
const activeSlot = ref(0)
const active = computed(() => teamMembers[activeSlot.value])

const megaCandidatesByDex = computed(() => buildMegaCandidatesByDex(allPokemon.value))

function resolveEffectivePokemon(member) {
  return resolveEffectivePokemonRule(member, megaCandidatesByDex.value)
}

const effectivePokemonBySlot = computed(() =>
  teamMembers.map((member) => resolveEffectivePokemon(member)),
)
const abilitySyncRequestIds = new WeakMap()

function isMemberMegaEvolved(member) {
  const base = member?.pokemon
  const effective = resolveEffectivePokemon(member)
  return Boolean(base && effective && !isMegaPokemon(base) && isMegaPokemon(effective))
}

function syncSelectedAbility(member, abilities, preferredAbility) {
  const preferredName = String(preferredAbility?.name || '')
  const matching = abilities.find((ability) => ability.name === preferredName)
  member.ability = matching || (abilities.length === 1 ? abilities[0] : null)
}

async function syncMemberAbilities(member) {
  if (!member?.pokemon) return
  const effective = resolveEffectivePokemon(member)
  const requestId = (abilitySyncRequestIds.get(member) || 0) + 1
  abilitySyncRequestIds.set(member, requestId)
  const megaEvolved = isMemberMegaEvolved(member)

  try {
    const res = await pokemonRosterApi.getPokemonAbilities(effective.apiName)
    if (abilitySyncRequestIds.get(member) !== requestId) return

    const abilities = Array.isArray(res.data) ? res.data : []
    member._availableAbilities = abilities
    if (megaEvolved) {
      member.ability = abilities[0] || null
      return
    }

    syncSelectedAbility(member, abilities, member.baseAbility || member.ability)
    member.baseAbility = null
  } catch (e) {
    if (abilitySyncRequestIds.get(member) !== requestId) return
    member._availableAbilities = []
    member.ability = null
    console.error('補齊隊伍成員特性失敗', e)
  }
}

async function ensurePokemonTypesLoaded(apiName) {
  const key = String(apiName || '').toLowerCase()
  if (!key || pokemonTypesCache.value.has(key) || pokemonTypesInflight.has(key)) return
  pokemonTypesInflight.add(key)
  try {
    const res = await pokemonRosterApi.getPokemonTypes(apiName)
    pokemonTypesCache.value.set(key, resolveTypesFromPayload(res?.data))
  } catch {
    pokemonTypesCache.value.set(key, [])
  } finally {
    pokemonTypesInflight.delete(key)
  }
}

watch(
  effectivePokemonBySlot,
  (rows) => {
    const apiNames = rows
      .map((p) => String(p?.apiName || '').trim())
      .filter(Boolean)
    if (!apiNames.length) return
    apiNames.forEach((apiName) => {
      void ensurePokemonTypesLoaded(apiName)
    })
  },
  { immediate: true, deep: true },
)

function resolvedTypesForSlot(idx) {
  const member = teamMembers[idx]
  const effective = effectivePokemonBySlot.value[idx]
  const apiKey = String(effective?.apiName || '').toLowerCase()
  if (apiKey && pokemonTypesCache.value.has(apiKey)) {
    const cached = pokemonTypesCache.value.get(apiKey) || []
    if (cached.length) return cached
  }
  const fromEffective = resolveTypesFromPayload(effective)
  if (fromEffective.length) return fromEffective
  const fallback = Array.isArray(member?.types) ? member.types : []
  return fallback.map((x) => String(x || '').toLowerCase()).filter(Boolean)
}

const resolvedTypesBySlot = computed(() =>
  teamMembers.map((_, idx) => resolvedTypesForSlot(idx)),
)
const activeEffectivePokemon = computed(() => effectivePokemonBySlot.value[activeSlot.value] || active.value?.pokemon || null)
const activeResolvedTypes = computed(() => resolvedTypesBySlot.value[activeSlot.value] || [])
const activeBasePokemon = computed(() => active.value?.pokemon || null)
const activeIsMegaEvolved = computed(() => isMemberMegaEvolved(active.value))

const activeVgcSpeciesId = computed(() => {
  const p = activeEffectivePokemon.value
  return p ? limitlessSpeciesIdFromPokemon(p) : ''
})

const vgcTeamBring = computed(() => {
  const rows = rankedSource ? vgcTeamMeta.value?.speciesRankings : vgcTeamMeta.value?.speciesBring
  if (!Array.isArray(rows) || !rows.length) return null
  const target = (activeVgcSpeciesId.value || '').toLowerCase()
  if (!target) return null
  const hit = rows.find((r) => (r.speciesId || '').toLowerCase() === target)
  return hit ?? null
})

const vgcTeamTopMoves = computed(() => {
  const m = vgcTeamMeta.value?.speciesMoves
  if (!Array.isArray(m)) return []
  const ok = m.filter((row) => vgcTeamMoveLabel(row.moveName))
  return ok.slice(0, 5)
})

const vgcTeamTopItems = computed(() => {
  const m = vgcTeamMeta.value?.speciesItems
  if (!Array.isArray(m)) return []
  const ok = m.filter((row) => vgcTeamItemLabel(row.itemLabel))
  return ok.slice(0, 4)
})

const vgcMoveLookup = computed(() => buildMoveLookupMap(allMoves.value))
const vgcItemLookup = computed(() => buildItemLookupMap(allItems.value))

function vgcTeamMoveLabel(moveName) {
  void locale.value
  return localizedMoveLabelFromMeta(moveName, vgcMoveLookup.value)
}

function vgcTeamItemLabel(itemLabel) {
  void locale.value
  const raw = (itemLabel || '').trim()
  if (raw === 'NONE') return t('pokemonDetail.vgcMeta.itemNone')
  return localizedItemLabelFromMeta(raw, vgcItemLookup.value)
}

watch(battleMode, () => {
  if (rankedSource) loadVgcMatchupData()
})

watch(
  [activeVgcSpeciesId, battleMode],
  ([speciesId, mode]) => {
    if (vgcTeamMetaDebounce) {
      clearTimeout(vgcTeamMetaDebounce)
      vgcTeamMetaDebounce = null
    }
    const id = (vgcTeamMetaReqId += 1)
    if (!speciesId) {
      vgcTeamMeta.value = null
      vgcTeamMetaErr.value = ''
      vgcTeamMetaLoading.value = false
      return
    }
    vgcTeamMetaLoading.value = true
    vgcTeamMetaErr.value = ''
    vgcTeamMeta.value = null
    vgcTeamMetaDebounce = setTimeout(async () => {
      vgcTeamMetaDebounce = null
      try {
        const data = rankedSource
          ? await fetchVgcTeamMeta({ battleMode: mode, speciesId, compact: true })
          : await fetchVgcTeamMeta({ format: VGC_FORMAT, speciesId, compact: true })
        if (id !== vgcTeamMetaReqId) return
        vgcTeamMeta.value = data
      } catch (e) {
        if (id !== vgcTeamMetaReqId) return
        vgcTeamMeta.value = null
        console.error('Failed to load teamBuilder data', e?.response?.status)
        vgcTeamMetaErr.value = t('teamBuilder.vgcMeta.loadError')
      } finally {
        if (id === vgcTeamMetaReqId) vgcTeamMetaLoading.value = false
      }
    }, 300)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (vgcTeamMetaDebounce) {
    clearTimeout(vgcTeamMetaDebounce)
    vgcTeamMetaDebounce = null
  }
})

// ═══════════════════════════════════════════════════
//  寶可夢搜尋 / 選擇
// ═══════════════════════════════════════════════════
const pokemonPickerOpen = ref(false)

const nonMegaPokemon = computed(() =>
  allPokemon.value.filter(p => !p.mega)
)

function pokemonDisabledReason(p) {
  const slot = inTeamSlot(p)
  return slot < 0 ? '' : t('teamBuilder.inTeamSlot', { n: slot + 1 })
}

// ═══════════════════════════════════════════════════
//  同一隊不可重複（官方規則以全國圖鑑編號判定，地區形態也算同一種）
// ═══════════════════════════════════════════════════

/** 除了正在編輯的那一格以外，各種族在哪一格 */
const otherSlotBySpecies = computed(() => {
  const map = new Map()
  teamMembers.forEach((m, i) => {
    if (!m.pokemon || i === activeSlot.value) return
    const key = speciesKey(m.pokemon)
    if (!map.has(key)) map.set(key, i)
  })
  return map
})

function inTeamSlot(p) {
  const idx = otherSlotBySpecies.value.get(speciesKey(p))
  return idx === undefined ? -1 : idx
}

/** 既有隊伍（例如舊版存下來的）若已有重複，列出重複的格數 */
const duplicateSlotGroups = computed(() => {
  const groups = new Map()
  teamMembers.forEach((m, i) => {
    if (!m.pokemon) return
    const key = speciesKey(m.pokemon)
    groups.set(key, [...(groups.get(key) || []), i + 1])
  })
  return [...groups.values()].filter((slots) => slots.length > 1)
})

// ═══════════════════════════════════════════════════
//  可復原的操作（移除隊員、匯入隊伍）
// ═══════════════════════════════════════════════════
const UNDO_MS = 6000
const undoToast = ref(null) // { message, restore }
let undoTimer = null

function showUndo(message, restore) {
  clearTimeout(undoTimer)
  undoToast.value = { message, restore }
  resumeUndo()
}

function dismissUndo() {
  clearTimeout(undoTimer)
  undoToast.value = null
}

// 滑鼠移上或鍵盤聚焦時暫停倒數，避免使用者還在讀就消失
function pauseUndo() {
  clearTimeout(undoTimer)
}

function resumeUndo() {
  if (!undoToast.value || document.hidden) return
  clearTimeout(undoTimer)
  undoTimer = setTimeout(dismissUndo, UNDO_MS)
}

function runUndo() {
  const toast = undoToast.value
  if (!toast) return
  toast.restore?.()
  dismissUndo()
}

function onVisibilityChange() {
  if (document.hidden) pauseUndo()
  else resumeUndo()
}
onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  clearTimeout(undoTimer)
  screenshotOpen.value = false
  importOpen.value = false
})

function removeMember(idx) {
  const member = teamMembers[idx]
  if (!member?.pokemon) return
  const name = pokemonDisplayName(effectivePokemonBySlot.value[idx] || member.pokemon)
  const snapshot = snapshotMember(member)
  clearSlot(idx)
  showUndo(t('teamBuilder.removedMember', { name }), () => {
    // 若原本那格已被填上別隻，就放回第一個空位
    const target = teamMembers[idx].pokemon ? teamMembers.findIndex((m) => !m.pokemon) : idx
    if (target < 0) return
    restoreSlot(target, snapshot)
    activeSlot.value = target
  })
}

// ═══════════════════════════════════════════════════
//  育成論：把目前這隻存起來，或套用存好的配置
// ═══════════════════════════════════════════════════
const { savedSets, latestFor } = useSavedSets()
const { isLoggedIn } = useAuth()
const saveTeamOpen = ref(false)
const saveSetOpen = ref(false)
const setPickerOpen = ref(false)

/** 套用後補齊招式清單與特性清單（和從瀏覽器還原隊伍時一樣） */
async function hydrateMember(member) {
  if (!member?.pokemon) return
  try {
    const movRes = await pokemonRosterApi.getPokemonMoves(member.pokemon.apiName)
    member._learnableMoves = Array.isArray(movRes.data) ? movRes.data : []
  } catch (e) {
    member._learnableMoves = []
    console.error('補齊隊伍成員招式失敗', e)
  }
  await syncMemberAbilities(member)
}

function savedMember(set) {
  const fresh = allPokemon.value.find((p) => p.apiName === set.member.pokemon.apiName)
  const data = JSON.parse(JSON.stringify(set.member))
  if (fresh) data.pokemon = { ...data.pokemon, ...fresh }
  return data
}

async function pickSavedSet(set) {
  if (inTeamSlot(set.member.pokemon) >= 0) return
  setPickerOpen.value = false
  const idx = activeSlot.value
  const before = snapshotMember(teamMembers[idx])
  const hadPokemon = Boolean(before.pokemon)
  markTeamSource('saved_set')
  restoreSlot(idx, savedMember(set))
  await hydrateMember(teamMembers[idx])
  const name = set.name || pokemonDisplayName(set.member.pokemon)
  showUndo(t('savedSets.applied', { name, slot: idx + 1 }), () => {
    if (hadPokemon) restoreSlot(idx, before)
    else clearSlot(idx)
  })
}

function onSetSaved({ title }) {
  showUndo(t('savedSets.saved', { name: title }))
}

// ═══════════════════════════════════════════════════
//  從隊伍畫面截圖讀自己的隊伍
// ═══════════════════════════════════════════════════
const screenshotOpen = ref(false)
const screenshotApplying = ref(false)
let screenshotStamp
function openScreenshot() {
  screenshotStamp = replacement.capture()
  screenshotOpen.value = true
}

async function screenshotMember({ pokemon, details: d }) {
  const member = { ...emptyMember(), pokemon }
  try {
    const res = await pokemonRosterApi.getPokemonTypes(pokemon.apiName)
    member.types = resolveTypesFromPayload(res?.data)
  } catch {
    member.types = []
  }
  await hydrateMember(member)
  // 和手動選一樣，預設第一個特性
  if (!member.ability && member._availableAbilities?.length) member.ability = member._availableAbilities[0]
  if (!d) return member
  if (d.ability) {
    const ability = member._availableAbilities?.find((a) => a.name === d.ability.name) || d.ability
    member.ability = ability
    member.baseAbility = ability
  }
  if (d.statPoints) member.statPoints = { ...member.statPoints, ...d.statPoints }
  if (d.nature) member.nature = d.nature
  const moves = (d.moves || []).filter(Boolean)
  if (moves.length) member.moves = [...moves, null, null, null, null].slice(0, 4)
  if (d.item) {
    member.heldItem = d.item
    // 超級石會換特性清單，和匯入 Showdown 一樣重新同步
    await syncMemberAbilities(member)
  }
  return member
}

async function confirmScreenshot({ slots, useSets }) {
  if (!screenshotOpen.value || screenshotApplying.value) return
  screenshotApplying.value = true
  try {
    const before = screenshotStamp
    let fromSets = 0
    const members = await Promise.all(teamMembers.map(async (_, i) => {
      const slot = slots[i]
      if (!slot?.pokemon) return emptyMember()
      const set = !slot.details && useSets && latestFor(slot.pokemon)
      if (!set) return screenshotMember(slot)
      fromSets++
      const member = { ...emptyMember(), ...savedMember(set) }
      await hydrateMember(member)
      return member
    }))
    if (!screenshotOpen.value || before !== screenshotStamp) return
    const result = replacement.importMembers(before, members)
    if (result.error) {
      showUndo(t(result.error === 'save' ? 'starter.saveError' : 'starter.stale'))
      return
    }
    markTeamSource('screenshot')
    completionSource('import')
    activeSlot.value = 0
    screenshotOpen.value = false
    showUndo(t('screenshotTeam.applied', { n: slots.filter(Boolean).length, sets: fromSets }), () => {
      const { error } = result.undo()
      if (error) nextTick(() => showUndo(t(error === 'save' ? 'starter.saveError' : 'starter.stale')))
    })
  } catch {
    showUndo(t('screenshotTeam.failed'))
  } finally {
    screenshotApplying.value = false
  }
}

// ═══════════════════════════════════════════════════
//  匯入 Showdown
// ═══════════════════════════════════════════════════
const importOpen = ref(false)
const { standalone } = useAppInstall()
const recovering = ref(false)
let importStamp
const importText = ref('')
const importing = ref(false)
const importWarnings = ref([]) // 匯入完成後需要使用者確認的事項
const importError = ref('')
const IMPORT_PLACEHOLDER = 'Pikachu @ Light Ball\nAbility: Static\nEVs: 2 HP / 32 SpA / 32 Spe\nModest Nature\n- Thunderbolt\n- Volt Switch'

const filledCount = computed(() => teamMembers.filter((m) => m.pokemon).length)

/** 即時預覽：只做不需要打 API 的比對（種族、道具、性格） */
const importPreview = computed(() => {
  const entries = parseShowdownPaste(importText.value)
  const rows = []
  const seen = new Set()
  entries.forEach((entry, i) => {
    const pokemon = findSpecies(allPokemon.value, entry.species)
    const notes = []
    let ok = Boolean(pokemon)
    if (!pokemon) {
      notes.push(t('teamBuilder.import.unknownSpecies', { name: entry.species }))
    } else if (seen.has(speciesKey(pokemon))) {
      ok = false
      notes.push(t('teamBuilder.import.duplicateSpecies', { name: localizedName(pokemon) }))
    }
    if (ok && i >= MAX_TEAM_SIZE) ok = false
    const item = entry.item ? findByName(allItems.value, entry.item) : null
    if (ok && entry.item && !item) notes.push(t('teamBuilder.import.unknownItem', { name: entry.item }))
    const natureOk = !entry.nature || Boolean(NATURE_DEFS[entry.nature])
    if (ok && !natureOk) notes.push(t('teamBuilder.import.unknownNature', { name: entry.nature }))
    if (pokemon && ok) seen.add(speciesKey(pokemon))
    rows.push({ entry, pokemon, item, natureOk, ok, notes })
  })
  const importable = rows.filter((r) => r.ok).slice(0, MAX_TEAM_SIZE)
  return { rows, importable, tooMany: rows.filter((r) => r.pokemon).length > MAX_TEAM_SIZE }
})

function openImport(recover = false) {
  recovering.value = recover
  importStamp = replacement.capture()
  importText.value = ''
  importWarnings.value = []
  importError.value = ''
  importOpen.value = true
}

function closeImport() {
  if (importing.value) return
  importOpen.value = false
}

async function buildImportedMember(row) {
  const { entry, pokemon, item, natureOk } = row
  const name = localizedName(pokemon)
  const warnings = []
  const [typesRes, movesRes, abilitiesRes] = await Promise.allSettled([
    pokemonRosterApi.getPokemonTypes(pokemon.apiName),
    pokemonRosterApi.getPokemonMoves(pokemon.apiName),
    pokemonRosterApi.getPokemonAbilities(pokemon.apiName),
  ])
  const learnable = movesRes.status === 'fulfilled' && Array.isArray(movesRes.value.data) ? movesRes.value.data : []
  const abilities =
    abilitiesRes.status === 'fulfilled' && Array.isArray(abilitiesRes.value.data) ? abilitiesRes.value.data : []

  const moves = []
  for (const moveName of entry.moves.slice(0, 4)) {
    const move = findByName(learnable, moveName)
    if (move && !moves.some((m) => m.name === move.name)) moves.push(move)
    else if (!move) warnings.push(t('teamBuilder.import.unknownMove', { name, move: moveName }))
  }

  let ability = entry.ability ? findByName(abilities, entry.ability) : null
  if (!ability && abilities.length === 1) ability = abilities[0]
  if (!ability && entry.ability) warnings.push(t('teamBuilder.import.unknownAbility', { name, ability: entry.ability }))

  const { points, converted } = evsToStatPoints(entry.evs)
  if (converted) warnings.push(t('teamBuilder.import.evConverted', { name }))

  return {
    member: {
      ...emptyMember(),
      pokemon,
      types: typesRes.status === 'fulfilled' ? resolveTypesFromPayload(typesRes.value.data) : [],
      ability,
      baseAbility: ability,
      _availableAbilities: abilities,
      _learnableMoves: learnable,
      statPoints: points,
      nature: natureOk && entry.nature ? entry.nature : 'serious',
      moves: [...moves, null, null, null, null].slice(0, 4),
      heldItem: item || null,
    },
    warnings,
  }
}

async function confirmImport() {
  const rows = importPreview.value.importable
  if (!rows.length || importing.value) return
  importing.value = true
  importError.value = ''
  try {
    // 先全部準備好再一次寫入，避免匯入到一半失敗留下半套隊伍
    const built = await Promise.all(rows.map(buildImportedMember))
    const members = teamMembers.map((_, i) => built[i]?.member || emptyMember())
    // 有帶超級石時，特性要依超級進化後的形態重新同步
    await Promise.all(members.map(m => m.pokemon && m.heldItem ? syncMemberAbilities(m) : null))
    if (!importOpen.value) return
    const result = replacement.importMembers(importStamp, members, { emptyOnly: recovering.value })
    if (result.error) {
      importError.value = t(result.error === 'save' ? 'starter.saveError' : 'starter.stale')
      return
    }
    markTeamSource('showdown_import')
    completionSource('import')
    activeSlot.value = 0
    showUndo(t('teamBuilder.import.imported', { count: built.length }), () => {
      const { error } = result.undo()
      if (error) nextTick(() => showUndo(t(error === 'save' ? 'starter.saveError' : 'starter.stale')))
    })
    const warnings = built.flatMap((b) => b.warnings)
    importWarnings.value = warnings
    if (!warnings.length) importOpen.value = false
  } catch (e) {
    console.error('匯入 Showdown 失敗', e)
    importError.value = t('teamBuilder.import.failed')
  } finally {
    importing.value = false
  }
}

function onPickerKeydown(e) {
  if (e.key !== 'Escape') return
  if (importOpen.value) closeImport()
  else if (movePickerSlot.value >= 0) movePickerSlot.value = -1
  else if (itemPickerOpen.value) itemPickerOpen.value = false
}

// ═══════════════════════════════════════════════════
//  選擇器鍵盤操作與焦點（招式／道具共用；同時只會開一個）
//  搜尋框維持焦點，↑↓ 移動目前項目、Enter 選取（combobox + listbox 模式）
// ═══════════════════════════════════════════════════
const pickerActiveIndex = ref(0)
const pickerSearchEl = ref(null)
let focusBeforePicker = null

function pickerOptionId(i) {
  return `picker-option-${i}`
}

function onPickerSearchKeydown(e, list, select) {
  const n = list.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!n) return
    const step = e.key === 'ArrowDown' ? 1 : -1
    pickerActiveIndex.value = (pickerActiveIndex.value + step + n) % n
    nextTick(() => {
      document.getElementById(pickerOptionId(pickerActiveIndex.value))?.scrollIntoView({ block: 'nearest' })
    })
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const item = list[pickerActiveIndex.value]
    if (item) select(item)
  }
}

/** Tab 只在彈窗內循環，避免焦點跑到背後的頁面 */
function trapFocus(e) {
  if (e.key !== 'Tab') return
  const focusables = [
    ...e.currentTarget.querySelectorAll('button:not([disabled]), input, textarea, select, [tabindex="0"]'),
  ].filter((el) => el.offsetParent !== null)
  if (!focusables.length) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (e.shiftKey && (document.activeElement === first || !focusables.includes(document.activeElement))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function onPickerOpened() {
  focusBeforePicker = document.activeElement
  pickerActiveIndex.value = 0
  nextTick(() => {
    // Leave the transfer instructions visible until the user is ready to paste.
    if (importOpen.value && recovering.value) document.getElementById('import-title')?.focus()
    else pickerSearchEl.value?.focus()
  })
}

function onPickerClosed() {
  const el = focusBeforePicker
  focusBeforePicker = null
  // 關閉後焦點回到原本的按鈕，鍵盤使用者不會被丟回頁首
  nextTick(() => {
    if (el && el !== document.body && document.contains(el)) {
      el.focus()
      return
    }
    // 「選擇寶可夢」按鈕在選完後會被編輯區取代，改聚焦同位置的「更換」按鈕
    if (el?.classList?.contains('btn-add-pokemon')) {
      document.querySelector('.editor-panel .btn-change-pokemon')?.focus({ preventScroll: true })
    }
  })
}


// ═══════════════════════════════════════════════════
//  完成度：每位隊員還缺什麼
// ═══════════════════════════════════════════════════
function memberMissing(m) {
  if (!m?.pokemon) return []
  const out = []
  const moveCount = (m.moves || []).filter(Boolean).length
  if (moveCount < 4) out.push(t('teamBuilder.missing.moves', { count: moveCount }))
  if (!m.ability) out.push(t('teamBuilder.missing.ability'))
  if (!m.heldItem) out.push(t('teamBuilder.missing.item'))
  const used = STAT_KEYS.reduce((sum, k) => sum + (m.statPoints?.[k] || 0), 0)
  if (TOTAL_EV - used > 0) out.push(t('teamBuilder.missing.points', { count: TOTAL_EV - used }))
  return out
}

const missingBySlot = computed(() => teamMembers.map(memberMissing))
const incompleteCount = computed(() => missingBySlot.value.filter((list) => list.length).length)

/** 摘要列點擊：展開對應分析並捲到分析區 */
function openSynergy(section) {
  synergyOpen.value = { ...synergyOpen.value, [section]: true }
  nextTick(() => {
    document.getElementById(`synergy-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}
onMounted(() => window.addEventListener('keydown', onPickerKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onPickerKeydown))

/**
 * 工具互通：從圖鑑、環境統計或全站搜尋帶入的寶可夢（?add=）放進第一個空位。
 * 處理完就把參數從網址拿掉，重新整理時不會重複加入。
 */
async function applyAddFromQuery() {
  const apiName = queryString(route.query.add)
  if (!apiName) return
  const query = { ...route.query }
  delete query.add
  router.replace({ query })

  const p = resolveBaseForm(allPokemon.value, findPokemonByApiName(allPokemon.value, apiName))
  if (!p) return
  const name = pokemonDisplayName(p)
  const key = speciesKey(p)
  const existing = teamMembers.findIndex((m) => m.pokemon && speciesKey(m.pokemon) === key)
  if (existing >= 0) {
    activeSlot.value = existing
    showUndo(t('teamBuilder.quickAdd.duplicate', { name }))
    return
  }
  const empty = teamMembers.findIndex((m) => !m.pokemon)
  if (empty < 0) {
    showUndo(t('teamBuilder.quickAdd.full', { name }))
    return
  }
  activeSlot.value = empty
  await selectPokemon(p)
  showUndo(t('teamBuilder.quickAdd.added', { name, slot: empty + 1 }), () => clearSlot(empty))
}

watch(
  () => route.query.add,
  (value) => { if (value && !dataLoading.value) applyAddFromQuery() },
)

function chooseSlot(idx) {
  activeSlot.value = idx
  if (!dataLoading.value && !teamMembers[idx].pokemon) pokemonPickerOpen.value = true
}

const TeamGeneration = defineAsyncComponent(() => import('../components/TeamGeneration.vue'))
const StarterTeamCards = defineAsyncComponent(() => import('../components/StarterTeamCards.vue'))
const completionSource = useBuilderJourney(teamMembers, teamFormat, dataLoading, allPokemon, allItems, importing, screenshotApplying)
const canGenerate = computed(() => generationEnabled(locale.value))
const canStart = computed(() => starterEnabled(locale.value))
const previewTrigger = ref(null)
const generatorOpen = ref(false)
const starterOpen = ref(false)
const starterLink = ref(false)
const invitedStarter = ref('')
const appliedStarter = shallowRef(null)
const previewStamp = shallowRef(null)
const replacement = useDraftReplacement((i, member) => {
  const current = teamMembers[i]
  abilitySyncRequestIds.set(current, (abilitySyncRequestIds.get(current) || 0) + 1)
  if (!member.pokemon) return
  const display = resolveEffectivePokemon(member)
  const types = resolveTypesFromPayload(display)
  if (types.length) pokemonTypesCache.value.set(display.apiName.toLowerCase(), types)
})
const editedStarter = computed(() => appliedStarter.value && !replacement.matches(appliedStarter.value.applied))
const previewStale = computed(() => !replacement.matches(previewStamp.value))

function startPreview(kind) {
  // Direct links and pointer activation may leave focus on the page body.
  if (document.activeElement === document.body) previewTrigger.value?.$el?.focus({ preventScroll: true })
  previewStamp.value = replacement.capture()
  if (kind === 'generate') generatorOpen.value = true
  else {
    starterLink.value = false
    starterOpen.value = true
  }
}

// A link is only an invitation to preview. Never take a team or format from
// its query string, or continue through a pending import.
watch([() => route.query.starter, dataLoading], ([value, busy]) => {
  if (busy || value == null) return
  const query = { ...route.query }
  delete query.starter
  router.replace({ query })
  const rain = value === 'rain' && rainPreviewEnabled(locale.value)
  if ((!rain && value !== '1') || !canStart.value || query.add || query.checkup) return
  if (filledCount.value) {
    if (rain) showUndo(t('starter.rainNeedsEmpty'))
    return
  }
  invitedStarter.value = rain ? 'rain' : ''
  if (teamFormat.value === 'singles') starterLink.value = true
  else startPreview('starter')
}, { immediate: true })

function reportReplacementError(error, source, format, action = 'apply') {
  trackEvent('builder_issue', { battle_format: format, source, action, status: error === 'stale' ? 'stale' : 'save' })
  showUndo(t(error === 'stale' ? 'starter.stale' : 'starter.saveError'))
}

function applyGeneration({ before, format, members }) {
  if (!generatorOpen.value || !canGenerate.value) return
  generatorOpen.value = false
  if (previewStamp.value.key !== before) return reportReplacementError('stale', 'generated', format)
  const result = replacement.replace(previewStamp.value, members, format)
  if (result.error) return reportReplacementError(result.error, 'generated', format)
  appliedStarter.value = null
  completionSource('generated')
  trackEvent('team_gen_apply', { battle_format: format })
  showUndo(t('generation.applied'), () => {
    const { error } = result.undo()
    if (error) nextTick(() => reportReplacementError(error, 'generated', format, 'undo'))
    else trackEvent('team_gen_undo', { battle_format: format })
  })
}

function applyStarter({ id, members }) {
  if (!starterOpen.value || !canStart.value || appliedStarter.value) return
  starterOpen.value = false
  invitedStarter.value = ''
  const previousSlot = activeSlot.value
  const result = replacement.replace(previewStamp.value, members, 'doubles', { starter: true })
  if (result.error) return reportReplacementError(result.error, 'starter', 'doubles')
  dismissUndo()
  markTeamSource('starter')
  completionSource('starter')
  activeSlot.value = 0
  appliedStarter.value = { ...result, id, previousSlot }
  trackEvent('starter_apply', { battle_format: 'doubles', source: id })
}

function undoStarter() {
  const { id, previousSlot, undo } = appliedStarter.value
  const { error } = undo()
  if (error) return reportReplacementError(error, 'starter', 'doubles', 'undo')
  appliedStarter.value = null
  activeSlot.value = previousSlot
  trackEvent('starter_undo', { battle_format: 'doubles', source: id })
  showUndo(t('starter.restored'))
}

watch(filledCount, count => {
  if (!count) appliedStarter.value = null
  else { starterLink.value = false; invitedStarter.value = '' }
})

const checkupOpen = ref(false)
const checkupMembers = computed(() => teamMembers.map((m, slotIdx) => ({
  ...m, slotIdx, types:resolvedTypesBySlot.value[slotIdx], display:effectivePokemonBySlot.value[slotIdx],
})).filter(m => m.pokemon))

async function applyPartner({ slot, pokemon, previous, build }) {
  const member = teamMembers[slot]
  if (!member || member.pokemon?.apiName !== previous ||
    teamMembers.some(m => m.pokemon && speciesKey(m.pokemon) === speciesKey(pokemon))) return
  const before = snapshotMember(member)
  checkupOpen.value = false
  activeSlot.value = slot
  editTab.value = 'stats'
  await selectPokemon(pokemon)
  if (member.pokemon?.apiName !== pokemon.apiName) return
  // Only import matches from the current roster. Usage labels alone are not
  // evidence that a move/ability is legal for this form.
  let partial = false
  if (build) {
    const match = (list, entry) => list.find(x => x.name && x.name === entry?.name)
    const moves = build.moves.map(m => match(member._learnableMoves, m)).filter(Boolean)
    const ability = match(member._availableAbilities, build.ability)
    const item = match(allItems.value, build.heldItem)
    partial = moves.length !== build.moves.length || (build.ability && !ability) || (build.heldItem && !item)
    member.statPoints = { ...build.statPoints }
    member.nature = build.nature
    member.moves = [...moves,null,null,null,null].slice(0,4)
    if (ability) member.ability = ability
    if (item) member.heldItem = item
  }
  showUndo(t(partial ? 'duel.skipped' : 'teamBuilder.quickAdd.added', { name:pokemonDisplayName(pokemon), slot:slot + 1 }), () => {
    if (member.pokemon?.apiName === pokemon.apiName) restoreSlot(slot, before)
  })
}

async function selectPokemon(p) {
  // 已在其他格的同種寶可夢不能再選（清單上也已標示為不可選）
  if (inTeamSlot(p) >= 0) return
  const member = teamMembers[activeSlot.value]
  member.pokemon = p
  member.types = resolveTypesFromPayload(p)
  member._learnableMoves = []
  member.statPoints = { hp:0, attack:0, defense:0, specialAttack:0, specialDefense:0, speed:0 }
  member.nature = 'serious'
  member.moves = [null, null, null, null]
  member.heldItem = null
  member.ability = null
  member.baseAbility = null
  member._availableAbilities = []
  pokemonPickerOpen.value = false

  const [typesRes, movesRes, abilitiesRes] = await Promise.allSettled([
    pokemonRosterApi.getPokemonTypes(p.apiName),
    pokemonRosterApi.getPokemonMoves(p.apiName),
    pokemonRosterApi.getPokemonAbilities(p.apiName),
  ])

  if (member.pokemon?.apiName !== p.apiName) return
  if (typesRes.status === 'fulfilled') {
    const td = typesRes.value.data
    const types = resolveTypesFromPayload(td)
    member.types = types
    if (p.apiName) {
      pokemonTypesCache.value.set(String(p.apiName).toLowerCase(), types)
    }
  } else {
    member.types = resolveTypesFromPayload(p)
    console.error('載入屬性失敗', typesRes.reason)
  }

  if (movesRes.status === 'fulfilled') {
    const md = movesRes.value.data
    member._learnableMoves = Array.isArray(md) ? md : []
  } else {
    member._learnableMoves = []
    console.error('載入招式失敗', movesRes.reason)
  }

  if (abilitiesRes.status === 'fulfilled') {
    const ad = abilitiesRes.value.data
    member._availableAbilities = Array.isArray(ad) ? ad : []
    // 預設選第一個特性，避免新隊員沒有特性；使用者隨時可以改
    if (member._availableAbilities.length) {
      member.ability = member._availableAbilities[0]
    }
  } else {
    member._availableAbilities = []
    console.error('載入特性失敗', abilitiesRes.reason)
  }
}

// ═══════════════════════════════════════════════════
//  能力值
// ═══════════════════════════════════════════════════
const activeBaseTotal = computed(() => {
  const p = activeEffectivePokemon.value || active.value.pokemon
  if (!p) return 0
  return STAT_KEYS.reduce((sum, key) => sum + Number(p[key] ?? 0), 0)
})

const remainingPoints = computed(() => {
  const pts = active.value.statPoints
  const used = STAT_KEYS.reduce((s, k) => s + (pts[k] || 0), 0)
  return TOTAL_EV - used
})

function applyCommonSpread(points) {
  const member = active.value
  const previous = member.statPoints
  member.statPoints = { ...points }
  const applied = member.statPoints
  const name = pokemonDisplayName(activeEffectivePokemon.value)
  showUndo(t('teamBuilder.spreads.applied', { name }), () => {
    if (member.statPoints === applied) member.statPoints = previous
  })
}

function adjustStatPoint(key, delta) {
  const pts = active.value.statPoints
  const cur = pts[key] || 0
  if (delta > 0) {
    if (remainingPoints.value <= 0 || cur >= MAX_PER) return
    pts[key] = cur + 1
  } else if (delta < 0) {
    if (cur <= 0) return
    pts[key] = cur - 1
  }
}

function maxStatPoint(key) {
  const pts = active.value.statPoints
  const cur = pts[key] || 0
  const add = Math.min(MAX_PER - cur, remainingPoints.value)
  if (add > 0) pts[key] = cur + add
}

function clearStatPoint(key) {
  active.value.statPoints[key] = 0
}

function natureTrendForStat(natureId, statKey) {
  if (statKey === 'hp') return 'neutral'
  const mult = NATURE_DEFS[natureId]?.mult?.[statKey]
  if (mult == null) return 'neutral'
  if (mult > 1) return 'up'
  if (mult < 1) return 'down'
  return 'neutral'
}

const statRows = computed(() => {
  const p = activeEffectivePokemon.value
  if (!p) return []
  const pts = active.value.statPoints
  const nature = active.value.nature

  return STAT_KEYS.map(key => {
    const base = Number(p[key] ?? 0)
    const actual = calcStat(p, key, pts, nature)
    const maxStat = 260
    const barPct = Math.min((actual / maxStat) * 100, 100)
    return {
      key,
      label: t('pokemon.stats.' + key),
      base,
      actual,
      barPct,
      color: STAT_COLORS[key],
      natureTrend: natureTrendForStat(nature, key),
    }
  })
})

// ═══════════════════════════════════════════════════
//  性格
// ═══════════════════════════════════════════════════
const natureExpanded = ref(false)

const currentNatureLabelZh = computed(() => {
  return t('pokemon.natures.' + active.value.nature)
})

const natureEffectSummary = computed(() => {
  const id = active.value.nature
  const def = NATURE_DEFS[id]
  if (!def) return ''
  const mult = def.mult || {}
  const keys = Object.keys(mult)
  const name = t('pokemon.natures.' + id)
  if (!keys.length) {
    return t('pokemon.natureNeutral', { name })
  }
  const upKeys = keys.filter((k) => mult[k] > 1)
  const downKeys = keys.filter((k) => mult[k] < 1)
  const upStr = upKeys.map((k) => t('pokemon.stats.' + k)).join(t('common.listSep'))
  const downStr = downKeys.map((k) => t('pokemon.stats.' + k)).join(t('common.listSep'))
  return t('pokemon.natureEffect', { name, up: upStr, down: downStr })
})

// ═══════════════════════════════════════════════════
//  招式選擇
// ═══════════════════════════════════════════════════
const movePickerSlot = ref(-1)
const moveSearch = ref('')
const movePickerSortKey = ref('type')
const movePickerDuplicateMsg = ref('')

watch(movePickerSlot, (v) => {
  if (v < 0) movePickerDuplicateMsg.value = ''
})

watch(moveSearch, () => {
  if (movePickerDuplicateMsg.value) movePickerDuplicateMsg.value = ''
})

const learnableMoves = computed(() => active.value._learnableMoves || [])

/** 目前隊員在賽場上各招式的採用率（move.name → 0~1），來自頁面已載入的賽場統計 */
const activeMoveUsage = computed(() => {
  const usage = new Map()
  const rows = vgcTeamMeta.value?.speciesMoves
  if (!Array.isArray(rows)) return usage
  for (const row of rows) {
    for (const key of metaStringLookupKeys(row.moveName)) {
      const hit = vgcMoveLookup.value.get(key)
      if (hit) {
        if (!usage.has(hit.name)) usage.set(hit.name, Number(row.presenceRate) || 0)
        break
      }
    }
  }
  return usage
})

function moveUsage(m) {
  return activeMoveUsage.value.get(m?.name)
}

const filteredMoves = computed(() => {
  const q = normalizeSearchKeyword(moveSearch.value)
  let list = learnableMoves.value
  if (q) {
    list = list.filter(m =>
      includesNormalized(m.chineseName, q) ||
      includesNormalized(m.japaneseName, q) ||
      includesNormalized(m.displayName, q) ||
      includesNormalized(m.name, q)
    )
  }
  if (movePickerSortKey.value === 'usage') {
    // 有採用率的排前面（高到低），其餘維持屬性排序
    const byType = sortMoves(list, 'type', 'asc')
    const used = byType.filter((m) => moveUsage(m) != null).sort((a, b) => moveUsage(b) - moveUsage(a))
    return [...used, ...byType.filter((m) => moveUsage(m) == null)]
  }
  const dir = (movePickerSortKey.value === 'power' || movePickerSortKey.value === 'pp') ? 'desc' : 'asc'
  list = sortMoves(list, movePickerSortKey.value, dir)
  return list
})

function openMovePicker(slotIdx) {
  movePickerDuplicateMsg.value = ''
  // 有賽場資料時預設依採用率排序；沒有就退回屬性排序
  if (movePickerSortKey.value === 'usage' || movePickerSortKey.value === 'type') {
    movePickerSortKey.value = activeMoveUsage.value.size ? 'usage' : 'type'
  }
  movePickerSlot.value = slotIdx
  moveSearch.value = ''
}

function moveEntryKey(m) {
  if (!m) return ''
  return String(m.name || '').trim()
}

function selectMove(move) {
  if (movePickerSlot.value < 0) return
  const slot = movePickerSlot.value
  const key = moveEntryKey(move)
  if (key) {
    for (let i = 0; i < active.value.moves.length; i++) {
      if (i === slot) continue
      const existing = active.value.moves[i]
      if (existing && moveEntryKey(existing) === key) {
        movePickerDuplicateMsg.value = t('teamBuilder.duplicateMove')
        return
      }
    }
  }
  active.value.moves[slot] = move
  movePickerSlot.value = -1
  movePickerDuplicateMsg.value = ''
}

function clearMove(slotIdx) {
  active.value.moves[slotIdx] = null
}

// ═══════════════════════════════════════════════════
//  持有物品
// ═══════════════════════════════════════════════════
const itemSearch = ref('')
const itemPickerOpen = ref(false)

function isMegaCapablePokemon(pokemon) {
  if (!pokemon) return false
  const dex = Number(pokemon.nationalDexNumber)
  if (!Number.isFinite(dex)) return false
  const candidates = megaCandidatesByDex.value.get(dex) || []
  return candidates.length > 0
}

function isStoneCompatibleWithPokemon(item, pokemon) {
  const stone = parseMegaStoneInfo(item)
  if (!stone?.prefix) return false
  const slug = normalizeAlphaNumLower(pokemon?.apiName)
  if (!slug) return false
  return scoreStonePrefixToBase(stone.prefix, slug) >= 0
}

const availableItemsForActive = computed(() => {
  const basePokemon = activeBasePokemon.value
  if (!basePokemon || isMegaPokemon(basePokemon)) return allItems.value
  const megaCapable = isMegaCapablePokemon(basePokemon)
  return allItems.value.filter((item) => {
    const stone = parseMegaStoneInfo(item)
    if (!stone) return true
    if (!megaCapable) return false
    return isStoneCompatibleWithPokemon(item, basePokemon)
  })
})

const filteredItems = computed(() => {
  const q = normalizeSearchKeyword(itemSearch.value)
  if (!q) return availableItemsForActive.value
  return availableItemsForActive.value.filter(i =>
    includesNormalized(i.chineseName, q) ||
    includesNormalized(i.japaneseName, q) ||
    includesNormalized(i.displayName, q) ||
    includesNormalized(i.name, q)
  )
})

function selectItem(item) {
  if (!isMemberMegaEvolved(active.value)) {
    active.value.baseAbility = active.value.ability
  }
  active.value.heldItem = item
  void syncMemberAbilities(active.value)
  itemPickerOpen.value = false
  itemSearch.value = ''
}

function clearItem() {
  active.value.heldItem = null
  void syncMemberAbilities(active.value)
}

// ═══════════════════════════════════════════════════
//  隊伍攻擊覆蓋分析（與 TeamOverview 同邏輯）
// ═══════════════════════════════════════════════════
const teamAttackCoverage = computed(() => {
  const members = teamMembers.filter(m => m.pokemon)
  if (members.length === 0) return { perType: [], uncovered: [], memberCount: 0 }

  const attackTypes = new Set()
  members.forEach(m => {
    m.moves.forEach(mv => {
      if (!mv) return
      const typeName = attackType(mv)
      if (typeName) attackTypes.add(typeName)
    })
  })

  const perType = ALL_TYPES.map(tp => ({
    type: tp,
    typeZh: t('pokemon.types.' + tp),
    covered: attackTypes.has(tp),
  }))

  const uncovered = perType.filter(tp => !tp.covered)
  return { perType, uncovered, memberCount: members.length }
})

// ═══════════════════════════════════════════════════
//  隊伍防禦分析
// ═══════════════════════════════════════════════════
const teamMembersWithPokemon = computed(() =>
  teamMembers
    .map((member, idx) => ({
      ...member,
      defenses: resolvedTypesBySlot.value[idx]?.length ? defenseMultipliers(resolvedTypesBySlot.value[idx], member.ability) : null,
    }))
    .filter((m) => m.pokemon),
)

const teamDefenseAnalysis = computed(() => {
  const members = teamMembersWithPokemon.value
  if (members.length === 0) return { perType: [], warnings: [], memberCount: 0 }

  const perType = ALL_TYPES.map(atkType => {
    let weakCount = 0, resistCount = 0, immuneCount = 0
    members.forEach(m => {
      if (!m.defenses) return
      const mult = m.defenses[atkType]
      if (mult === 0) immuneCount++
      else if (mult > 1) weakCount++
      else if (mult < 1) resistCount++
    })
    return { type: atkType, typeZh: t('pokemon.types.' + atkType), weakCount, resistCount, immuneCount }
  })

  const warnings = perType.filter(tp => tp.weakCount >= 2).sort((a, b) => b.weakCount - a.weakCount)
  return { perType, warnings, memberCount: members.length }
})

const pokemonByLimitlessSlug = computed(() => buildPokemonByLimitlessSlugMap(allPokemon.value))

function threatDisplayName(speciesId) {
  void locale.value
  const hit = pokemonByLimitlessSlug.value.get(normalizeMetaSpeciesId(speciesId))
  return hit ? localizedName(hit) : String(speciesId || '—')
}

function threatMoveType(moveName) {
  const map = vgcMoveLookup.value
  if (!map || map.size === 0) return ''
  for (const k of metaStringLookupKeys(moveName)) {
    const hit = map.get(k)
    const typeName = attackType(hit)
    if (typeName) return typeName
  }
  return ''
}

function moveTypeMultiplierVsTypes(moveType, defendTypes) {
  const normalizedTypes = Array.isArray(defendTypes)
    ? defendTypes.map((x) => String(x || '').toLowerCase()).filter(Boolean)
    : []
  if (!moveType || normalizedTypes.length === 0) return 1
  return normalizedTypes.reduce((mult, defType) => mult * getAttackEffectiveness(moveType, defType), 1)
}

function teamCounterAnalysisVsThreat(threatTypes, members) {
  if (!Array.isArray(threatTypes) || threatTypes.length === 0 || !members.length) {
    return { counterScore: 0, bestHits: [] }
  }
  const perMemberBest = members.map((member, memberIdx) => {
    const moves = Array.isArray(member.moves) ? member.moves : []
    let best = 0
    let bestMove = null
    for (const mv of moves) {
      if (!mv) continue
      const atkType = attackType(mv)
      if (!atkType) continue
      const mult = moveTypeMultiplierVsTypes(atkType, threatTypes)
      if (mult > best) {
        best = mult
        bestMove = mv
      }
    }
    return {
      memberIdx,
      bestMultiplier: best,
      bestMove,
      memberName: member.pokemon ? pokemonDisplayName(member.pokemon) : t('teamBuilder.position', { n: memberIdx + 1 }),
    }
  })
  const max = perMemberBest.reduce((acc, v) => Math.max(acc, v.bestMultiplier), 0)
  const pressureCoverCount = perMemberBest.filter((v) => v.bestMultiplier >= 2).length
  const coverRatio = members.length ? pressureCoverCount / members.length : 0
  const base = max >= 4 ? 1.4 : max >= 2 ? 1 : max > 1 ? 0.6 : max === 1 ? 0.25 : 0
  const bestHits = perMemberBest
    .filter((row) => row.bestMultiplier > 1 && row.bestMove)
    .sort((a, b) => b.bestMultiplier - a.bestMultiplier)
    .slice(0, 2)
  return {
    counterScore: base * (0.6 + 0.4 * coverRatio),
    bestHits,
  }
}

function formatThreatMultiplier(mult) {
  const n = Number(mult)
  if (!Number.isFinite(n)) return '1'
  if (Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n))
  return n.toFixed(2)
}

const teamMetaMatchup = computed(() => {
  const members = teamMembersWithPokemon.value
  const rows = Array.isArray(vgcMatchupRows.value) ? vgcMatchupRows.value : []
  if (!members.length || !rows.length) {
    return {
      hasData: false,
      threats: [],
      bestMatchups: [],
      dangerousMoves: [],
    }
  }
  const matchupRows = []
  const dangerMoveMap = new Map()

  for (const row of rows) {
    const speciesId = normalizeMetaSpeciesId(row.speciesId)
    if (!speciesId) continue
    const threatPokemon = pokemonByLimitlessSlug.value.get(speciesId)
    const threatTypes = Array.isArray(threatPokemon?.typesInfo)
      ? threatPokemon.typesInfo.map((x) => String(x?.name || x?.type || '').toLowerCase()).filter(Boolean)
      : Array.isArray(threatPokemon?.types)
        ? threatPokemon.types.map((x) => String(x || '').toLowerCase()).filter(Boolean)
        : []
    const bringRate = Number(row.rankScore ?? row.bringRate) || 0
    const moves = Array.isArray(row.moves) ? row.moves.slice(0, VGC_THREAT_MOVE_LIMIT) : []
    const pressuredByMember = {}

    let weightedPressure = 0
    let moveWeight = 0
    let pressureMembersPeak = 0
    for (const mv of moves) {
      const moveName = mv?.moveName
      const rate = Number(mv?.presenceRate) || 0
      const mType = threatMoveType(moveName)
      if (!mType) continue
      let memberMultSum = 0
      let dangerCount = 0
      for (const member of members) {
        const mult = member.defenses?.[mType] ?? 1
        memberMultSum += mult
        if (mult >= 2) dangerCount += 1
      }
      if (dangerCount > pressureMembersPeak) pressureMembersPeak = dangerCount
      const avgMult = members.length ? memberMultSum / members.length : 1
      weightedPressure += avgMult * rate
      moveWeight += rate
      if (dangerCount > 0) {
        const key = String(moveName || '').trim()
        if (key) {
          const prev = dangerMoveMap.get(key) || {
            moveName: key,
            riskScore: 0,
            dangerCount: 0,
            sample: 0,
            threatenedByMember: {},
          }
          prev.riskScore += bringRate * Math.max(rate, 0.01) * dangerCount
          prev.dangerCount = Math.max(prev.dangerCount, dangerCount)
          prev.sample += 1
          members.forEach((member, idx) => {
            const mult = member.defenses?.[mType] ?? 1
            if (mult >= 2) {
              const name = member.pokemon ? pokemonDisplayName(member.pokemon) : t('teamBuilder.position', { n: idx + 1 })
              const old = prev.threatenedByMember[idx]
              if (!old || mult > old.multiplier) {
                prev.threatenedByMember[idx] = { idx, name, multiplier: mult }
              }
            }
          })
          dangerMoveMap.set(key, prev)
        }
      }

      members.forEach((member, idx) => {
        const mult = member.defenses?.[mType] ?? 1
        if (mult >= 2) {
          const name = member.pokemon ? pokemonDisplayName(member.pokemon) : t('teamBuilder.position', { n: idx + 1 })
          const prev = pressuredByMember[idx]
          if (!prev || mult > prev.multiplier) {
            pressuredByMember[idx] = { idx, name, multiplier: mult }
          }
        }
      })
    }
    const pressureBase = moveWeight > 0 ? weightedPressure / moveWeight : 1
    const pressureScore = bringRate * pressureBase
    const counter = teamCounterAnalysisVsThreat(threatTypes, members)
    const counterScore = counter.counterScore
    const netThreat = pressureScore - counterScore

    matchupRows.push({
      speciesId,
      bringRate,
      rank: row.rank ?? null,
      rankScore: bringRate,
      pressureScore,
      counterScore,
      netThreat,
      topMoves: moves,
      threatTypes,
      pressureMembersPeak,
      pressuredMembers: Object.values(pressuredByMember).sort((a, b) => b.multiplier - a.multiplier),
      counterHints: counter.bestHits.map((hit) => ({
        attackerName: hit.memberName,
        moveName: localizedName(hit.bestMove),
        multiplier: hit.bestMultiplier,
      })),
    })
  }

  const threats = matchupRows
    .slice()
    .sort((a, b) => b.netThreat - a.netThreat)
    .slice(0, META_TOP_LIMIT)

  const bestMatchups = matchupRows
    .filter((row) => row.netThreat <= 0)
    .slice()
    .sort((a, b) => a.netThreat - b.netThreat)
    .slice(0, META_TOP_LIMIT)

  const dangerousMoves = Array.from(dangerMoveMap.values())
    .map((row) => ({
      ...row,
      threatenedMembers: Object.values(row.threatenedByMember || {})
        .sort((a, b) => b.multiplier - a.multiplier),
    }))
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, META_TOP_LIMIT)

  return {
    hasData: true,
    threats,
    bestMatchups,
    dangerousMoves,
  }
})

const synergyOpen = ref({
  attack: false,
  defense: false,
  meta: false,
})

function toggleSynergySection(section) {
  const current = Boolean(synergyOpen.value[section])
  synergyOpen.value = { ...synergyOpen.value, [section]: !current }
}

const META_TOP_LIMIT = 20
const META_PREVIEW_COUNT = 5
const showAllThreats = ref(false)
const showAllBestMatchups = ref(false)
const showAllDangerMoves = ref(false)

const visibleThreats = computed(() => {
  const rows = teamMetaMatchup.value?.threats || []
  return showAllThreats.value ? rows : rows.slice(0, META_PREVIEW_COUNT)
})

const hiddenThreatsCount = computed(() => {
  const rows = teamMetaMatchup.value?.threats || []
  return Math.max(0, rows.length - META_PREVIEW_COUNT)
})

const visibleBestMatchups = computed(() => {
  const rows = teamMetaMatchup.value?.bestMatchups || []
  return showAllBestMatchups.value ? rows : rows.slice(0, META_PREVIEW_COUNT)
})

const hiddenBestMatchupsCount = computed(() => {
  const rows = teamMetaMatchup.value?.bestMatchups || []
  return Math.max(0, rows.length - META_PREVIEW_COUNT)
})

const visibleDangerousMoves = computed(() => {
  const rows = teamMetaMatchup.value?.dangerousMoves || []
  return showAllDangerMoves.value ? rows : rows.slice(0, META_PREVIEW_COUNT)
})

const hiddenDangerMovesCount = computed(() => {
  const rows = teamMetaMatchup.value?.dangerousMoves || []
  return Math.max(0, rows.length - META_PREVIEW_COUNT)
})

watch(
  () => [
    teamMetaMatchup.value?.threats?.length || 0,
    teamMetaMatchup.value?.bestMatchups?.length || 0,
    teamMetaMatchup.value?.dangerousMoves?.length || 0,
  ],
  () => {
    showAllThreats.value = false
    showAllBestMatchups.value = false
    showAllDangerMoves.value = false
  },
)

const attackCoverageSummary = computed(() => {
  if (teamAttackCoverage.value.memberCount === 0) return t('teamBuilder.summary.needTeam')
  if (!teamAttackCoverage.value.uncovered.length) return t('teamBuilder.summary.attackFull')
  return t('teamBuilder.summary.attackMissing', { count: teamAttackCoverage.value.uncovered.length })
})

const defenseAnalysisSummary = computed(() => {
  if (teamDefenseAnalysis.value.memberCount === 0) return t('teamBuilder.summary.needTeam')
  if (!teamDefenseAnalysis.value.warnings.length) return t('teamBuilder.summary.defenseSafe')
  const topWeak = teamDefenseAnalysis.value.warnings[0]
  return t('teamBuilder.summary.defenseWarning', {
    count: topWeak?.weakCount || 0,
    type: topWeak?.typeZh || '',
  })
})

const metaMatchupSummary = computed(() => {
  if (teamMembersWithPokemon.value.length === 0) return t('teamBuilder.summary.needTeam')
  if (vgcMatchupLoading.value) return t('teamBuilder.metaMatchup.loading')
  if (!teamMetaMatchup.value.hasData) return t('teamBuilder.metaMatchup.noData')
  return t('teamBuilder.summary.metaOverview', {
    threats: teamMetaMatchup.value.threats.length,
    good: teamMetaMatchup.value.bestMatchups.length,
    risks: teamMetaMatchup.value.dangerousMoves.length,
  })
})

const metaConclusion = computed(() => {
  if (!teamMetaMatchup.value?.hasData) return ''
  const topThreat = teamMetaMatchup.value.threats[0]
  if (!topThreat) return t('teamBuilder.metaMatchup.conclusionNeutral')
  return t('teamBuilder.metaMatchup.conclusionTopThreat', {
    target: threatDisplayName(topThreat.speciesId),
  })
})

const metaSuggestion = computed(() => {
  if (!teamMetaMatchup.value?.hasData) return ''
  const topThreat = teamMetaMatchup.value.threats[0]
  if (!topThreat?.threatTypes?.length) return t('teamBuilder.metaMatchup.suggestionGeneric')
  const typeName = t('pokemon.types.' + String(topThreat.threatTypes[0] || '').toLowerCase())
  return t('teamBuilder.metaMatchup.suggestionTypeCoverage', { type: typeName })
})

// ═══════════════════════════════════════════════════
//  分頁
// ═══════════════════════════════════════════════════
const editTab = ref('stats')
const usageSpecies = computed(() => editTab.value === 'stats' && !dataLoading.value ? activeVgcSpeciesId.value : '')
const { natures, spreads, source: usageSource, status: usageStatus, retry: retryUsage } =
  useBuilderUsage(usageSpecies, battleMode)

// 放在最後：watch 會立即讀取來源，這些 ref 都要先宣告完
const anyPickerOpen = computed(() =>
  movePickerSlot.value >= 0 || itemPickerOpen.value || importOpen.value,
)
watch(anyPickerOpen, (open) => (open ? onPickerOpened() : onPickerClosed()))
watch([moveSearch, itemSearch, movePickerSortKey], () => {
  pickerActiveIndex.value = 0
})
</script>

<template>
  <!-- 隊伍存在瀏覽器裡，不必等名冊載完：頁首、6 格與摘要先顯示，只有編輯區等待資料 -->
  <div class="container arena-page team-builder">
    <PageHeader icon="groups" :title="t('teamBuilder.title')">
      <template #actions>
        <div class="page-header-actions">
          <p
            v-if="filledCount"
            class="save-status"
            :class="`save-status-${saveStatus}`"
            role="status"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">
              {{ saveStatus === 'error' ? 'error' : saveStatus === 'saving' ? 'sync' : 'cloud_done' }}
            </span>
            {{
              saveStatus === 'error'
                ? t('teamBuilder.saveError')
                : saveStatus === 'saving'
                  ? t('teamBuilder.saveSaving')
                  : t('teamBuilder.saveSaved')
            }}
          </p>
          <BaseButton v-if="active?.pokemon" icon="explore" class="find-teams"
            :to="{ path:localePath('/teams'), query:{ pokemon:active.pokemon.apiName, format:teamFormat } }">
            {{ t('explore.findTeams') }}
          </BaseButton>
          <BaseButton icon="upload" :disabled="dataLoading" @click="openImport()">
            {{ t('teamBuilder.import.button') }}
          </BaseButton>
          <BaseButton icon="add_photo_alternate" :disabled="dataLoading" @click="openScreenshot">
            {{ t('screenshotTeam.button') }}
          </BaseButton>
          <BaseButton v-if="filledCount" :icon="isLoggedIn ? 'share' : 'save'" @click="saveTeamOpen = true">
            {{ isLoggedIn ? t('teamShare.shareModal.title') : t('localTeams.saveTitle') }}
          </BaseButton>
          <BaseButton v-if="filledCount" variant="primary" icon="summarize" :to="localePath('/team-overview')">
            {{ t('teamBuilder.viewOverview') }}
          </BaseButton>
        </div>
      </template>
    </PageHeader>

    <!-- ═══ 頂部 6 Slot 卡片 ═══ -->
    <section class="team-slots">
      <div
        v-for="(member, idx) in teamMembers"
        :key="idx"
        class="slot-card"
        :class="{ active: activeSlot === idx, empty: !member.pokemon }"
      >
        <button type="button" class="slot-select" :disabled="dataLoading"
          :aria-label="[t('teamBuilder.position', { n: idx + 1 }), member.pokemon ? pokemonDisplayName(effectivePokemonBySlot[idx] || member.pokemon) : t('teamBuilder.selectPokemon')].join(' ')"
          :aria-pressed="activeSlot === idx" @click="chooseSlot(idx)"></button>
        <template v-if="member.pokemon">
          <img
            :src="getPokemonImageUrl(effectivePokemonBySlot[idx] || member.pokemon)"
            :alt="pokemonDisplayName(effectivePokemonBySlot[idx] || member.pokemon)"
            class="slot-img"
          />
          <span class="slot-name">{{ pokemonDisplayName(effectivePokemonBySlot[idx] || member.pokemon) }}</span>
          <div class="slot-types">
            <span
              v-for="tp in resolvedTypesBySlot[idx]"
              :key="tp"
              :class="typeBadgeClasses(tp)"
              class="slot-type-badge"
            >{{ t('pokemon.types.' + tp) }}</span>
          </div>
          <span v-if="member.ability" class="slot-ability">{{ localizedName(member.ability) }}</span>
          <span
            class="slot-status"
            :class="missingBySlot[idx].length ? 'is-incomplete' : 'is-complete'"
            :title="missingBySlot[idx].join(t('common.listSep')) || t('teamBuilder.memberComplete')"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ missingBySlot[idx].length ? 'error' : 'check_circle' }}</span>
            {{ missingBySlot[idx].length ? t('teamBuilder.incompleteBadge', { count: missingBySlot[idx].length }) : t('teamBuilder.memberComplete') }}
          </span>
          <button
            type="button"
            class="slot-clear"
            :title="t('teamBuilder.removeMember', { name: pokemonDisplayName(effectivePokemonBySlot[idx] || member.pokemon) })"
            :aria-label="t('teamBuilder.removeMember', { name: pokemonDisplayName(effectivePokemonBySlot[idx] || member.pokemon) })"
            @click.stop="removeMember(idx)"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </template>
        <template v-else>
          <span translate="no" class="material-symbols-rounded slot-plus" aria-hidden="true">add</span>
          <span class="slot-label">{{ t('teamBuilder.position', { n: idx + 1 }) }}</span>
        </template>
      </div>
    </section>

    <p v-for="slots in duplicateSlotGroups" :key="slots.join('-')" class="duplicate-warning" role="status">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
      {{ t('teamBuilder.duplicateWarning', { slots: slots.join(t('common.listSep')) }) }}
    </p>

    <!-- ═══ 隊伍摘要（編輯時常駐，不用捲到下方就能看到調整的影響） ═══ -->
    <div v-if="!filledCount" class="summary-bar empty-actions">
      <p v-if="starterLink" class="starter-note">{{ t('starter.singles') }}</p>
      <BattleModeSwitch team-format :model-value="teamFormat" @update:model-value="setTeamFormat" />
      <BaseButton v-if="canStart" variant="primary" icon="school" :disabled="dataLoading" ref="previewTrigger" @click="startPreview('starter')">
        {{ t(teamFormat === 'singles' ? 'starter.previewDoubles' : 'starter.try') }}
      </BaseButton>
      <BaseButton icon="add" :disabled="dataLoading" @click="chooseSlot(0)">{{ t('generation.first') }}</BaseButton>
    </div>
    <section v-else class="summary-bar" :aria-label="t('teamBuilder.summaryBar.label')">
      <BattleModeSwitch team-format :model-value="teamFormat" @update:model-value="setTeamFormat" />
      <BaseButton v-if="canGenerate && filledCount < 6" icon="auto_awesome" variant="primary" :disabled="dataLoading" ref="previewTrigger" @click="startPreview('generate')">
        {{ t('generation.title') }}
      </BaseButton>
      <BaseButton class="checkup-open" :variant="filledCount === 6 ? 'primary' : 'secondary'" icon="health_and_safety" :disabled="dataLoading" @click="checkupMode = null; checkupOpen = true">
        {{ t('checkup.title') }}
      </BaseButton>
      <button type="button" class="summary-chip" @click="openSynergy('attack')">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">swords</span>
        {{ attackCoverageSummary }}
      </button>
      <button type="button" class="summary-chip" @click="openSynergy('defense')">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">shield</span>
        {{ defenseAnalysisSummary }}
      </button>
      <span class="summary-chip summary-chip-static" :class="{ 'is-warn': incompleteCount }">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ incompleteCount ? 'error' : 'task_alt' }}</span>
        {{ incompleteCount ? t('teamBuilder.summaryBar.incomplete', { count: incompleteCount }) : t('teamBuilder.summaryBar.allComplete') }}
      </span>
      <button type="button" class="summary-details" @click="openSynergy('meta')">
        {{ t('teamBuilder.summaryBar.details') }}
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_downward</span>
      </button>
    </section>

    <section v-if="appliedStarter" class="starter-banner" aria-live="polite">
      <template v-if="editedStarter">
        <span>{{ t('starter.changed') }}</span>
        <BaseButton icon="swords" :to="localePath('/battle-advisor')">{{ t('starter.recalculate') }}</BaseButton>
      </template>
      <template v-else>
        <strong>{{ t('starter.' + appliedStarter.id + '.title') }} · {{ t('starter.applied') }}</strong>
        <BaseButton icon="swords" ref="previewTrigger" @click="startPreview('practice')">{{ t('starter.trial') }}</BaseButton>
        <BaseButton icon="undo" @click="undoStarter">{{ t('starter.undo') }}</BaseButton>
      </template>
    </section>
    <StarterTeamCards v-if="starterOpen && canStart" :initial-id="invitedStarter" :singles="teamFormat === 'singles'" :applied-id="appliedStarter?.id"
      :stale="previewStale" @close="starterOpen = false; invitedStarter = ''" @apply="applyStarter" />
    <TeamGeneration v-if="generatorOpen && canGenerate" :members="teamMembers" :format="teamFormat" :roster="allPokemon"
      :rules-version="VGC_FORMAT" :invalidated="previewStale" @close="generatorOpen = false" @apply="applyGeneration" />
    <TeamCheckup v-if="checkupOpen && filledCount" :members="checkupMembers" :format="checkupMode || battleMode"
      editable @close="checkupOpen=false" @apply="applyPartner" />

    <!-- ═══ 主內容區：左側編輯 + 右側分析 ═══ -->
    <div v-if="dataLoading" class="builder-loading" role="status" aria-live="polite">
      <div class="builder-loading-block"></div>
      <div class="builder-loading-block builder-loading-side"></div>
      <span class="builder-loading-text">{{ t('teamBuilder.loadingEditor') }}</span>
    </div>

    <div v-else class="builder-body">
      <!-- 左側 -->
      <section class="editor-panel" :class="{ vacant: !active.pokemon }">
        <template v-if="active.pokemon">
          <!-- 寶可夢基本資訊 -->
          <div class="editor-header">
            <img :src="getPokemonImageUrl(activeEffectivePokemon || active.pokemon)" class="editor-avatar" />
            <div>
              <h2 class="editor-pokemon-name">{{ pokemonDisplayName(activeEffectivePokemon || active.pokemon) }}</h2>
              <div class="editor-types">
                <span v-for="tp in activeResolvedTypes" :key="tp" :class="typeBadgeClasses(tp)">{{ t('pokemon.types.' + tp) }}</span>
              </div>
              <p class="editor-checklist" :class="missingBySlot[activeSlot].length ? 'is-incomplete' : 'is-complete'">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ missingBySlot[activeSlot].length ? 'error' : 'check_circle' }}</span>
                {{
                  missingBySlot[activeSlot].length
                    ? t('teamBuilder.memberIncomplete', { items: missingBySlot[activeSlot].join(t('common.listSep')) })
                    : t('teamBuilder.memberComplete')
                }}
              </p>
            </div>
            <div class="editor-header-actions">
              <BaseButton size="sm" icon="swap_horiz" @click="pokemonPickerOpen = true">
                {{ t('common.change') }}
              </BaseButton>
              <BaseButton size="sm" icon="bookmark_add" @click="saveSetOpen = true">
                {{ t('savedSets.saveButton') }}
              </BaseButton>
              <BaseButton v-if="savedSets.length" size="sm" icon="bookmarks" @click="setPickerOpen = true">
                {{ t('savedSets.applyButton') }}
              </BaseButton>
            </div>
          </div>

          <div class="vgc-meta-compact">
            <h3 class="vgc-meta-compact-title">{{ t('teamBuilder.vgcMeta.title') }}</h3>
            <p v-if="vgcTeamMetaLoading" class="vgc-meta-compact-muted">
              {{ t('teamBuilder.vgcMeta.loading') }}
            </p>
            <p v-else-if="vgcTeamMetaErr" class="vgc-meta-compact-err">{{ vgcTeamMetaErr }}</p>
            <template v-else-if="vgcTeamMeta">
              <p v-if="vgcTeamMeta.message" class="vgc-meta-compact-muted">{{ t('teamBuilder.vgcMeta.noData') }}</p>
              <template v-else>
                <p v-if="vgcTeamBring" class="vgc-bring-line">
                  {{
                    rankedSource
                      ? t('teamBuilder.vgcMeta.rank', { rank: vgcTeamBring.rank ?? '—' })
                      : t('teamBuilder.vgcMeta.bring', { pct: formatVgcPct(vgcTeamBring.bringRate) })
                  }}
                </p>
                <p
                  v-else-if="!vgcTeamTopMoves.length && !vgcTeamTopItems.length"
                  class="vgc-meta-compact-muted"
                >
                  {{ t('teamBuilder.vgcMeta.noData') }}
                </p>
                <div v-if="vgcTeamTopMoves.length" class="vgc-mini-block">
                  <span class="vgc-mini-label">{{ t('teamBuilder.vgcMeta.topMoves') }}</span>
                  <ul class="vgc-mini-list">
                    <li v-for="mv in vgcTeamTopMoves" :key="mv.moveName">
                      <span class="vgc-mini-name">{{ vgcTeamMoveLabel(mv.moveName) }}</span>
                      <span class="vgc-mini-rate">{{ formatVgcPct(mv.presenceRate) }}</span>
                    </li>
                  </ul>
                </div>
                <div v-if="vgcTeamTopItems.length" class="vgc-mini-block">
                  <span class="vgc-mini-label">{{ t('teamBuilder.vgcMeta.topItems') }}</span>
                  <ul class="vgc-mini-list">
                    <li v-for="it in vgcTeamTopItems" :key="it.itemLabel">
                      <span class="vgc-mini-name">
                        <ItemIcon :item="vgcItemLookup.get(it.itemLabel) || it.itemLabel" :size="16" />
                        {{ vgcTeamItemLabel(it.itemLabel) }}
                      </span>
                      <span class="vgc-mini-rate">{{ formatVgcPct(it.rate) }}</span>
                    </li>
                  </ul>
                </div>
              </template>
            </template>
          </div>

          <!-- 特性選擇 -->
          <div v-if="active._availableAbilities && active._availableAbilities.length" class="ability-section">
            <div class="ability-row">
              <span class="ability-section-label">{{ t('teamBuilder.ability') }}</span>
              <div class="ability-options">
                <button
                  v-for="a in active._availableAbilities"
                  :key="`${a.name}-${a.slot ?? ''}`"
                  class="ability-option"
                  :class="{ selected: active.ability && active.ability.name === a.name }"
                  :disabled="activeIsMegaEvolved"
                  @click="!activeIsMegaEvolved && (active.ability = a)"
                >
                  {{ localizedName(a) }}
                </button>
              </div>
            </div>
            <p v-if="active.ability && localizedDescription(active.ability)" class="ability-desc">
              {{ localizedDescription(active.ability) }}
            </p>
          </div>

          <BuildPlanner :member="active" :roster="allPokemon" />

          <!-- 編輯分頁 -->
          <nav class="edit-tabs" role="tablist" :aria-label="pokemonDisplayName(activeEffectivePokemon || active.pokemon)">
            <button
              v-for="tab in [{id:'stats',label:t('teamBuilder.tabs.stats'),icon:'bar_chart'},{id:'moves',label:t('teamBuilder.tabs.moves'),icon:'bolt'},{id:'item',label:t('teamBuilder.tabs.items'),icon:'inventory_2'}]"
              :key="tab.id"
              type="button"
              role="tab"
              class="edit-tab"
              :class="{ active: editTab === tab.id }"
              :aria-selected="editTab === tab.id"
              @click="editTab = tab.id"
            >
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ tab.icon }}</span>
              {{ tab.label }}
            </button>
          </nav>

          <!-- TAB: 能力值 -->
          <div v-if="editTab === 'stats'" class="tab-panel">
            <!-- 性格 -->
            <div class="nature-section">
              <button type="button" class="nature-toggle" :aria-expanded="natureExpanded" @click="natureExpanded = !natureExpanded">
                <span class="nature-toggle-label">{{ t('teamBuilder.nature') }}</span>
                <span class="nature-current-tag">{{ currentNatureLabelZh }}</span>
                <span class="nature-effect-tag">{{ natureEffectSummary }}</span>
                <span translate="no" class="material-symbols-rounded toggle-arrow" :class="{ open: natureExpanded }" aria-hidden="true">expand_more</span>
              </button>
              <section v-if="usageSpecies" class="common-natures">
                <h3>{{ t('teamBuilder.commonNatures.' + teamFormat) }} · {{ t('teamBuilder.spreads.usage') }}</h3>
                <div v-if="natures.length" class="nature-choices">
                  <button v-for="row in natures" :key="row.id" type="button"
                    :aria-pressed="active.nature === row.id" @click="active.nature = row.id">
                    <strong>{{ row.id === 'serious' ? t('teamOverview.noNatureEffect') : t('pokemon.natures.' + row.id) }}</strong>
                    <span class="nature-rate">
                      <span class="sr-only">{{ t('teamBuilder.spreads.usage') }}</span>
                      {{ row.usage < 0.05 ? '<0.1' : row.usage.toFixed(1) }}%
                    </span>
                  </button>
                </div>
                <p v-else>{{ t('teamBuilder.vgcMeta.' + (usageStatus || 'noData')) }}</p>
              </section>
              <div v-show="natureExpanded" class="nature-body">
                <NatureGridSelector v-model="active.nature" />
              </div>
            </div>

            <CommonSpreads
              v-if="usageSpecies"
              :battle-mode="battleMode"
              :source="usageSource"
              :status="usageStatus"
              :rows="spreads"
              :points="active.statPoints"
              @retry="retryUsage"
              @apply="applyCommonSpread"
            />

            <!-- 剩餘點數 -->
            <div class="ev-remaining">
              <span>
                {{ t('teamBuilder.remainingPoints') }}<strong :class="{ zero: remainingPoints === 0 }">{{ remainingPoints }}</strong> / {{ TOTAL_EV }}
              </span>
              <span class="ev-base-total">{{ t('pokemonDetail.baseTotal') }} <strong>{{ activeBaseTotal }}</strong></span>
            </div>
            <p class="stepper-legend">{{ t('pokemonDetail.stepperLegend', { max: MAX_PER }) }}</p>

            <!-- 能力值條 -->
            <div class="stat-rows">
              <div class="stat-row stat-row-head" aria-hidden="true">
                <span>{{ t('teamBuilder.statHead.stat') }}</span>
                <span class="stat-base">{{ t('teamBuilder.statHead.base') }}</span>
                <span></span>
                <span class="stat-actual">{{ t('teamBuilder.statHead.actual') }}</span>
                <span class="stat-head-points">{{ t('teamBuilder.statHead.points') }}</span>
              </div>
              <div v-for="row in statRows" :key="row.key" class="stat-row">
                <span class="stat-label-wrap">
                  <span class="stat-label" :style="{ color: row.color }">{{ row.label }}</span>
                  <span v-if="row.natureTrend === 'up'" class="nature-trend nature-trend-up" :title="t('pokemonDetail.natureUp')">
                    <span translate="no" class="material-symbols-rounded" aria-hidden="true">trending_up</span>
                  </span>
                  <span v-else-if="row.natureTrend === 'down'" class="nature-trend nature-trend-down" :title="t('pokemonDetail.natureDown')">
                    <span translate="no" class="material-symbols-rounded" aria-hidden="true">trending_down</span>
                  </span>
                </span>
                <span class="stat-base" :title="t('teamBuilder.statHead.base')">{{ row.base }}</span>
                <div class="stat-bar-track">
                  <div class="stat-bar-fill" :style="{ width: row.barPct + '%', background: row.color }"></div>
                </div>
                <span class="stat-actual">{{ row.actual }}</span>
                <StatStepper
                  class="stat-stepper"
                  :label="row.label"
                  :points="active.statPoints[row.key]"
                  :remaining="remainingPoints"
                  :limit="MAX_PER"
                  @clear="clearStatPoint(row.key)"
                  @adjust="adjustStatPoint(row.key, $event)"
                  @fill="maxStatPoint(row.key)"
                />
              </div>
            </div>
          </div>

          <!-- TAB: 招式 -->
          <div v-if="editTab === 'moves'" class="tab-panel">
            <div class="move-slots">
              <div v-for="(move, mi) in active.moves" :key="mi" class="move-slot" @click="openMovePicker(mi)">
                <template v-if="move">
                  <span :class="typeBadgeClasses(move.type || move.typeName)" class="move-type-dot"></span>
                  <div class="move-slot-info">
                    <span class="move-slot-name">{{ localizedName(move) }}</span>
                    <span class="move-slot-meta">
                      {{ move.category ? t('pokemon.categories.' + move.category) : '' }}
                      <template v-if="move.power">{{ t('teamBuilder.movePower', { power: move.power }) }}</template>
                    </span>
                  </div>
                  <button type="button" class="move-slot-clear" :aria-label="t('common.remove')" @click.stop="clearMove(mi)">
                    <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
                  </button>
                </template>
                <template v-else>
                  <span translate="no" class="material-symbols-rounded move-slot-empty-icon" aria-hidden="true">add</span>
                  <span class="move-slot-empty-text">{{ t('teamBuilder.moveSlot', { n: mi + 1 }) }}</span>
                </template>
              </div>
            </div>

          </div>

          <!-- TAB: 持有物 -->
          <div v-if="editTab === 'item'" class="tab-panel">
            <div class="item-current" v-if="active.heldItem">
              <ItemIcon :item="active.heldItem" :size="32" />
              <div class="item-current-info">
                <span class="item-current-name">{{ localizedName(active.heldItem) }}</span>
                <span class="item-current-en">{{ active.heldItem.displayName }}</span>
                <p class="item-current-effect">{{ localizedEffect(active.heldItem) }}</p>
              </div>
              <button type="button" class="item-clear-btn" :aria-label="t('common.remove')" @click="clearItem">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">delete</span>
              </button>
            </div>
            <div v-else class="item-none">{{ t('teamBuilder.noItem') }}</div>

            <button class="btn-pick-item" @click="itemPickerOpen = true">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">search</span>
              {{ active.heldItem ? t('teamBuilder.changeItem') : t('teamBuilder.selectItem') }}
            </button>

          </div>
        </template>

        <!-- 空位：寶可夢選擇 -->
        <template v-else>
          <div class="empty-editor">
            <button class="btn-add-pokemon" @click="pokemonPickerOpen = true">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">add_circle</span>
              {{ t('teamBuilder.selectPokemon') }}
            </button>
            <BaseButton v-if="savedSets.length" icon="bookmarks" @click="setPickerOpen = true">
              {{ t('savedSets.addFromSet') }}
            </BaseButton>
          </div>
        </template>
      </section>

      <!-- 右側分析區 -->
      <aside class="synergy-panel">
        <button
          :id="'synergy-attack'"
          type="button"
          class="synergy-title synergy-toggle"
          :aria-expanded="Boolean(synergyOpen.attack)"
          @click="toggleSynergySection('attack')"
        >
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">swords</span>
          <span class="synergy-title-text">
            <span>{{ t('teamBuilder.attackCoverage') }}</span>
            <span class="synergy-summary-line">{{ attackCoverageSummary }}</span>
          </span>
          <span translate="no" class="material-symbols-rounded synergy-chevron" :class="{ open: synergyOpen.attack }" aria-hidden="true">expand_more</span>
        </button>
        <div v-show="synergyOpen.attack">
          <template v-if="teamAttackCoverage.memberCount === 0">
            <p class="synergy-empty">{{ t('teamBuilder.addPokemonFirst') }}</p>
          </template>
          <template v-else>
            <div class="coverage-grid">
              <span
                v-for="entry in teamAttackCoverage.perType"
                :key="entry.type"
                :class="[...typeBadgeClasses(entry.type), { 'badge-dim': !entry.covered }]"
                class="ov-type-badge"
              >{{ entry.typeZh }}</span>
            </div>
            <p v-if="teamAttackCoverage.uncovered.length" class="coverage-note">
              {{ t('teamBuilder.noCoverage') }}{{ t('common.labelSep') }}{{ teamAttackCoverage.uncovered.map(tp => tp.typeZh).join(t('common.listSep')) }}
            </p>
            <div v-else class="synergy-ok" style="margin-top:8px">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
              {{ t('teamBuilder.fullCoverage') }}
            </div>
          </template>
        </div>

        <hr class="synergy-divider" />

        <button
          :id="'synergy-defense'"
          type="button"
          class="synergy-title synergy-toggle"
          :aria-expanded="Boolean(synergyOpen.defense)"
          @click="toggleSynergySection('defense')"
        >
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">shield</span>
          <span class="synergy-title-text">
            <span>{{ t('teamBuilder.defenseAnalysis') }}</span>
            <span class="synergy-summary-line">{{ defenseAnalysisSummary }}</span>
          </span>
          <span translate="no" class="material-symbols-rounded synergy-chevron" :class="{ open: synergyOpen.defense }" aria-hidden="true">expand_more</span>
        </button>
        <div v-show="synergyOpen.defense">
          <template v-if="teamDefenseAnalysis.memberCount === 0">
            <p class="synergy-empty">{{ t('teamBuilder.addPokemonFirst') }}</p>
          </template>
          <template v-else>
            <div v-if="teamDefenseAnalysis.warnings.length" class="synergy-warnings">
              <div v-for="w in teamDefenseAnalysis.warnings" :key="w.type" class="synergy-warn-item">
                <span translate="no" class="material-symbols-rounded warn-icon" aria-hidden="true">warning</span>
                <span>{{ t('teamBuilder.teamWeakness', { count: w.weakCount }) }}
                  <span :class="typeBadgeClasses(w.type)" class="warn-type-badge">{{ w.typeZh }}</span>
                </span>
              </div>
            </div>
            <div v-else class="synergy-ok">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
              {{ t('teamBuilder.noCommonWeakness') }}
            </div>

            <div class="synergy-grid">
              <div
                v-for="entry in teamDefenseAnalysis.perType"
                :key="entry.type"
                class="synergy-cell"
                :class="{
                  'cell-danger': entry.weakCount >= 2,
                  'cell-warn': entry.weakCount === 1 && entry.resistCount === 0 && entry.immuneCount === 0,
                  'cell-good': entry.resistCount >= 2 || entry.immuneCount >= 1,
                }"
              >
                <span :class="typeBadgeClasses(entry.type)" class="synergy-type-badge">{{ entry.typeZh }}</span>
                <div class="synergy-counts">
                  <span v-if="entry.weakCount" class="cnt cnt-weak" :title="t('teamBuilder.weakCount', { count: entry.weakCount })">{{ entry.weakCount }}{{ t('teamBuilder.weak') }}</span>
                  <span v-if="entry.resistCount" class="cnt cnt-resist" :title="t('teamBuilder.resistCount', { count: entry.resistCount })">{{ entry.resistCount }}{{ t('teamBuilder.resist') }}</span>
                  <span v-if="entry.immuneCount" class="cnt cnt-immune" :title="t('teamBuilder.immuneCount', { count: entry.immuneCount })">{{ entry.immuneCount }}{{ t('teamBuilder.immune') }}</span>
                </div>
              </div>
            </div>
          </template>
        </div>

        <hr class="synergy-divider" />

        <button
          :id="'synergy-meta'"
          type="button"
          class="synergy-title synergy-toggle"
          :aria-expanded="Boolean(synergyOpen.meta)"
          @click="toggleSynergySection('meta')"
        >
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">insights</span>
          <span class="synergy-title-text">
            <span>{{ t('teamBuilder.metaMatchup.title') }}</span>
            <span class="synergy-summary-line">{{ metaMatchupSummary }}</span>
          </span>
          <span translate="no" class="material-symbols-rounded synergy-chevron" :class="{ open: synergyOpen.meta }" aria-hidden="true">expand_more</span>
        </button>
        <div v-show="synergyOpen.meta">
          <template v-if="teamMembersWithPokemon.length === 0">
            <p class="synergy-empty">{{ t('teamBuilder.addPokemonFirst') }}</p>
          </template>
          <template v-else-if="vgcMatchupLoading">
            <p class="synergy-empty">{{ t('teamBuilder.metaMatchup.loading') }}</p>
          </template>
          <template v-else-if="!teamMetaMatchup.hasData">
            <p class="synergy-empty">{{ t('teamBuilder.metaMatchup.noData') }}</p>
          </template>
          <template v-else>
            <p v-if="vgcMatchupSnapshot?.lowSampleWarning" class="coverage-note">
              {{ t('teamBuilder.metaMatchup.lowSample') }}
            </p>
            <p v-else-if="vgcMatchupErr" class="coverage-note">
              {{ t('teamBuilder.metaMatchup.partialData') }}
            </p>
            <div class="meta-guidance">
              <p class="meta-guidance-line">{{ metaConclusion }}</p>
              <p class="meta-guidance-line subtle">{{ metaSuggestion }}</p>
            </div>

            <div class="meta-matchup-block">
              <h4 class="meta-matchup-heading">{{ t('teamBuilder.metaMatchup.threats') }}</h4>
              <div v-if="teamMetaMatchup.threats.length" class="meta-matchup-list">
                <div v-for="row in visibleThreats" :key="'threat-' + row.speciesId" class="meta-matchup-item">
                  <div class="meta-matchup-item-main">
                    <span class="meta-species-name">{{ threatDisplayName(row.speciesId) }}</span>
                    <span class="meta-rate">{{ rankedSource ? t('teamBuilder.vgcMeta.rank', { rank: row.rank ?? '—' }) : formatVgcPct(row.bringRate) }}</span>
                  </div>
                  <p class="meta-moves-line">
                    {{ t('teamBuilder.metaMatchup.commonMoves') }}{{ t('common.labelSep') }}
                    {{ row.topMoves.map((mv) => vgcTeamMoveLabel(mv.moveName)).filter(Boolean).join(t('common.listSep')) || t('teamBuilder.metaMatchup.none') }}
                  </p>
                  <p class="meta-moves-line">
                    {{ t('teamBuilder.metaMatchup.pressuredMembers', { count: row.pressureMembersPeak || 0 }) }}
                  </p>
                  <p v-if="row.pressuredMembers?.length" class="meta-threatened-line">
                    {{ t('teamBuilder.metaMatchup.mainPressuredMembers') }}{{ t('common.labelSep') }}
                    {{
                      row.pressuredMembers
                        .slice(0, 3)
                        .map((m) => `${m.name} ${formatThreatMultiplier(m.multiplier)}×`)
                        .join(t('common.listSep'))
                    }}
                    <template v-if="row.pressuredMembers.length > 3">
                      {{ t('teamBuilder.metaMatchup.andMoreMembers', { count: row.pressuredMembers.length - 3 }) }}
                    </template>
                  </p>
                </div>
                <button
                  v-if="hiddenThreatsCount > 0"
                  class="meta-more-btn"
                  @click="showAllThreats = !showAllThreats"
                >
                  {{
                    showAllThreats
                      ? t('teamBuilder.metaMatchup.showLess')
                      : t('teamBuilder.metaMatchup.showMore', { count: hiddenThreatsCount })
                  }}
                </button>
              </div>
              <p v-else class="synergy-empty">{{ t('teamBuilder.metaMatchup.noThreats') }}</p>
            </div>

            <div class="meta-matchup-block">
              <h4 class="meta-matchup-heading">{{ t('teamBuilder.metaMatchup.goodMatchups') }}</h4>
              <div v-if="teamMetaMatchup.bestMatchups.length" class="meta-matchup-list">
                <div v-for="row in visibleBestMatchups" :key="'good-' + row.speciesId" class="meta-matchup-item good">
                  <span class="meta-species-name">{{ threatDisplayName(row.speciesId) }}</span>
                  <span class="meta-rate">{{ rankedSource ? t('teamBuilder.vgcMeta.rank', { rank: row.rank ?? '—' }) : formatVgcPct(row.bringRate) }}</span>
                  <p v-if="row.counterHints?.length" class="meta-moves-line">
                    {{
                      row.counterHints
                        .map((hint) => t('teamBuilder.metaMatchup.advantageLine', {
                          attacker: hint.attackerName,
                          move: hint.moveName,
                          target: threatDisplayName(row.speciesId),
                          multiplier: formatThreatMultiplier(hint.multiplier),
                        }))
                        .join('；')
                    }}
                  </p>
                </div>
                <button
                  v-if="hiddenBestMatchupsCount > 0"
                  class="meta-more-btn"
                  @click="showAllBestMatchups = !showAllBestMatchups"
                >
                  {{
                    showAllBestMatchups
                      ? t('teamBuilder.metaMatchup.showLess')
                      : t('teamBuilder.metaMatchup.showMore', { count: hiddenBestMatchupsCount })
                  }}
                </button>
              </div>
              <p v-else class="synergy-empty">{{ t('teamBuilder.metaMatchup.noGoodMatchups') }}</p>
            </div>

            <div class="meta-matchup-block">
              <h4 class="meta-matchup-heading">{{ t('teamBuilder.metaMatchup.dangerMoves') }}</h4>
              <div v-if="teamMetaMatchup.dangerousMoves.length" class="meta-matchup-list">
                <div v-for="mv in visibleDangerousMoves" :key="'danger-' + mv.moveName" class="meta-matchup-item warn">
                  <span class="meta-species-name">{{ vgcTeamMoveLabel(mv.moveName) || mv.moveName }}</span>
                  <span class="meta-rate">{{ t('teamBuilder.metaMatchup.threatenedMembers', { count: mv.dangerCount }) }}</span>
                  <p v-if="mv.threatenedMembers?.length" class="meta-threatened-line">
                    {{ t('teamBuilder.metaMatchup.threatenedPokemon') }}{{ t('common.labelSep') }}
                    {{
                      mv.threatenedMembers
                        .map((m) => `${m.name} ${m.multiplier}×`)
                        .join(t('common.listSep'))
                    }}
                  </p>
                </div>
                <button
                  v-if="hiddenDangerMovesCount > 0"
                  class="meta-more-btn"
                  @click="showAllDangerMoves = !showAllDangerMoves"
                >
                  {{
                    showAllDangerMoves
                      ? t('teamBuilder.metaMatchup.showLess')
                      : t('teamBuilder.metaMatchup.showMore', { count: hiddenDangerMovesCount })
                  }}
                </button>
              </div>
              <p v-else class="synergy-empty">{{ t('teamBuilder.metaMatchup.noDangerMoves') }}</p>
            </div>
          </template>
        </div>
      </aside>
    </div>

    <PokemonPicker
      v-model:open="pokemonPickerOpen"
      :title="t('teamBuilder.selectPokemon')"
      :pokemon="nonMegaPokemon"
      :hint="otherSlotBySpecies.size ? t('teamBuilder.speciesClauseHint') : ''"
      :disabled-reason="pokemonDisabledReason"
      @select="selectPokemon"
    />

    <!-- ═══ 招式選擇彈窗 ═══ -->
    <Teleport to="body">
      <div v-if="movePickerSlot >= 0 && active.pokemon" class="modal-backdrop" @click.self="movePickerSlot = -1">
        <div
          class="modal-content picker-modal move-picker-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-picker-title"
          @keydown="trapFocus"
        >
          <div class="picker-header">
            <h3 id="move-picker-title">
              {{ t('teamBuilder.selectMove', { n: movePickerSlot + 1 }) }}
              <span class="picker-header-sub">{{ pokemonDisplayName(activeEffectivePokemon || active.pokemon) }}</span>
            </h3>
            <button type="button" class="picker-close" :aria-label="t('common.close')" @click="movePickerSlot = -1">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <div class="picker-toolbar">
            <input
              ref="pickerSearchEl"
              v-model="moveSearch"
              class="picker-search"
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls="move-picker-list"
              :aria-activedescendant="filteredMoves.length ? pickerOptionId(pickerActiveIndex) : undefined"
              :aria-label="t('teamBuilder.searchMove')"
              :placeholder="t('teamBuilder.searchMove')"
              @keydown="onPickerSearchKeydown($event, filteredMoves, selectMove)"
            />
            <select v-model="movePickerSortKey" class="picker-sort-select" :aria-label="t('teamBuilder.sortLabel')">
              <option v-if="activeMoveUsage.size" value="usage">{{ t('teamBuilder.sortLabel') }}{{ t('common.labelSep') }}{{ t('teamBuilder.sortByUsage') }}</option>
              <option value="name">{{ t('teamBuilder.sortLabel') }}{{ t('common.labelSep') }}{{ t('teamBuilder.sortByName') }}</option>
              <option value="power">{{ t('teamBuilder.sortLabel') }}{{ t('common.labelSep') }}{{ t('teamBuilder.sortByPower') }}</option>
              <option value="type">{{ t('teamBuilder.sortLabel') }}{{ t('common.labelSep') }}{{ t('teamBuilder.sortByType') }}</option>
            </select>
          </div>
          <p v-if="movePickerDuplicateMsg" class="picker-duplicate-hint" role="alert">{{ movePickerDuplicateMsg }}</p>
          <div
            id="move-picker-list"
            class="picker-list"
            role="listbox"
            :aria-label="t('teamBuilder.optionsLabel', { title: t('teamBuilder.tabs.moves') })"
          >
            <div
              v-for="(m, i) in filteredMoves"
              :id="pickerOptionId(i)"
              :key="m.name"
              role="option"
              :aria-selected="i === pickerActiveIndex"
              class="picker-item"
              :class="{ 'is-active': i === pickerActiveIndex }"
              @mouseenter="pickerActiveIndex = i"
              @click="selectMove(m)"
            >
              <span :class="typeBadgeClasses(m.type || m.typeName)" class="picker-item-type">{{ t('pokemon.types.' + (m.type || m.typeName)) }}</span>
              <span class="picker-item-name">{{ localizedName(m) }}</span>
              <span v-if="moveUsage(m) != null" class="picker-item-usage">
                {{ t('teamBuilder.moveUsage', { pct: formatVgcPct(moveUsage(m)) }) }}
              </span>
              <span class="picker-item-cat">{{ m.category ? t('pokemon.categories.' + m.category) : '' }}</span>
              <span class="picker-item-power">{{ m.power ?? '—' }}</span>
              <span class="picker-item-pp">PP {{ m.pp ?? '—' }}</span>
            </div>
            <div v-if="filteredMoves.length === 0" class="picker-empty">
              {{ learnableMoves.length === 0 ? t('teamBuilder.noLearnableMoves') : t('common.noResults') }}
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- ═══ 道具選擇彈窗 ═══ -->
    <Teleport to="body">
      <div v-if="itemPickerOpen && active.pokemon" class="modal-backdrop" @click.self="itemPickerOpen = false">
        <div
          class="modal-content picker-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="item-picker-title"
          @keydown="trapFocus"
        >
          <div class="picker-header">
            <h3 id="item-picker-title">{{ t('teamBuilder.selectItemTitle') }}</h3>
            <button type="button" class="picker-close" :aria-label="t('common.close')" @click="itemPickerOpen = false">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <input
            ref="pickerSearchEl"
            v-model="itemSearch"
            class="picker-search"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="item-picker-list"
            :aria-activedescendant="filteredItems.length ? pickerOptionId(pickerActiveIndex) : undefined"
            :aria-label="t('teamBuilder.searchItem')"
            :placeholder="t('teamBuilder.searchItem')"
            @keydown="onPickerSearchKeydown($event, filteredItems, selectItem)"
          />
          <div
            id="item-picker-list"
            class="picker-list"
            role="listbox"
            :aria-label="t('teamBuilder.optionsLabel', { title: t('teamBuilder.tabs.items') })"
          >
            <div
              v-for="(item, i) in filteredItems"
              :id="pickerOptionId(i)"
              :key="item.name"
              role="option"
              :aria-selected="i === pickerActiveIndex"
              class="picker-item item-picker-row"
              :class="{ 'is-active': i === pickerActiveIndex }"
              @mouseenter="pickerActiveIndex = i"
              @click="selectItem(item)"
            >
              <ItemIcon :item="item" :size="20" />
              <span class="picker-item-name">{{ localizedName(item) }}</span>
              <span class="picker-item-cat item-cat-tag">{{ item.category }}</span>
            </div>
            <div v-if="filteredItems.length === 0" class="picker-empty">{{ t('common.noResults') }}</div>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- ═══ 匯入 Showdown 彈窗 ═══ -->
    <Teleport to="body">
      <div v-if="importOpen" class="modal-backdrop" @click.self="closeImport">
        <div
          class="modal-content import-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-title"
          @keydown="trapFocus"
        >
          <div class="picker-header">
            <h3 id="import-title" tabindex="-1">{{ t('teamBuilder.import.title') }}</h3>
            <button type="button" class="picker-close" :disabled="importing" :aria-label="t('common.close')" @click="closeImport">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>

          <div class="import-body">
            <template v-if="importWarnings.length">
              <p class="import-result-title">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">task_alt</span>
                {{ t('teamBuilder.import.resultTitle') }}
              </p>
              <ul class="import-notes">
                <li v-for="(w, i) in importWarnings" :key="i">{{ w }}</li>
              </ul>
            </template>

            <template v-else>
              <p class="import-desc">{{ t(recovering ? 'install.transfer' : 'teamBuilder.import.desc') }}</p>
              <textarea
                ref="pickerSearchEl"
                v-model="importText"
                :readonly="importing"
                class="import-textarea"
                rows="9"
                spellcheck="false"
                :aria-label="t('teamBuilder.import.label')"
                :placeholder="IMPORT_PLACEHOLDER"
              ></textarea>

              <div class="import-preview" aria-live="polite">
                <p v-if="!importPreview.rows.length" class="import-empty">{{ t('teamBuilder.import.empty') }}</p>
                <template v-else>
                  <p class="import-preview-title">
                    {{ t('teamBuilder.import.previewTitle') }} ·
                    {{ t('teamBuilder.import.recognized', { count: importPreview.importable.length }) }}
                  </p>
                  <ul class="import-rows">
                    <li
                      v-for="(row, i) in importPreview.rows"
                      :key="i"
                      class="import-row"
                      :class="{ skipped: !row.ok }"
                    >
                      <span translate="no" class="material-symbols-rounded import-row-icon" aria-hidden="true">
                        {{ row.ok ? (row.notes.length ? 'error' : 'check_circle') : 'block' }}
                      </span>
                      <div class="import-row-main">
                        <strong>{{ row.pokemon ? localizedName(row.pokemon) : row.entry.species }}</strong>
                        <span v-if="row.ok" class="import-row-meta">
                          {{ row.item ? localizedName(row.item) + ' · ' : '' }}{{ t('teamBuilder.import.movesCount', { count: row.entry.moves.length }) }}
                        </span>
                        <span v-for="(n, j) in row.notes" :key="j" class="import-row-note">{{ n }}</span>
                      </div>
                    </li>
                  </ul>
                  <p v-if="importPreview.tooMany" class="import-row-note">{{ t('teamBuilder.import.tooMany') }}</p>
                </template>
              </div>

              <p v-if="filledCount && importPreview.importable.length" class="import-replace-note">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
                {{ t('teamBuilder.import.replaceNote', { count: filledCount }) }}
              </p>
              <p v-if="importError" class="import-error" role="alert">{{ importError }}</p>
            </template>
          </div>

          <div class="import-actions">
            <template v-if="importWarnings.length">
              <BaseButton variant="primary" @click="importOpen = false">{{ t('teamBuilder.import.done') }}</BaseButton>
            </template>
            <template v-else>
              <BaseButton :disabled="importing" @click="closeImport">{{ t('common.cancel') }}</BaseButton>
              <BaseButton variant="primary" :disabled="!importPreview.importable.length || importing" @click="confirmImport">
                {{ importing ? t('teamBuilder.import.importing') : t('teamBuilder.import.confirm', { count: importPreview.importable.length }) }}
              </BaseButton>
            </template>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- ═══ 可復原提示 ═══ -->
    <BaseToast
      :message="undoToast?.restore && (generatorOpen || starterOpen || screenshotOpen) ? '' : undoToast?.message || ''"
      :action-label="undoToast?.restore ? t('teamBuilder.undo') : ''"
      closable
      @action="runUndo"
      @close="dismissUndo"
      @pause="pauseUndo"
      @resume="resumeUndo"
    />

    <ShareTeamModal :visible="saveTeamOpen" @close="saveTeamOpen = false" />
    <ScreenshotTeamImport
      :open="screenshotOpen"
      :all-pokemon="allPokemon"
      :all-items="allItems"
      :busy="screenshotApplying"
      @close="screenshotOpen = false"
      @confirm="confirmScreenshot"
    />
    <SaveSetModal :open="saveSetOpen" :member="active" @close="saveSetOpen = false" @saved="onSetSaved" />
    <SavedSetsPicker
      :open="setPickerOpen"
      :pokemon="active.pokemon"
      :is-blocked="(p) => inTeamSlot(p) >= 0"
      @close="setPickerOpen = false"
      @pick="pickSavedSet"
    />

    <ToolInfoPanel section-key="teamBuilder" />
  </div>
</template>

<style scoped>
/* ═══ 頁首 ═══ */
.page-header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 12px;
}

.save-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.save-status .material-symbols-rounded { font-size: 16px; }
.save-status-saved .material-symbols-rounded { color: var(--success); }
.save-status-error { color: var(--danger); font-weight: 600; }

/* ═══ 編輯區載入中（骨架） ═══ */
.builder-loading {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 340px;
  gap: 24px;
}

.builder-loading-block {
  min-height: 420px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: linear-gradient(90deg, var(--bg-card) 0%, var(--bg-card-hover) 50%, var(--bg-card) 100%);
  background-size: 200% 100%;
  animation: builderShimmer 1.4s ease-in-out infinite;
}

.builder-loading-text {
  position: absolute;
  top: 24px;
  left: 24px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

@keyframes builderShimmer {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .builder-loading-block { animation: none; }
}

@media (max-width: 1024px) {
  .builder-loading { grid-template-columns: 1fr; }
  .builder-loading-side { display: none; }
}

.duplicate-warning {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -12px 0 24px;
  padding: 12px 16px;
  border: 1px solid rgba(245, 158, 11, 0.4);
  border-radius: var(--radius-sm);
  background: rgba(245, 158, 11, 0.1);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}

.duplicate-warning .material-symbols-rounded { color: var(--warning); font-size: 20px; }

/* ═══ 匯入 Showdown ═══ */
.modal-content.import-modal { max-width: 560px; max-height: 88vh; max-height: 88dvh; }
.import-modal .picker-close { min-width: 44px; min-height: 44px; }

.import-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  overflow-y: auto;
}

.import-desc,
.import-empty {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.6;
}

.import-textarea {
  width: 100%;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--fs-sm);
  line-height: 1.5;
  resize: vertical;
}

.import-textarea:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}
@media (max-width: 768px) {
  .import-textarea { font-size: 16px; max-height: 32dvh; }
}

.import-preview-title {
  margin: 0 0 8px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.import-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.import-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}

.import-row-icon { font-size: 18px; color: var(--success); }
.import-row.skipped .import-row-icon { color: var(--danger); }

.import-row-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--fs-sm);
}

.import-row.skipped strong { text-decoration: line-through; color: var(--text-muted); }

.import-row-meta,
.import-row-note {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.import-row:not(.skipped) .import-row-note { color: var(--warning); }

.import-replace-note,
.import-result-title {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.import-replace-note .material-symbols-rounded,
.import-result-title .material-symbols-rounded { font-size: 18px; }

.import-result-title { color: var(--text-primary); font-weight: 600; }

.import-notes {
  margin: 0;
  padding-left: 20px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.7;
}

.import-error { margin: 0; color: var(--danger); font-size: var(--fs-sm); }

.import-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--border);
}

.import-btn-primary {
  border-color: var(--accent);
  background: var(--accent-strong);
  color: var(--on-accent);
}

/* ═══ 頂部 Slots ═══ */
.team-slots {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
  margin-bottom: 28px;
}

.slot-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 16px 8px 12px;
  background: var(--bg-card);
  border: 2px solid transparent;
  border-radius: var(--radius);
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease, opacity 0.2s ease;
  min-height: 120px;
  justify-content: center;
}

.slot-card:hover {
  background: var(--bg-card-hover);
  border-color: var(--border-light);
}

.slot-card.active {
  border-color: var(--accent);
  box-shadow: inset 0 -4px var(--arena-track);
}

.slot-card.empty:not(.active) {
  border-style: dashed;
  border-color: var(--border-light);
}
.slot-card { min-width: 0; overflow-wrap: anywhere; }
.slot-card.active { background: linear-gradient(115deg, transparent 65%, var(--accent-soft) 65%), var(--arena-surface); }
.slot-card.active .slot-plus, .slot-card.active .slot-label { color: var(--accent-text); }
.slot-select { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; border-radius: inherit; background: none; }
.slot-clear { z-index: 2; }
.slot-types { flex-wrap: wrap; justify-content: center; }

.slot-img {
  width: 52px;
  height: 52px;
  object-fit: contain;
  image-rendering: pixelated;
}

.slot-name {
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--text-primary);
  text-align: center;
  line-height: 1.2;
}

.slot-types {
  display: flex;
  gap: 3px;
}

.slot-type-badge {
  font-size: 0.58rem !important;
  padding: 1px 6px !important;
}

.slot-clear {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: rgba(255,60,60,0.15);
  color: var(--danger);
  font-size: 16px;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s, background 0.15s;
}

/* 視覺 28px，點擊範圍擴大到 44px（WCAG 2.5.5） */
.slot-clear::before {
  content: '';
  position: absolute;
  inset: -8px;
}

.slot-card:hover .slot-clear,
.slot-card:focus-within .slot-clear,
.slot-clear:focus-visible { opacity: 1; }

.slot-clear:hover { background: rgba(255,60,60,0.28); }

.slot-clear:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* 觸控裝置沒有 hover，移除鈕要一直看得到 */
@media (hover: none) {
  .slot-clear { opacity: 1; }
}

.slot-clear .material-symbols-rounded { font-size: 16px; }

.slot-plus {
  font-size: 32px;
  color: var(--text-muted);
}

.slot-label {
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

/* ═══ 主內容 ═══ */
.builder-body {
  display: grid;
  grid-template-columns: 1fr 340px;
  gap: 24px;
  align-items: start;
}

/* ═══ 左側編輯面板 ═══ */
.editor-panel {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 24px;
  min-height: 400px;
}

.editor-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  margin-bottom: 20px;
}

.editor-avatar {
  width: 72px;
  height: 72px;
  object-fit: contain;
  image-rendering: pixelated;
  background: var(--bg-glass);
  border-radius: var(--radius-sm);
  padding: 4px;
}

.editor-pokemon-name {
  font-size: var(--fs-xl);
  font-weight: 700;
  margin-bottom: 4px;
}

.editor-types {
  display: flex;
  gap: 6px;
}

.vgc-meta-compact {
  margin-bottom: 18px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.03);
}

.vgc-meta-compact-title {
  margin: 0 0 8px;
  font-size: var(--fs-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.35px;
  color: var(--text-muted);
}

.vgc-meta-compact-muted,
.vgc-meta-compact-err {
  margin: 0;
  font-size: var(--fs-sm);
}

.vgc-meta-compact-muted {
  color: var(--text-muted);
}

.vgc-meta-compact-err {
  color: var(--danger);
}

.vgc-bring-line {
  margin: 0 0 8px;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.vgc-mini-block {
  margin-top: 8px;
}

.vgc-mini-label {
  display: block;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 4px;
}

.vgc-mini-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.vgc-mini-list li {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}

.vgc-mini-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vgc-mini-rate {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  color: var(--accent-text);
  font-weight: 600;
}

/* ═══ 特性選擇 ═══ */
.ability-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 16px;
  padding: 10px 14px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.ability-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.ability-section-label {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.ability-options {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.ability-option {
  padding: 5px 14px;
  border-radius: var(--radius-xl);
  font-size: var(--fs-sm);
  font-weight: 500;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.ability-option:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-primary);
  border-color: var(--border-light);
}

.ability-option.selected {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent-text);
  font-weight: 600;
}

.ability-option:disabled {
  cursor: default;
  opacity: 1;
}

.ability-desc {
  margin: 0;
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--text-muted);
  padding: 2px 0 0;
}

.slot-ability {
  font-size: var(--fs-2xs);
  color: var(--text-muted);
  text-align: center;
  line-height: 1.2;
}

.slot-status {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: var(--fs-2xs);
  font-weight: 600;
  line-height: 1.2;
}

.slot-status .material-symbols-rounded { font-size: 13px; }
.slot-status.is-incomplete { color: var(--warning); }
.slot-status.is-complete { color: var(--success); }

.editor-checklist {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  margin: 8px 0 0;
  font-size: var(--fs-sm);
  line-height: 1.4;
}

.editor-checklist .material-symbols-rounded { font-size: 16px; }
.editor-checklist.is-incomplete { color: var(--warning); }
.editor-checklist.is-complete { color: var(--success); }

/* ═══ 隊伍摘要列 ═══ */
.summary-bar {
  position: sticky;
  top: 72px;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: -12px 0 24px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
}

.empty-actions { position: static; }
.starter-note { flex: 1 0 100%; margin: 0; color: var(--text-secondary); }
.starter-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: -12px 0 24px;
  padding: 12px;
  background: var(--bg-secondary);
  border-left: 3px solid var(--info);
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
}
.starter-banner > :first-child { flex: 1 1 200px; }

.summary-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 4px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  cursor: pointer;
  transition: border-color 0.15s;
}

.summary-chip .material-symbols-rounded { font-size: 18px; color: var(--text-muted); }
button.summary-chip:hover,
button.summary-chip:focus-visible { border-color: var(--accent); }
.summary-chip-static { cursor: default; }
.summary-chip.is-warn .material-symbols-rounded { color: var(--warning); }

.summary-details {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  min-height: 36px;
  padding: 4px 8px;
  border: none;
  background: transparent;
  color: var(--accent-text);
  font-size: var(--fs-sm);
  font-weight: 600;
  cursor: pointer;
}

.summary-details .material-symbols-rounded { font-size: 16px; }

/* 從摘要列跳到分析區時，別被固定的導覽列與摘要列蓋住 */
.synergy-toggle { scroll-margin-top: 160px; }

.summary-chip:focus-visible,
.summary-details:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 768px) {
  /* 手機版畫面矮，摘要列不固定，避免擋住編輯區 */
  .summary-bar { position: static; box-shadow: none; }
  .summary-details { margin-left: 0; }
}

/* ═══ 編輯分頁 ═══ */
.edit-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 12px;
  overflow-x: auto;
  scrollbar-width: none;
}

.edit-tab {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 5px;
  min-height: 40px;
  white-space: nowrap; /* 避免「招式」被拆成兩行 */
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--text-muted);
  background: none;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.edit-tab:hover { color: var(--text-secondary); background: var(--bg-glass); }
.edit-tab.active { color: var(--accent-text); background: var(--accent-soft); }
.edit-tab .material-symbols-rounded { font-size: 18px; }

.edit-tab:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 480px) {
  .edit-tab { padding: 8px 12px; }
}

/* ═══ 性格 ═══ */
.nature-section {
  margin-bottom: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.nature-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 14px;
  background: var(--bg-glass);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}

.nature-toggle-label { font-weight: 600; white-space: nowrap; }

.nature-current-tag {
  white-space: nowrap;
  padding: 2px 10px;
  border-radius: var(--radius-xl);
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: var(--fs-xs);
  font-weight: 600;
}

.nature-effect-tag {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  margin-left: auto;
}

.toggle-arrow {
  transition: transform 0.2s;
  font-size: 20px;
}

.toggle-arrow.open { transform: rotate(180deg); }

.common-natures {
  container-type: inline-size;
  padding: 10px 12px 12px;
  border-top: 1px solid var(--border);
  font-size: var(--fs-xs);
  color: var(--text-secondary);
}
.common-natures h3 { margin-bottom: 6px; font-size: inherit; font-weight: 600; }
.nature-choices { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.nature-choices button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-height: 40px;
  padding: 6px 10px;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  background: var(--bg-glass);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-xs);
}
.nature-rate { color: var(--text-secondary); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.nature-choices button:hover { border-color: var(--accent-text); }
.nature-choices button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 1px; }
.nature-choices button[aria-pressed="true"] {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent-text);
}
@container (max-width: 420px) {
  .nature-choices button { flex-direction: column; justify-content: center; gap: 2px; padding: 5px 1px; font-size: var(--fs-xs); }
}

.nature-body {
  padding: 12px;
  border-top: 1px solid var(--border);
}

@media (max-width: 480px) {
  .nature-toggle { flex-wrap: wrap; gap: 4px 8px; padding: 8px 12px; }
  .nature-toggle .toggle-arrow { margin-left: auto; }
  .nature-effect-tag { order: 1; width: 100%; text-align: left; }
  .nature-body { padding: 6px; overflow-x: auto; }
  .nature-body :deep(.nature-panel) { padding: 0; border: 0; }
  .nature-body :deep(.nature-panel-header) { display: none; }
  .nature-body :deep(.nature-grid) {
    grid-template-columns: 38px repeat(5, minmax(0, 1fr));
    gap: 3px;
  }
  .nature-body:lang(en) :deep(.nature-grid) {
    grid-template-columns: 60px repeat(5, minmax(58px, 1fr));
  }
  .nature-body:lang(en) :deep(.nature-row-head) {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--bg-secondary);
  }
}

/* ═══ EV ═══ */
.ev-remaining {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 16px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  margin-bottom: 4px;
}

.ev-base-total strong { color: var(--text-primary); font-variant-numeric: tabular-nums; }

.stepper-legend {
  margin: 0 0 12px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
}

.stat-row-head {
  color: var(--text-muted);
  font-size: var(--fs-2xs);
  font-weight: 600;
}

.stat-row-head .stat-actual { font-size: var(--fs-2xs); font-weight: 600; color: var(--text-muted); }
.stat-head-points { text-align: center; }

@media (max-width: 768px) {
  /* 手機版步進器獨立一行，標頭的「能力點數」沒有對應欄位 */
  .stat-head-points { display: none; }
}

.ev-remaining strong { color: var(--accent-text); }
.ev-remaining strong.zero { color: var(--text-muted); }

.stat-rows { display: flex; flex-direction: column; gap: 8px; }

.stat-row {
  display: grid;
  grid-template-columns: minmax(52px, auto) 34px 1fr 38px auto;
  align-items: center;
  gap: 8px;
}

.stat-label-wrap {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.stat-label { font-size: var(--fs-xs); font-weight: 600; }

.nature-trend {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.nature-trend .material-symbols-rounded {
  font-size: 16px;
  font-variation-settings: 'FILL' 1;
}

.nature-trend-up { color: var(--success); }

.nature-trend-down { color: var(--danger); }
.stat-base { font-size: var(--fs-xs); color: var(--text-muted); text-align: right; }

.stat-bar-track {
  height: 10px;
  background: rgba(255,255,255,0.05);
  border-radius: var(--radius-xs);
  overflow: hidden;
}

.stat-bar-fill {
  height: 100%;
  border-radius: var(--radius-xs);
  transition: width 0.3s ease;
}

.stat-actual {
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-primary);
  text-align: right;
}

/* ═══ 招式插槽 ═══ */
.move-slots {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 16px;
}

.move-slot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
  min-height: 60px;
}

.move-slot:hover {
  border-color: var(--border-light);
  background: var(--bg-elevated);
}

.move-type-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  padding: 0 !important;
  font-size: 0 !important;
}

.move-slot-info { flex: 1; min-width: 0; }

.move-slot-name {
  display: block;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.move-slot-meta {
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.move-slot-clear {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(255,60,60,0.1);
  color: var(--danger);
}

.move-slot-clear .material-symbols-rounded { font-size: 14px; }

.move-slot-empty-icon {
  font-size: 24px;
  color: var(--text-muted);
}

.move-slot-empty-text {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

/* ═══ 持有物 ═══ */
.item-current {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  margin-bottom: 12px;
}

.item-current-name {
  display: block;
  font-weight: 700;
  font-size: var(--fs-md);
  color: var(--text-primary);
}

.item-current-en {
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.item-current-effect {
  margin-top: 6px;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  line-height: 1.5;
}

.item-current-info { flex: 1; }

.item-clear-btn {
  padding: 6px;
  border-radius: var(--radius-sm);
  background: rgba(255,60,60,0.1);
  color: var(--danger);
}

.item-none {
  padding: 20px;
  text-align: center;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.btn-pick-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 10px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 500;
  justify-content: center;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.btn-pick-item:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}

/* ═══ Picker 共用 ═══ */
.picker-panel {
  margin-top: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  overflow: hidden;
}

.picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
}

.picker-header h3 {
  font-size: var(--fs-sm);
  font-weight: 600;
}

.picker-close {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-muted);
}

.picker-close:hover { background: var(--bg-glass); color: var(--text-primary); }
.picker-close .material-symbols-rounded { font-size: 18px; }

.picker-toolbar {
  display: flex;
  gap: 0;
  border-bottom: 1px solid var(--border);
}

.picker-search {
  flex: 1;
  padding: 10px 14px;
  background: var(--bg-glass);
  border: none;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  outline: none;
}

.picker-search::placeholder { color: var(--text-muted); }

.picker-sort-select {
  padding: 6px 10px;
  background: var(--bg-glass);
  border: none;
  border-left: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: var(--fs-xs);
  outline: none;
  cursor: pointer;
  white-space: nowrap;
}

.picker-duplicate-hint {
  margin: 0;
  padding: 8px 14px;
  font-size: var(--fs-sm);
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  border-bottom: 1px solid var(--border);
}

.picker-list {
  max-height: 280px;
  overflow-y: auto;
}

.picker-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  cursor: pointer;
  transition: background 0.15s;
  font-size: var(--fs-sm);
}

.picker-item:hover,
.picker-item.is-active { background: var(--bg-glass); }

/* 鍵盤目前所在的項目，不只靠底色，左側加一條強調線 */
.picker-item.is-active { box-shadow: inset 3px 0 0 var(--accent); }

.picker-item-usage {
  margin-left: auto;
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: var(--fs-2xs);
  font-weight: 700;
  white-space: nowrap;
}

.picker-item-usage + .picker-item-cat { margin-left: 0; }

.picker-header-sub {
  margin-left: 8px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 500;
}

/* 彈窗內的清單撐滿剩餘高度 */
.move-picker-modal { max-width: 600px; }
.modal-content .picker-list {
  flex: 1;
  min-height: 0;
  max-height: none;
}

.picker-item-type {
  font-size: var(--fs-2xs) !important;
  padding: 1px 8px !important;
  flex-shrink: 0;
}

.picker-item-name { flex: 1; font-weight: 500; color: var(--text-primary); }
.picker-item-cat { color: var(--text-muted); font-size: var(--fs-xs); }
.picker-item-power { color: var(--text-secondary); font-size: var(--fs-xs); width: 28px; text-align: right; }
.picker-item-pp { color: var(--text-muted); font-size: var(--fs-2xs); width: 42px; }

.picker-empty {
  padding: 24px;
  text-align: center;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.item-cat-tag {
  font-size: var(--fs-2xs) !important;
  background: var(--bg-glass);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}

/* ═══ 彈窗 ═══ */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0,0,0,0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.modal-content {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  width: 100%;
  max-width: 480px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: var(--shadow-lg);
}

/* 固定高度：彈窗垂直置中，若高度隨結果數縮短，搜尋框會跟著往下跳 */
.picker-modal { height: 80vh; }
.picker-modal > .picker-search { flex: none; }

/* ═══ 空位編輯 ═══ */
.empty-editor {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 196px;
}

.editor-header-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  margin-left: auto;
}

.btn-add-pokemon {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 28px;
  background: var(--accent-soft);
  border: 2px dashed var(--accent);
  border-radius: var(--radius);
  color: var(--accent-text);
  font-size: var(--fs-md);
  font-weight: 600;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.btn-add-pokemon:hover {
  background: var(--accent-strong);
  color: var(--on-accent);
  border-style: solid;
}

/* ═══ 右側 Synergy ═══ */
.synergy-panel {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 20px;
  position: sticky;
  top: 88px;
  max-height: calc(100vh - 104px);
  overflow-y: auto;
}

.synergy-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-md);
  font-weight: 700;
  margin-bottom: 16px;
}

.synergy-title .material-symbols-rounded { font-size: 22px; color: var(--accent-text); }

.synergy-title-text {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.synergy-summary-line {
  font-size: var(--fs-xs);
  font-weight: 500;
  color: var(--text-muted);
  line-height: 1.3;
}

.synergy-toggle {
  width: 100%;
  background: transparent;
  color: var(--text-primary);
  border: none;
  padding: 0;
  text-align: left;
  cursor: pointer;
}

.synergy-chevron {
  margin-left: auto;
  font-size: 20px !important;
  color: var(--text-muted) !important;
  transition: transform 0.2s ease;
}

.synergy-chevron.open {
  transform: rotate(180deg);
}

.synergy-empty {
  text-align: center;
  color: var(--text-muted);
  padding: 20px;
  font-size: var(--fs-sm);
}

.synergy-warnings {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.synergy-warn-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(255, 60, 60, 0.08);
  border: 1px solid rgba(255, 60, 60, 0.2);
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  color: var(--eff-weak);
  line-height: 1.4;
}

.warn-icon { font-size: 18px; color: var(--danger); flex-shrink: 0; }

.warn-type-badge {
  font-size: var(--fs-2xs) !important;
  padding: 1px 8px !important;
  vertical-align: middle;
}

.synergy-ok {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  background: rgba(98, 188, 90, 0.08);
  border: 1px solid rgba(98, 188, 90, 0.2);
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  color: var(--eff-good);
  margin-bottom: 16px;
}

.synergy-ok .material-symbols-rounded { font-size: 20px; }

.synergy-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.synergy-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 4px;
  border-radius: var(--radius-xs);
  background: var(--bg-glass);
  border: 1px solid transparent;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s, transform 0.15s, opacity 0.15s;
}

.synergy-cell.cell-danger {
  background: rgba(255, 60, 60, 0.1);
  border-color: rgba(255, 60, 60, 0.25);
}

.synergy-cell.cell-good {
  background: rgba(98, 188, 90, 0.06);
  border-color: rgba(98, 188, 90, 0.15);
}

.synergy-type-badge {
  font-size: 0.56rem !important;
  padding: 1px 7px !important;
}

.synergy-counts {
  display: flex;
  gap: 3px;
  flex-wrap: wrap;
  justify-content: center;
}

.cnt {
  font-size: var(--fs-2xs);
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--radius-xs);
}

.cnt-weak { background: rgba(255,60,60,0.15); color: var(--eff-weak); }
.cnt-resist { background: rgba(74,144,217,0.15); color: var(--eff-resist); }
.cnt-immune { background: rgba(180,180,180,0.12); color: var(--eff-immune); }

.synergy-divider {
  border: none;
  border-top: 1px solid var(--border);
  margin: 16px 0;
}

.coverage-grid { display: flex; flex-wrap: wrap; gap: 5px; }
.badge-dim { opacity: 0.2; }
.ov-type-badge { font-size: var(--fs-xs); padding: 3px 8px; border-radius: var(--radius-xs); }
.coverage-note { margin-top: 10px; font-size: var(--fs-xs); color: var(--text-muted); }

.meta-matchup-block {
  margin-top: 12px;
}

.meta-guidance {
  margin-top: 6px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
}

.meta-guidance-line {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  line-height: 1.4;
}

.meta-guidance-line.subtle {
  margin-top: 4px;
  color: var(--text-muted);
}

.meta-matchup-heading {
  margin: 0 0 8px;
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-secondary);
}

.meta-matchup-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.meta-matchup-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
}

.meta-matchup-item.good {
  background: rgba(98, 188, 90, 0.08);
  border-color: rgba(98, 188, 90, 0.25);
}

.meta-matchup-item.warn {
  background: rgba(255, 120, 60, 0.09);
  border-color: rgba(255, 120, 60, 0.2);
}

.meta-matchup-item-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.meta-species-name {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.meta-rate {
  font-size: var(--fs-xs);
  color: var(--accent-text);
  font-weight: 700;
}

.meta-moves-line {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  line-height: 1.35;
}

.meta-threatened-line {
  margin: 2px 0 0;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  line-height: 1.35;
}

.meta-more-btn {
  margin-top: 6px;
  align-self: center;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--fs-xs);
  font-weight: 600;
}

.meta-more-btn:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}

/* ═══ 響應式 ═══ */
@media (max-width: 1024px) {
  .builder-body {
    grid-template-columns: 1fr;
  }

  .synergy-panel {
    position: static;
    max-height: none;
    overflow: visible;
  }
}

@media (max-width: 768px) {
  .team-slots {
    grid-template-columns: repeat(3, 1fr);
  }

  .move-slots {
    grid-template-columns: 1fr;
  }

  .stat-row {
    grid-template-columns: minmax(48px, auto) 30px 1fr 34px;
    gap: 6px;
  }

  .stat-stepper {
    grid-column: 1 / -1;
    justify-content: center;
    margin-top: 2px;
  }

  .synergy-grid {
    grid-template-columns: repeat(3, 1fr);
  }

  .synergy-title {
    margin-bottom: 10px;
  }

  .synergy-summary-line {
    font-size: var(--fs-2xs);
    max-width: 220px;
  }

  .meta-matchup-item {
    padding: 8px;
  }

  .meta-species-name {
    font-size: var(--fs-xs);
  }

  .synergy-panel {
    padding: 14px;
  }

  .meta-more-btn {
    width: 100%;
  }
}

.editor-panel.vacant {
  min-height: 0;
  background: linear-gradient(112deg, transparent 72%, var(--accent-soft) 72% 74%, transparent 74% 75%, var(--accent-soft) 75%),
              var(--arena-dots), var(--arena-base);
}
.empty-editor { isolation: isolate; position: relative; }
.empty-editor::before {
  position: absolute; content: ''; width: 180px; height: 180px; border-radius: 50%;
  border: 10px solid var(--border); z-index: -1;
  background: radial-gradient(circle, var(--arena-base) 20%, var(--border) 21% 30%, transparent 31%),
              linear-gradient(transparent 47%, var(--border) 47% 53%, transparent 53%);
}
.empty-editor .btn-add-pokemon { color: white; border: none; background: var(--accent-strong); }
.empty-editor .btn-add-pokemon:hover { background: var(--danger-strong); }
@media (max-width: 768px) {
  .team-builder :deep(.ph-actions) { width: 100%; }
  .page-header-actions { width: 100%; gap: 8px; }
  .page-header-actions .btn { flex: 1 1 42%; white-space: normal; padding: 6px; }
  .save-status { flex-basis: 100%; }
  .team-slots { gap: 8px; margin-bottom: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .team-slots .slot-card { padding: 8px 4px; gap: 3px; }
  .slot-card.empty { min-height: 76px; }
  .editor-panel { min-width: 0; padding: 14px; }
  .builder-body { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .empty-editor { min-height: 126px; }
  .empty-editor::before { width: 120px; height: 120px; border-width: 6px; }
  .slot-types .slot-type-badge { padding-inline: 5px; }
  .slot-card .slot-name { max-width: 100%; white-space: normal; }
}
</style>
