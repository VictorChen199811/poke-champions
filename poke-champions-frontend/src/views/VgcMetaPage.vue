<script setup>
import BaseButton from '../components/ui/BaseButton.vue'
import { useTeamStore } from '../composables/useTeamStore'
import { useBattlePreference } from '../composables/useBattlePreference'
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import BaseModal from '../components/ui/BaseModal.vue'
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PokemonQuickActions from '../components/PokemonQuickActions.vue'
import { useLocalePath } from '../composables/useLocalePath'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { moveRosterApi } from '../api/moveRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { resolveBaseForm } from '../utils/pokemonHandoff'
import { buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import { getMoveLookupMap, localizedMoveLabelFromMeta, metaStringLookupKeys } from '../utils/moveCatalog'
import { getItemLookupMap, itemFromMetaLabel, localizedItemLabelFromMeta } from '../utils/itemCatalog'
import { getAbilityLookupMap, localizedAbilityLabelFromMeta } from '../utils/abilityCatalog'
import { localizedName, localizedDescription } from '../utils/localizedName'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import ItemIcon from '../components/ItemIcon.vue'
import { isOpggMetaSource, normalizeBattleMode, rankedSourceLabel, vgcMetaApi } from '../api/vgcMeta'
import RankedSourceAttribution from '../components/RankedSourceAttribution.vue'

const { t, locale } = useI18n()
const { teamMembers } = useTeamStore()
const route = useRoute()
const router = useRouter()
const { localePath } = useLocalePath()
const { fetchSnapshot } = useVgcMetaCached()
const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const FORMAT_OPTIONS = [...new Set(['M-A', 'M-B', 'M-C', VGC_FORMAT])]
const rankedSource = isOpggMetaSource()

const loading = ref(true)
const error = ref('')
const format = ref(VGC_FORMAT)
const battleMode = ref(normalizeBattleMode(route.query.mode, useBattlePreference().mode.value))
const snapshot = ref(null)
/** 雙打積分排名並列的 Limitless 賽事採用率（隊伍中有帶的比例，不是每場出場率） */
const tournamentBring = ref(null)
const usageSort = ref('rank')
const activeTab = ref('usage')

const selectedSpeciesId = ref(null)
const detailLoading = ref(false)
const detailData = ref(null)
const detailError = ref('')
const detailSectionsOpen = ref({
  abilities: true,
  moves: true,
  items: true,
  teammates: true,
})
let detailReqId = 0

const searchQuery = ref('')
const usageTypeFilter = ref(null)
const slugMap = ref(new Map())
const teamSpecies = computed(() => resolveBaseForm([...slugMap.value.values()], speciesPokemon(selectedSpeciesId.value)))
const moveLookup = ref(null)
const itemLookup = ref(null)
const abilityLookup = ref(null)

const tabs = computed(() => {
  const usage = { id: 'usage', label: t(rankedSource ? 'vgcMetaPage.usageTitle' : 'vgcMetaPage.usageTitle'), icon: 'leaderboard' }
  // 積分來源：招式分頁改用 Smogon 每月統計（全環境招式使用率）
  if (rankedSource) return [usage, { id: 'moves', label: t('vgcMetaPage.movesUsageTitle'), icon: 'bolt' }]
  return [
    usage,
    { id: 'moves', label: t('vgcMetaPage.movesTitle'), icon: 'bolt' },
    { id: 'items', label: t('vgcMetaPage.itemsTitle'), icon: 'backpack' },
  ]
})

function normalizeTab(tab) {
  const v = String(tab || '').toLowerCase()
  if (rankedSource) return v === 'moves' ? 'moves' : 'usage'
  if (v === 'moves' || v === 'items' || v === 'usage') return v
  return 'usage'
}

function defaultTabFromRoute() {
  return normalizeTab(route.query.tab)
}

const speciesBring = computed(() => {
  if (rankedSource) {
    const rows = snapshot.value?.speciesRankings
    if (!Array.isArray(rows)) return []
    return rows.slice().sort((a, b) => (Number(a.rank) || 9999) - (Number(b.rank) || 9999))
  }
  const rows = snapshot.value?.speciesBring
  if (!Array.isArray(rows)) return []
  return rows.slice().sort((a, b) => b.bringRate - a.bringRate)
})

const showTournamentRate = computed(
  () => rankedSource && battleMode.value === 'double' && (tournamentBring.value?.speciesBring?.length ?? 0) > 0,
)

const tournamentRateMap = computed(() => {
  const map = new Map()
  for (const row of tournamentBring.value?.speciesBring || []) {
    const id = String(row.speciesId || '').toLowerCase()
    if (id) map.set(id, Number(row.bringRate) || 0)
  }
  return map
})

/** 積分排名列的是基本型態；Limitless 可能把 Mega 分開記（如 charizard-mega-y），沒有完全相符時合併 Mega 型態。 */
function tournamentRateFor(speciesId) {
  if (!showTournamentRate.value) return null
  const id = String(speciesId || '').toLowerCase()
  if (!id) return null
  const map = tournamentRateMap.value
  if (map.has(id)) return map.get(id)
  let sum = 0
  let found = false
  for (const [k, v] of map) {
    if (k.startsWith(`${id}-mega`)) {
      sum += v
      found = true
    }
  }
  return found ? Math.min(sum, 1) : 0
}

const tournamentWindowDays = computed(() => {
  const start = new Date(tournamentBring.value?.windowStart)
  const end = new Date(tournamentBring.value?.windowEnd)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  return Math.max(1, Math.round((end - start) / 86_400_000))
})

async function loadTournamentBring() {
  if (!rankedSource || battleMode.value !== 'double') return
  if (tournamentBring.value) return
  try {
    const res = await vgcMetaApi.getTournamentBring({ format: VGC_FORMAT })
    tournamentBring.value = res.data
  } catch {
    tournamentBring.value = null
  }
}

const filteredSpecies = computed(() => {
  let rows = speciesBring.value
  if (showTournamentRate.value && usageSort.value === 'tournament') {
    rows = rows
      .map((row, idx) => ({ row, idx, rate: tournamentRateFor(row.speciesId) ?? 0 }))
      .sort((a, b) => b.rate - a.rate || a.idx - b.idx)
      .map((x) => x.row)
  }
  const typeF = usageTypeFilter.value
  if (typeF) {
    rows = rows.filter((row) =>
      speciesTypeNames(row.speciesId).some((t) => t.toLowerCase() === typeF.toLowerCase()),
    )
  }
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((row) => {
    const name = speciesDisplayName(row.speciesId).toLowerCase()
    const id = (row.speciesId || '').toLowerCase()
    return name.includes(q) || id.includes(q)
  })
})

/** 積分模式的招式分頁：Smogon 全環境招式使用率（rate = 攜帶此招式的寶可夢比例） */
const smogonMoves = ref(null)
const smogonLoading = ref(false)
const smogonError = ref('')
let smogonReqId = 0

async function loadSmogonMoves() {
  if (!rankedSource) return
  const mode = battleMode.value
  if (smogonMoves.value?.battleMode === mode) return
  const id = (smogonReqId += 1)
  smogonLoading.value = true
  smogonError.value = ''
  try {
    const { data } = await vgcMetaApi.getSmogonMoves({ battleMode: mode })
    if (id !== smogonReqId) return
    smogonMoves.value = data
  } catch (e) {
    if (id !== smogonReqId) return
    smogonMoves.value = null
    smogonError.value = e?.response?.data?.message || e?.message || t('vgcMetaPage.loadError')
  } finally {
    if (id === smogonReqId) smogonLoading.value = false
  }
}

const smogonSummary = computed(() => {
  const d = smogonMoves.value
  if (!d?.formatId) return ''
  return t('vgcMetaPage.smogonSummary', {
    month: d.month,
    format: d.formatId,
    rating: d.rating,
    n: Number(d.battles || 0).toLocaleString(),
  })
})

const allMoves = computed(() => {
  if (rankedSource) {
    const rows = smogonMoves.value?.moves
    if (!Array.isArray(rows)) return []
    return rows.map((r) => ({ moveName: r.moveName, rate: Number(r.rate) || 0, totalPresence: Number(r.rate) || 0 }))
  }
  const rows = snapshot.value?.speciesMoves
  if (!Array.isArray(rows)) return []
  const moveMap = new Map()
  for (const row of rows) {
    const key = row.moveName
    if (!key) continue
    const existing = moveMap.get(key)
    if (existing) {
      existing.totalPresence += row.presenceNumerator
      existing.totalSamples += row.presenceDenominator
      existing.speciesCount += 1
    } else {
      moveMap.set(key, {
        moveName: key,
        totalPresence: row.presenceNumerator,
        totalSamples: row.presenceDenominator,
        speciesCount: 1,
      })
    }
  }
  return Array.from(moveMap.values())
    .map((m) => ({ ...m, avgRate: m.totalSamples > 0 ? m.totalPresence / m.totalSamples : 0 }))
    .sort((a, b) => b.totalPresence - a.totalPresence)
})

const moveSearchQuery = ref('')
const moveTypeFilter = ref(null)
const moveCategoryFilter = ref('')
const moveSortKey = ref('presence')
const moveSortDir = ref('desc')
const expandedMove = ref(null)
const moveLearners = ref([])
const learnersLoading = ref(false)
const showAllLearners = ref(false)
const LEARNERS_PREVIEW_COUNT = 5

const ALL_TYPES = [
  'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice',
  'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug',
  'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
]
const categories = ['PHYSICAL', 'SPECIAL', 'STATUS']
const MOVE_TYPE_ORDER = ALL_TYPES.map((t) => t.toLowerCase())

function moveTypeName(moveName) {
  const map = moveLookup.value
  if (!map || map.size === 0) return null
  for (const k of metaStringLookupKeys(moveName)) {
    const hit = map.get(k)
    if (hit) return hit.typeName || hit.type?.name || null
  }
  return null
}

function localizedTypeName(eng) {
  void locale.value
  const map = moveLookup.value
  if (!map || map.size === 0) return eng
  for (const m of map.values()) {
    const tName = m.typeName || m.type?.name
    if (tName && tName.toLowerCase() === eng.toLowerCase()) {
      const tObj = m.type
      if (!tObj) return eng
      if (locale.value === 'zh-TW') return tObj.chineseName || eng
      if (locale.value === 'ja') return tObj.japaneseName || eng
      return eng
    }
  }
  return eng
}

function moveMeta(moveName) {
  const map = moveLookup.value
  if (!map || map.size === 0) return null
  for (const k of metaStringLookupKeys(moveName)) {
    const hit = map.get(k)
    if (hit) return hit
  }
  return null
}

function moveCategory(moveName) {
  return String(moveMeta(moveName)?.category || 'STATUS').toUpperCase()
}

function moveDescription(moveName) {
  return localizedDescription(moveMeta(moveName))
}

function moveStat(moveName, key) {
  const value = moveMeta(moveName)?.[key]
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function compareNullable(a, b, dir = 'asc') {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (a < b) return dir === 'asc' ? -1 : 1
  if (a > b) return dir === 'asc' ? 1 : -1
  return 0
}

function moveCategoryOrder(cat) {
  const order = { PHYSICAL: 0, SPECIAL: 1, STATUS: 2 }
  return order[String(cat || '').toUpperCase()] ?? 99
}

function moveTypeOrder(typeName) {
  const idx = MOVE_TYPE_ORDER.indexOf(String(typeName || '').toLowerCase())
  return idx >= 0 ? idx : 999
}

function toggleMoveSort(key) {
  if (moveSortKey.value === key) {
    moveSortDir.value = moveSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    moveSortKey.value = key
    moveSortDir.value = ['power', 'accuracy', 'pp', 'presence'].includes(key) ? 'desc' : 'asc'
  }
}

const filteredMoves = computed(() => {
  const q = moveSearchQuery.value.trim().toLowerCase()
  const typeF = moveTypeFilter.value
  const categoryF = moveCategoryFilter.value
  let rows = allMoves.value
  if (typeF) {
    rows = rows.filter((r) => {
      const t = moveTypeName(r.moveName)
      return t && t.toLowerCase() === typeF.toLowerCase()
    })
  }
  if (categoryF) {
    rows = rows.filter((r) => moveCategory(r.moveName) === categoryF)
  }
  if (q) {
    rows = rows.filter((r) => {
      const label = moveDisplay(r.moveName).toLowerCase()
      const id = (r.moveName || '').toLowerCase()
      const desc = moveDescription(r.moveName).toLowerCase()
      return label.includes(q) || id.includes(q) || desc.includes(q)
    })
  }
  return rows.slice().sort((a, b) => {
    const key = moveSortKey.value
    const dir = moveSortDir.value
    let cmp = 0
    switch (key) {
      case 'name':
        cmp = compareNullable(moveDisplay(a.moveName).toLowerCase(), moveDisplay(b.moveName).toLowerCase(), dir)
        break
      case 'type':
        cmp = compareNullable(moveTypeOrder(moveTypeName(a.moveName)), moveTypeOrder(moveTypeName(b.moveName)), dir)
        break
      case 'category':
        cmp = compareNullable(moveCategoryOrder(moveCategory(a.moveName)), moveCategoryOrder(moveCategory(b.moveName)), dir)
        break
      case 'power':
        cmp = compareNullable(moveStat(a.moveName, 'power'), moveStat(b.moveName, 'power'), dir)
        break
      case 'accuracy':
        cmp = compareNullable(moveStat(a.moveName, 'accuracy'), moveStat(b.moveName, 'accuracy'), dir)
        break
      case 'pp':
        cmp = compareNullable(moveStat(a.moveName, 'pp'), moveStat(b.moveName, 'pp'), dir)
        break
      case 'presence':
      default:
        cmp = compareNullable(Number(a.totalPresence) || 0, Number(b.totalPresence) || 0, dir)
        break
    }
    if (cmp !== 0) return cmp
    return compareNullable(Number(b.totalPresence) || 0, Number(a.totalPresence) || 0, 'asc')
  })
})

const totalMovePresence = computed(() =>
  allMoves.value.reduce((sum, row) => sum + (Number(row.totalPresence) || 0), 0),
)

function moveMarketShare(row) {
  if (row?.rate != null) return row.rate
  const total = totalMovePresence.value
  if (!total) return 0
  return (Number(row?.totalPresence) || 0) / total
}

const globalItems = computed(() => {
  const rows = snapshot.value?.globalItems
  if (!Array.isArray(rows)) return []
  return rows.slice().sort((a, b) => b.rate - a.rate)
})

function rankChangeIcon(value) {
  const n = Number(value)
  if (n > 0) return 'arrow_upward'
  if (n < 0) return 'arrow_downward'
  return 'remove'
}

function rankChangeLabel(value) {
  const n = Number(value)
  if (n > 0) return t('vgcMetaPage.rankUp', { n })
  if (n < 0) return t('vgcMetaPage.rankDown', { n: Math.abs(n) })
  return t('vgcMetaPage.rankSame')
}

function formatRankChange(value) {
  if (value == null || Number.isNaN(Number(value))) return ''
  const n = Number(value)
  if (n > 0) return `+${n}`
  if (n < 0) return String(n)
  return '='
}

const windowEndFormatted = computed(() => {
  const val = snapshot.value?.sourceUpdatedAt || snapshot.value?.windowEnd
  if (!val) return '—'
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString()
})

function speciesDisplayName(speciesId) {
  void locale.value
  const p = slugMap.value.get((speciesId || '').toLowerCase())
  if (p) return localizedName(p)
  return slugToReadable(speciesId)
}

function speciesSprite(speciesId) {
  const p = slugMap.value.get((speciesId || '').toLowerCase())
  if (p) return getPokemonImageUrl(p)
  return ''
}

function speciesPokemon(speciesId) {
  return slugMap.value.get((speciesId || '').toLowerCase()) || null
}

function speciesTypeNames(speciesId) {
  const p = speciesPokemon(speciesId)
  if (!p) return []
  const names = []
  if (Array.isArray(p.typesInfo)) {
    for (const t of p.typesInfo) {
      const n = String(t?.name || t?.type || '').trim()
      if (n) names.push(n)
    }
  }
  if (Array.isArray(p.types)) {
    for (const n of p.types) {
      const name = String(n || '').trim()
      if (name) names.push(name)
    }
  }
  const seen = new Set()
  const out = []
  for (const n of names) {
    const key = n.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(n)
    }
  }
  return out
}

function formatRate(r) {
  if (r == null || Number.isNaN(Number(r))) return '—'
  return `${(Number(r) * 100).toFixed(1)}%`
}

function formatRateNum(r) {
  if (r == null || Number.isNaN(Number(r))) return 0
  return Math.round(Number(r) * 1000) / 10
}

function moveDisplay(moveName) {
  void locale.value
  return localizedMoveLabelFromMeta(moveName, moveLookup.value) || slugToReadable(moveName)
}

function movePowerLabel(moveName) {
  const value = moveStat(moveName, 'power')
  return value == null ? '—' : value
}

function moveAccuracyLabel(moveName) {
  const value = moveStat(moveName, 'accuracy')
  return value == null ? '—' : `${value}%`
}

function movePpLabel(moveName) {
  const value = moveStat(moveName, 'pp')
  return value == null ? '—' : value
}

function categoryBadgeClass(moveName) {
  return `category-badge ${moveCategory(moveName).toLowerCase()}`
}

const displayedMoveLearners = computed(() => {
  if (showAllLearners.value) return moveLearners.value
  return moveLearners.value.slice(0, LEARNERS_PREVIEW_COUNT)
})

const hiddenLearnersCount = computed(() =>
  Math.max(0, moveLearners.value.length - LEARNERS_PREVIEW_COUNT),
)

async function toggleMoveDetails(moveName) {
  if (expandedMove.value === moveName) {
    expandedMove.value = null
    moveLearners.value = []
    showAllLearners.value = false
    return
  }
  expandedMove.value = moveName
  showAllLearners.value = false
  learnersLoading.value = true
  try {
    // Smogon 的招式 id 沒有連字號（fakeout），後端要招式 slug（fake-out），先用招式目錄換成正式名稱
    const slug = moveMeta(moveName)?.name || moveName
    const res = await moveRosterApi.getMoveLearners(slug)
    moveLearners.value = Array.isArray(res.data) ? res.data : []
  } catch {
    moveLearners.value = []
  } finally {
    learnersLoading.value = false
  }
}

function toggleLearnersExpand() {
  showAllLearners.value = !showAllLearners.value
}

function itemDisplay(itemLabel) {
  void locale.value
  const raw = (itemLabel || '').trim()
  if (raw === 'NONE') return t('vgcMetaPage.itemNone')
  return localizedItemLabelFromMeta(raw, itemLookup.value) || slugToReadable(raw)
}

function itemForDisplay(itemLabel) {
  return itemFromMetaLabel(itemLabel, itemLookup.value) || itemLabel
}

function teammateDisplay(teammateSpeciesId) {
  void locale.value
  const p = slugMap.value.get((teammateSpeciesId || '').toLowerCase())
  if (p) return localizedName(p)
  return slugToReadable(teammateSpeciesId)
}

function slugToReadable(slug) {
  if (!slug) return '—'
  return slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

async function loadGlobalSnapshot() {
  loading.value = true
  error.value = ''
  try {
    const [data] = await Promise.all([
      rankedSource
        ? fetchSnapshot({ battleMode: battleMode.value })
        : fetchSnapshot({ format: format.value }),
      loadTournamentBring(),
    ])
    snapshot.value = data
  } catch (e) {
    snapshot.value = null
    error.value = e?.response?.data?.message || e?.message || t('vgcMetaPage.loadError')
  } finally {
    loading.value = false
  }
}

function closeModal() {
  if (route.query.species) {
    const query = { ...route.query }
    delete query.species
    router.replace({ query })
  }
  selectedSpeciesId.value = null
  detailData.value = null
  detailSectionsOpen.value = { abilities: true, moves: true, items: true, teammates: true }
}

async function selectSpecies(speciesId) {
  if (selectedSpeciesId.value === speciesId) {
    closeModal()
    return
  }
  selectedSpeciesId.value = speciesId
  detailSectionsOpen.value = { abilities: true, moves: true, items: true, teammates: true }
  detailLoading.value = true
  detailError.value = ''
  const id = (detailReqId += 1)
  try {
    const [data, moveMap, itemMap, abilityMap] = await Promise.all([
      fetchSnapshot(rankedSource
        ? { battleMode: battleMode.value, speciesId, compact: true }
        : { format: format.value, speciesId, compact: true }),
      getMoveLookupMap(),
      getItemLookupMap(),
      getAbilityLookupMap(),
    ])
    if (id !== detailReqId) return
    detailData.value = data
    moveLookup.value = moveMap
    itemLookup.value = itemMap
    abilityLookup.value = abilityMap
  } catch (e) {
    if (id !== detailReqId) return
    detailData.value = null
    detailError.value = e?.response?.data?.message || e?.message || t('vgcMetaPage.loadError')
  } finally {
    if (id === detailReqId) detailLoading.value = false
  }
}

function toggleDetailSection(section) {
  const current = detailSectionsOpen.value[section]
  detailSectionsOpen.value = { ...detailSectionsOpen.value, [section]: !current }
}

function switchToSpecies(speciesId) {
  selectSpecies(speciesId)
}

function abilityDisplay(abilityName) {
  void locale.value
  return localizedAbilityLabelFromMeta(abilityName, abilityLookup.value) || slugToReadable(abilityName)
}

const detailAbilities = computed(() => {
  const rows = detailData.value?.speciesAbilities
  if (!Array.isArray(rows)) return []
  // 特性目錄缺資料時仍要顯示該列（abilityDisplay 會退回英文名），不能整列濾掉
  return rows.filter((r) => String(r?.abilityName || '').trim())
})

const detailMoves = computed(() => {
  const rows = detailData.value?.speciesMoves
  if (!Array.isArray(rows)) return []
  return rows.filter((r) => moveDisplay(r.moveName))
})

const detailItems = computed(() => {
  const rows = detailData.value?.speciesItems
  if (!Array.isArray(rows)) return []
  return rows.filter((r) => itemDisplay(r.itemLabel))
})

const detailTeammates = computed(() => {
  const rows = detailData.value?.speciesTeammates
  if (!Array.isArray(rows)) return []
  return rows.filter((r) => teammateDisplay(r.teammateSpeciesId))
})

const selectedName = computed(() => speciesDisplayName(selectedSpeciesId.value))

watch(format, () => {
  if (rankedSource) return
  selectedSpeciesId.value = null
  detailData.value = null
  loadGlobalSnapshot()
})

watch(battleMode, () => {
  if (!rankedSource) return
  if (battleMode.value !== 'double') usageSort.value = 'rank'
  selectedSpeciesId.value = null
  detailData.value = null
  const query = { ...route.query, mode: battleMode.value }
  delete query.species
  router.replace({ query })
  loadGlobalSnapshot()
  if (activeTab.value === 'moves') loadSmogonMoves()
})

watch(activeTab, (tab) => {
  if (tab === 'moves') loadSmogonMoves()
}, { immediate: true })

watch(
  () => [route.name, route.query.tab],
  () => {
    const next = defaultTabFromRoute()
    if (next !== activeTab.value) activeTab.value = next
  },
  { immediate: true },
)

watch(activeTab, async (tab) => {
  const current = defaultTabFromRoute()
  if (tab === current) return
  if (String(route.name || '') === 'moves' && tab === 'moves') return
  const query = { ...route.query }
  if (tab === 'usage') delete query.tab
  else query.tab = tab
  await router.replace({ query })
})

async function loadRoster() {
  try {
    const { data: roster } = await pokemonRosterApi.getPokemonList()
    slugMap.value = buildPokemonByLimitlessSlugMap(Array.isArray(roster) ? roster : [])
  } catch { /* non-critical */ }
}

onMounted(async () => {
  const [, moveMap, itemMap, abilityMap] = await Promise.all([
    loadGlobalSnapshot(),
    getMoveLookupMap(),
    getItemLookupMap(),
    getAbilityLookupMap(),
    loadRoster(),
  ])
  moveLookup.value = moveMap
  itemLookup.value = itemMap
  abilityLookup.value = abilityMap

  const species = route.query.species
  if (!selectedSpeciesId.value && species && speciesBring.value.some(row => row.speciesId === species)) {
    await selectSpecies(species)
  }
  if (route.query.highlight && !rankedSource) {
    await toggleMoveDetails(String(route.query.highlight))
    activeTab.value = 'moves'
  }
})
</script>

<template>
  <div class="container arena-page meta-page">
    <PageHeader icon="insights" :title="t('vgcMetaPage.title')">
      <template #actions>
        <div class="header-actions">
          <BaseButton v-if="teamMembers.some(m => m.pokemon)" class="checkup-link" icon="health_and_safety"
            :to="{path:localePath('/team-builder'),query:{checkup:rankedSource ? battleMode : 'double'}}">
            {{ t('checkup.title') }}
          </BaseButton>
          <label v-if="rankedSource" class="format-field">
            <span>{{ t('vgcMetaPage.modeLabel') }}</span>
            <select v-model="battleMode" class="format-select">
              <option value="single">{{ t('vgcMetaPage.modeSingle') }}</option>
              <option value="double">{{ t('vgcMetaPage.modeDouble') }}</option>
            </select>
          </label>
          <label v-else class="format-field">
            <span>{{ t('vgcMetaPage.formatLabel') }}</span>
            <select v-model="format" class="format-select">
              <option v-for="opt in FORMAT_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
            </select>
          </label>
        </div>
      </template>
    </PageHeader>


    <AsyncState v-if="loading" />

    <AsyncState v-else-if="error" state="error" :message="error" />

    <AsyncState v-else-if="snapshot?.message || !speciesBring.length" state="empty" icon="info" :message="t('vgcMetaPage.noData')" />

    <template v-else>
      <div class="summary-bar arena-strip">
        <span class="summary-text">
          {{
            rankedSource
              ? t('vgcMetaPage.rankedSummary', {
                  source: rankedSourceLabel(snapshot),
                  mode: t(battleMode === 'single' ? 'vgcMetaPage.modeSingle' : 'vgcMetaPage.modeDouble'),
                  season: snapshot.season || '—',
                  updated: windowEndFormatted,
                  n: snapshot.rankedCount ?? 0,
                })
              : t('vgcMetaPage.summary', { format: snapshot.format || format, end: windowEndFormatted, n: snapshot.totalTeams ?? 0 })
          }}
        </span>
        <span v-if="snapshot.lowSampleWarning" class="summary-warn">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
          {{ t('vgcMetaPage.lowSample') }}
        </span>
      </div>
      <RankedSourceAttribution v-if="rankedSource" :meta="snapshot" />

      <!-- Sub-tabs -->
      <div v-if="tabs.length > 1" class="sub-tabs">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          class="sub-tab"
          :class="{ active: activeTab === tab.id }"
          :aria-pressed="activeTab === tab.id"
          @click="activeTab = tab.id"
        >
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ tab.icon }}</span>
          <span>{{ tab.label }}</span>
        </button>
      </div>

      <!-- Tab: Usage -->
      <section v-show="activeTab === 'usage'" class="tab-content">
        <div class="search-bar">
          <span translate="no" class="material-symbols-rounded search-icon" aria-hidden="true">search</span>
          <input
            v-model="searchQuery"
            type="text"
            class="search-input"
            :placeholder="t('vgcMetaPage.searchPlaceholder')"
          />
        </div>

        <div v-if="showTournamentRate" class="tournament-rate-bar">
          <p class="tournament-rate-note">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">emoji_events</span>
            {{
              t('vgcMetaPage.tournamentRateNote', {
                days: tournamentWindowDays ?? '—',
                n: tournamentBring.totalTeams ?? 0,
              })
            }}
            <span v-if="tournamentBring.lowSampleWarning" class="summary-warn">{{ t('vgcMetaPage.lowSample') }}</span>
          </p>
          <div class="usage-sort" role="group" :aria-label="t('vgcMetaPage.sortLabel')">
            <button
              type="button"
              class="usage-sort-btn"
              :class="{ active: usageSort === 'rank' }"
              :aria-pressed="usageSort === 'rank'"
              @click="usageSort = 'rank'"
            >{{ t('vgcMetaPage.sortByRank') }}</button>
            <button
              type="button"
              class="usage-sort-btn"
              :class="{ active: usageSort === 'tournament' }"
              :aria-pressed="usageSort === 'tournament'"
              @click="usageSort = 'tournament'"
            >{{ t('vgcMetaPage.sortByTournament') }}</button>
          </div>
        </div>

        <select v-model="usageTypeFilter" :disabled="!slugMap.size" class="type-select" :aria-label="t('common.allTypes')">
          <option :value="null">{{ t('vgcMetaPage.allTypes') }}</option>
          <option v-for="tp in ALL_TYPES" :key="tp" :value="tp">{{ localizedTypeName(tp) }}</option>
        </select>
        <div class="type-filter-bar">
          <button
            class="type-filter-chip move-type-badge all-type-chip"
            :class="{ active: !usageTypeFilter }"
            :aria-pressed="!usageTypeFilter"
            @click="usageTypeFilter = null"
          >{{ t('vgcMetaPage.allTypes') }}</button>
          <button
            v-for="tp in ALL_TYPES"
            :disabled="!slugMap.size"
            :key="'usage-' + tp"
            :class="[...typeBadgeClasses(tp), 'type-filter-chip', 'move-type-badge', { active: usageTypeFilter === tp }]"
            :aria-pressed="usageTypeFilter === tp"
            @click="usageTypeFilter = usageTypeFilter === tp ? null : tp"
          >{{ localizedTypeName(tp) }}</button>
        </div>

        <div class="usage-list">
          <div
            v-for="(row, idx) in filteredSpecies"
            :key="row.speciesId"
            class="usage-row"
            :class="{ selected: selectedSpeciesId === row.speciesId }"
            role="button"
            tabindex="0"
            :aria-label="t('vgcMetaPage.openDetail', { name: speciesDisplayName(row.speciesId), rank: row.rank || idx + 1 })"
            @click="selectSpecies(row.speciesId)"
            @keydown.enter.prevent="selectSpecies(row.speciesId)"
            @keydown.space.prevent="selectSpecies(row.speciesId)"
          >
            <div class="usage-card-top">
              <span class="usage-rank" :data-rank="row.rank || idx + 1">{{ t('vgcMetaPage.rankValue', { rank: row.rank || idx + 1 }) }}</span>
              <template v-if="rankedSource">
                <span v-if="row.isNew" class="rank-chip new">{{ t('vgcMetaPage.rankNew') }}</span>
                <span
                  v-else-if="row.rankChange != null"
                  class="rank-chip"
                  :class="{ up: row.rankChange > 0, down: row.rankChange < 0 }"
                  :title="rankChangeLabel(row.rankChange)"
                >
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ rankChangeIcon(row.rankChange) }}</span>
                  <span aria-hidden="true">{{ Math.abs(row.rankChange) || '' }}</span>
                  <span class="sr-only">{{ rankChangeLabel(row.rankChange) }}</span>
                </span>
              </template>
              <span v-else class="rank-chip rate">{{ formatRate(row.bringRate) }}</span>
            </div>
            <img
              v-if="speciesSprite(row.speciesId)"
              :src="speciesSprite(row.speciesId)"
              alt=""
              class="usage-sprite"
              loading="lazy"
            />
            <span v-else class="usage-sprite usage-sprite-empty" aria-hidden="true"></span>
            <span class="usage-name">{{ speciesDisplayName(row.speciesId) }}</span>
            <div class="usage-types">
              <span v-for="tp in speciesTypeNames(row.speciesId)" :key="tp" :class="typeBadgeClasses(tp)">
                {{ localizedTypeName(tp) }}
              </span>
            </div>
            <span
              v-if="showTournamentRate"
              class="tournament-rate"
              :title="t('vgcMetaPage.tournamentRateTitle')"
            >
              <span class="tournament-rate-label">{{ t('vgcMetaPage.tournamentRateShort') }}</span>
              <span class="tournament-rate-value">{{ formatRate(tournamentRateFor(row.speciesId)) }}</span>
            </span>
            <span v-if="showTournamentRate && tournamentRateFor(row.speciesId) != null" aria-hidden="true" class="rate-track">
              <span :style="{ width: formatRateNum(tournamentRateFor(row.speciesId)) + '%' }"></span>
            </span>
          </div>
        </div>
      </section>

      <!-- Tab: Moves -->
      <section v-show="activeTab === 'moves'" class="tab-content">
        <div v-if="rankedSource" class="smogon-source">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
          <span>
            {{ smogonSummary || t('vgcMetaPage.smogonNote') }}
            <a
              v-if="smogonMoves?.sourceUrl"
              :href="smogonMoves.sourceUrl"
              target="_blank"
              rel="noopener"
            >Smogon</a>
          </span>
        </div>
        <AsyncState v-if="rankedSource && smogonLoading" compact />
        <p v-else-if="rankedSource && smogonError" class="smogon-error">{{ smogonError }}</p>
        <div class="search-bar">
          <span translate="no" class="material-symbols-rounded search-icon" aria-hidden="true">search</span>
          <input
            v-model="moveSearchQuery"
            type="text"
            class="search-input"
            :placeholder="t('common.search')"
          />
        </div>

        <select v-model="moveTypeFilter" :disabled="!moveLookup" class="type-select" :aria-label="t('common.allTypes')">
          <option :value="null">{{ t('vgcMetaPage.allTypes') }}</option>
          <option v-for="tp in ALL_TYPES" :key="tp" :value="tp">{{ localizedTypeName(tp) }}</option>
        </select>
        <div class="type-filter-bar">
          <button
            class="type-filter-chip move-type-badge all-type-chip"
            :class="{ active: !moveTypeFilter }"
            :aria-pressed="!moveTypeFilter"
            @click="moveTypeFilter = null"
          >{{ t('vgcMetaPage.allTypes') }}</button>
          <button
            v-for="tp in ALL_TYPES"
            :key="tp"
            :class="[...typeBadgeClasses(tp), 'type-filter-chip', 'move-type-badge', { active: moveTypeFilter === tp }]"
            :aria-pressed="moveTypeFilter === tp"
            @click="moveTypeFilter = moveTypeFilter === tp ? null : tp"
          >{{ localizedTypeName(tp) }}</button>
        </div>

        <div class="agg-table-scroll">
          <table class="agg-table">
            <thead>
              <tr>
                <th class="col-rank">#</th>
                <th class="sortable-th" @click="toggleMoveSort('name')">
                  {{ t('movesPage.moveTable.name') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'name' }">{{ moveSortKey === 'name' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('type')">
                  {{ t('movesPage.moveTable.type') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'type' }">{{ moveSortKey === 'type' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('category')">
                  {{ t('movesPage.moveTable.category') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'category' }">{{ moveSortKey === 'category' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="col-num sortable-th" @click="toggleMoveSort('presence')">
                  {{ t(rankedSource ? 'vgcMetaPage.colCarryRate' : 'vgcMetaPage.colPresence') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'presence' }">{{ moveSortKey === 'presence' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="col-stat sortable-th" @click="toggleMoveSort('power')">
                  {{ t('movesPage.moveTable.power') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'power' }">{{ moveSortKey === 'power' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="col-stat sortable-th" @click="toggleMoveSort('accuracy')">
                  {{ t('movesPage.moveTable.accuracy') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'accuracy' }">{{ moveSortKey === 'accuracy' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="col-stat sortable-th" @click="toggleMoveSort('pp')">
                  {{ t('movesPage.moveTable.pp') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'pp' }">{{ moveSortKey === 'pp' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <template v-for="(row, idx) in filteredMoves" :key="row.moveName">
                <tr class="move-row" :class="{ expanded: expandedMove === row.moveName }" @click="toggleMoveDetails(row.moveName)">
                  <td class="col-rank">{{ idx + 1 }}</td>
                  <td>
                    <span class="move-name-cell">{{ moveDisplay(row.moveName) }}</span>
                  </td>
                  <td>
                    <span
                      v-if="moveTypeName(row.moveName)"
                      :class="[...typeBadgeClasses(moveTypeName(row.moveName)), 'move-type-badge', 'move-type-inline']"
                    >{{ localizedTypeName(moveTypeName(row.moveName)) }}</span>
                    <span v-else>—</span>
                  </td>
                  <td>
                    <span :class="categoryBadgeClass(row.moveName)">
                      {{ t('pokemon.categories.' + moveCategory(row.moveName)) }}
                    </span>
                  </td>
                  <td class="col-num">
                    <div class="rate-cell">
                      <div class="rate-bar" :style="{ width: `${formatRateNum(moveMarketShare(row))}%` }"></div>
                      <span class="move-presence-value">{{ formatRate(moveMarketShare(row)) }}</span>
                      <span v-if="row.rate == null" class="move-presence-count">({{ row.totalPresence }})</span>
                    </div>
                  </td>
                  <td class="col-stat">{{ movePowerLabel(row.moveName) }}</td>
                  <td class="col-stat">{{ moveAccuracyLabel(row.moveName) }}</td>
                  <td class="col-stat">{{ movePpLabel(row.moveName) }}</td>
                </tr>
                <tr v-if="expandedMove === row.moveName" class="move-detail-row">
                  <td colspan="8">
                    <div class="move-detail-panel">
                      <p class="move-detail-desc">{{ moveDescription(row.moveName) || t('movesPage.noData') }}</p>
                      <div class="move-learners-block">
                        <h4 class="move-learners-title">
                          <span translate="no" class="material-symbols-rounded" aria-hidden="true">groups</span>
                          {{ t('movesPage.learners') }}
                        </h4>
                        <AsyncState v-if="learnersLoading" compact />
                        <div v-else-if="moveLearners.length" class="learners-grid">
                          <router-link
                            v-for="p in displayedMoveLearners"
                            :key="p.apiName"
                            :to="localePath(`/pokemon/${p.apiName}`)"
                            class="learner-chip"
                          >
                            {{ localizedName(p) }}
                          </router-link>
                        </div>
                        <button
                          v-if="!learnersLoading && moveLearners.length > LEARNERS_PREVIEW_COUNT"
                          type="button"
                          class="learners-more-btn"
                          @click="toggleLearnersExpand"
                        >
                          {{
                            showAllLearners
                              ? t('vgcMetaPage.showLessLearners')
                              : t('vgcMetaPage.showMoreLearners', { n: hiddenLearnersCount })
                          }}
                        </button>
                        <p v-else-if="!learnersLoading" class="move-learners-empty">{{ t('movesPage.noData') }}</p>
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Tab: Items -->
      <section v-show="activeTab === 'items'" class="tab-content">
        <div class="agg-table-scroll">
          <table class="agg-table">
            <thead>
              <tr>
                <th class="col-rank">#</th>
                <th>{{ t('vgcMetaPage.colItem') }}</th>
                <th class="col-num">{{ t('vgcMetaPage.colItemRate') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in globalItems" :key="row.itemLabel">
                <td class="col-rank">{{ idx + 1 }}</td>
                <td class="item-name-cell">
                  <ItemIcon :item="itemForDisplay(row.itemLabel)" :size="20" />
                  {{ itemDisplay(row.itemLabel) }}
                </td>
                <td class="col-num">
                  <div class="rate-cell">
                    <div class="rate-bar item-bar" :style="{ width: `${formatRateNum(row.rate)}%` }"></div>
                    <span>{{ formatRate(row.rate) }}</span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <!-- 詳情彈窗（共用 BaseModal：dialog 語意、焦點鎖定、Esc、關閉後焦點回到排行列） -->
    <BaseModal
      :open="!!selectedSpeciesId"
      labelledby="vgc-detail-title"
      max-width="520px"
      @close="closeModal"
    >
          <div v-if="selectedSpeciesId" class="modal-panel">
            <div class="detail-header">
              <img
                v-if="speciesSprite(selectedSpeciesId)"
                :src="speciesSprite(selectedSpeciesId)"
                class="detail-sprite"
              />
              <div class="detail-header-text">
                <h2 id="vgc-detail-title" class="detail-name">{{ selectedName }}</h2>
                <p v-if="rankedSource && detailData?.speciesRankings?.[0]" class="detail-rank-line">
                  {{ t('vgcMetaPage.rankValue', { rank: detailData.speciesRankings[0].rank }) }}
                  <span
                    v-if="formatRankChange(detailData.speciesRankings[0].rankChange)"
                    class="rank-delta"
                    :class="{ up: detailData.speciesRankings[0].rankChange > 0, down: detailData.speciesRankings[0].rankChange < 0 }"
                  >
                    {{ formatRankChange(detailData.speciesRankings[0].rankChange) }}
                  </span>
                </p>
                <router-link
                  v-if="speciesPokemon(selectedSpeciesId)"
                  :to="localePath('/pokemon/' + speciesPokemon(selectedSpeciesId).apiName)"
                  class="detail-link"
                >
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
                  {{ t('vgcMetaPage.pokemonDetailLink') }}
                </router-link>
              </div>
              <button type="button" class="detail-close" :aria-label="t('common.close')" @click="closeModal">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
              </button>
            </div>

            <router-link v-if="teamSpecies" class="detail-link find-teams"
              :to="{path:localePath('/teams'),query:{pokemon:teamSpecies.apiName, format:rankedSource ? battleMode + 's' : 'doubles'}}">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">explore</span>
              {{ t('explore.findTeams') }}
            </router-link>

            <PokemonQuickActions
              v-if="speciesPokemon(selectedSpeciesId)"
              class="detail-actions"
              :battle-mode="rankedSource ? battleMode : 'double'"
              :api-name="speciesPokemon(selectedSpeciesId).apiName"
            />

            <AsyncState v-if="detailLoading" compact />
            <AsyncState v-else-if="detailError" state="error" :message="detailError" />
            <template v-else-if="detailData && !detailData.message">
              <div class="modal-body">
                <!-- Abilities -->
                <template v-if="detailAbilities.length">
                  <button
                    type="button"
                    class="detail-section-toggle"
                    @click="toggleDetailSection('abilities')"
                  >
                    <span class="detail-section-title">
                      <span translate="no" class="material-symbols-rounded" aria-hidden="true">auto_awesome</span>
                      {{ t('vgcMetaPage.abilitiesTitle') }}
                    </span>
                    <span translate="no" class="material-symbols-rounded detail-section-chevron" aria-hidden="true">
                      {{ detailSectionsOpen.abilities ? 'expand_less' : 'expand_more' }}
                    </span>
                  </button>
                  <div v-show="detailSectionsOpen.abilities" class="detail-table-scroll">
                    <table class="detail-table">
                      <thead>
                        <tr>
                          <th>{{ t('vgcMetaPage.colAbility') }}</th>
                          <th>{{ t('vgcMetaPage.colAbilityRate') }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="row in detailAbilities" :key="row.abilityName">
                          <td>{{ abilityDisplay(row.abilityName) }}</td>
                          <td>
                            <div class="rate-cell">
                              <div class="rate-bar ability-bar" :style="{ width: `${formatRateNum(row.rate)}%` }"></div>
                              <span>{{ formatRate(row.rate) }}</span>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </template>

                <!-- Moves -->
                <template v-if="detailMoves.length">
                  <button
                    type="button"
                    class="detail-section-toggle"
                    @click="toggleDetailSection('moves')"
                  >
                    <span class="detail-section-title">
                      <span translate="no" class="material-symbols-rounded" aria-hidden="true">bolt</span>
                      {{ t('vgcMetaPage.movesTitle') }}
                    </span>
                    <span translate="no" class="material-symbols-rounded detail-section-chevron" aria-hidden="true">
                      {{ detailSectionsOpen.moves ? 'expand_less' : 'expand_more' }}
                    </span>
                  </button>
                  <div v-show="detailSectionsOpen.moves" class="detail-table-scroll">
                    <table class="detail-table">
                      <thead>
                        <tr>
                          <th>{{ t('vgcMetaPage.colMove') }}</th>
                          <th>{{ t('vgcMetaPage.colPresence') }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="row in detailMoves" :key="row.moveName">
                          <td>{{ moveDisplay(row.moveName) }}</td>
                          <td>
                            <div class="rate-cell">
                              <div class="rate-bar" :style="{ width: `${formatRateNum(row.presenceRate)}%` }"></div>
                              <span>{{ formatRate(row.presenceRate) }}</span>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </template>

                <!-- Items -->
                <template v-if="detailItems.length">
                  <button
                    type="button"
                    class="detail-section-toggle"
                    @click="toggleDetailSection('items')"
                  >
                    <span class="detail-section-title">
                      <span translate="no" class="material-symbols-rounded" aria-hidden="true">backpack</span>
                      {{ t('vgcMetaPage.itemsTitle') }}
                    </span>
                    <span translate="no" class="material-symbols-rounded detail-section-chevron" aria-hidden="true">
                      {{ detailSectionsOpen.items ? 'expand_less' : 'expand_more' }}
                    </span>
                  </button>
                  <div v-show="detailSectionsOpen.items" class="detail-table-scroll">
                    <table class="detail-table">
                      <thead>
                        <tr>
                          <th>{{ t('vgcMetaPage.colItem') }}</th>
                          <th>{{ t('vgcMetaPage.colItemRate') }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="row in detailItems" :key="row.itemLabel">
                          <td class="item-name-cell">
                            <ItemIcon :item="itemForDisplay(row.itemLabel)" :size="20" />
                            {{ itemDisplay(row.itemLabel) }}
                          </td>
                          <td>
                            <div class="rate-cell">
                              <div class="rate-bar item-bar" :style="{ width: `${formatRateNum(row.rate)}%` }"></div>
                              <span>{{ formatRate(row.rate) }}</span>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </template>

                <!-- Teammates -->
                <template v-if="detailTeammates.length">
                  <button
                    type="button"
                    class="detail-section-toggle"
                    @click="toggleDetailSection('teammates')"
                  >
                    <span class="detail-section-title">
                      <span translate="no" class="material-symbols-rounded" aria-hidden="true">groups</span>
                      {{ t('vgcMetaPage.teammatesTitle') }}
                    </span>
                    <span translate="no" class="material-symbols-rounded detail-section-chevron" aria-hidden="true">
                      {{ detailSectionsOpen.teammates ? 'expand_less' : 'expand_more' }}
                    </span>
                  </button>
                  <div v-show="detailSectionsOpen.teammates" class="teammates-grid">
                    <div
                      v-for="row in detailTeammates"
                      :key="row.teammateSpeciesId"
                      class="teammate-card"
                      role="button"
                      tabindex="0"
                      @click="switchToSpecies(row.teammateSpeciesId)"
                      @keydown.enter.prevent="switchToSpecies(row.teammateSpeciesId)"
                      @keydown.space.prevent="switchToSpecies(row.teammateSpeciesId)"
                    >
                      <img
                        v-if="speciesSprite(row.teammateSpeciesId)"
                        :src="speciesSprite(row.teammateSpeciesId)"
                        class="teammate-sprite"
                        loading="lazy"
                      />
                      <span class="teammate-name">{{ teammateDisplay(row.teammateSpeciesId) }}</span>
                      <span class="teammate-rate">{{ formatRate(row.teammateRate) }}</span>
                    </div>
                  </div>
                </template>
              </div>
            </template>
          </div>
    </BaseModal>
  </div>
</template>

<style scoped>
.find-teams { min-height:44px; align-self:flex-start }
.header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.format-field {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}

.format-select {
  padding: 7px 28px 7px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-glass);
  color: var(--text-primary);
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
}

/* states */
/* summary */
.summary-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  margin-bottom: 20px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  flex-wrap: wrap;
}

.summary-warn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--warning);
  font-weight: 600;
}

.summary-warn .material-symbols-rounded { font-size: 16px; }

/* Smogon 來源說明（積分模式的招式分頁） */
.smogon-source {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 0.82rem;
  color: var(--color-text-muted, #888);
}
.smogon-source .material-symbols-rounded { font-size: 1rem; }
.smogon-source a { color: inherit; text-decoration: underline; }
.smogon-error { color: var(--color-danger, #d33); font-size: 0.85rem; }

/* sub-tabs */
.sub-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 20px;
  border-bottom: 2px solid var(--border);
  padding-bottom: 0;
}

.sub-tab {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 18px;
  font-size: var(--fs-sm);
  font-weight: 600;
  text-align: center;
  color: var(--text-muted);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
  font-family: inherit;
}

.sub-tab:hover {
  color: var(--text-primary);
  background: var(--bg-glass);
}

.sub-tab.active {
  color: var(--accent-text);
  border-bottom-color: var(--accent);
}

.sub-tab .material-symbols-rounded { font-size: 18px; }

/* tab content */
.tab-content {
  margin-bottom: 32px;
}

/* search */
.search-bar {
  position: relative;
  margin-bottom: 12px;
}

.search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 18px;
  color: var(--text-muted);
}

.search-input {
  width: 100%;
  max-width: 400px;
  padding: 8px 10px 8px 34px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}

/* usage cards */
.usage-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: var(--space-3);
}

.usage-row {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}

.usage-row:hover {
  border-color: var(--accent-glow);
  background: var(--bg-card-hover);
}

@media (hover: hover) {
  .usage-row:hover { transform: translateY(-2px); }
}

.usage-row.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.usage-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 26px;
}

.usage-rank {
  font-size: var(--fs-sm);
  font-weight: 800;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

.rank-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.rank-chip .material-symbols-rounded { font-size: 16px; }

.rank-chip.up {
  color: var(--success);
  background: color-mix(in srgb, var(--success) 14%, transparent);
}

.rank-chip.down {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}

.rank-chip.new,
.rank-chip.rate {
  color: var(--accent-text);
  background: var(--accent-soft);
}

.tournament-rate-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
}

.tournament-rate-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.tournament-rate-note .material-symbols-rounded { font-size: 16px; color: var(--accent-text); }

.usage-sort {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
}

.usage-sort-btn {
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
  font-weight: 700;
  cursor: pointer;
}

.usage-sort-btn.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.tournament-rate {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.tournament-rate-value {
  font-weight: 800;
  color: var(--accent-text);
}

.usage-sprite {
  width: 72px;
  height: 72px;
  object-fit: contain;
}

.usage-sprite-empty {
  border-radius: 50%;
  background: var(--bg-glass);
}

.usage-name {
  max-width: 100%;
  font-size: var(--fs-sm);
  font-weight: 700;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usage-types {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-1);
  min-height: 22px;
}

@media (max-width: 480px) {
  .usage-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .usage-sprite {
    width: 60px;
    height: 60px;
  }
}

.rank-delta {
  margin-left: 6px;
  font-weight: 600;
  color: var(--text-muted);
}
.rank-delta.up { color: var(--success); }
.rank-delta.down { color: var(--danger); }
.rank-new {
  margin-left: 6px;
  font-size: var(--fs-2xs);
  font-weight: 700;
  color: var(--accent-text);
}
.detail-rank-line {
  margin: 4px 0 0;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}

/* type filter */
.type-filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}

.type-filter-chip {
  border: none;
  font-family: inherit;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
  line-height: 1;
}

.type-filter-chip:hover {
  transform: translateY(-1px);
}

.type-filter-chip.active {
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.55);
  filter: saturate(1.15);
}

.move-type-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 46px;
  min-height: 24px;
  padding: 3px 10px;
  border-radius: var(--radius-xl);
  font-size: var(--fs-2xs);
  font-weight: 700;
  letter-spacing: 0.4px;
  line-height: 1;
  text-transform: none;
  white-space: nowrap;
}

.all-type-chip {
  background: linear-gradient(135deg, #808090, #686878);
  color: var(--on-accent);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
}

.move-type-inline {
  margin-right: 6px;
  vertical-align: middle;
}

.move-name-cell {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
}

.move-filter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.move-filter-select {
  min-width: 180px;
  padding: 8px 12px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  outline: none;
}

.move-filter-select:focus {
  border-color: var(--accent);
}

.move-sort-hint {
  color: var(--text-muted);
  font-size: var(--fs-xs);
}

.sortable-th {
  cursor: pointer;
  user-select: none;
}

.sort-arrow {
  margin-left: 4px;
  font-size: var(--fs-2xs);
  opacity: 0.4;
}

.sort-arrow.active {
  opacity: 1;
  color: var(--accent-text);
}

/* aggregated tables (moves / items tabs) */
.agg-table-scroll {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.agg-table {
  width: 100%;
  border-collapse: collapse;
}

.agg-table th,
.agg-table td {
  padding: 9px 14px;
  font-size: var(--fs-sm);
  border-bottom: 1px solid var(--border);
  text-align: left;
}

.agg-table thead th {
  font-weight: 700;
  color: var(--text-secondary);
  background: var(--bg-glass);
  position: sticky;
  top: 0;
  z-index: 1;
}

.agg-table .col-rank {
  width: 48px;
  text-align: center;
  color: var(--text-muted);
  font-weight: 700;
}

.agg-table .col-num { width: 160px; }
.item-name-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}
.agg-table .col-stat {
  width: 90px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.move-row {
  cursor: pointer;
}

.move-row:hover td {
  background: var(--bg-card-hover);
}

.move-detail-row td {
  background: rgba(255, 255, 255, 0.02);
}

.move-detail-panel {
  padding: 14px;
}

.move-detail-desc {
  margin: 0 0 14px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.move-learners-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 0 0 10px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

.learners-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.learner-chip {
  display: inline-flex;
  align-items: center;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-glass);
  color: var(--text-primary);
  text-decoration: none;
  font-size: var(--fs-xs);
}

.learner-chip:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}

.move-learners-empty {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.learners-more-btn {
  margin-top: 10px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--fs-xs);
  font-weight: 600;
  cursor: pointer;
}

.learners-more-btn:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}

.category-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 62px;
  min-height: 28px;
  padding: 4px 12px;
  border-radius: var(--radius-xl);
  font-size: var(--fs-xs);
  font-weight: 800;
  letter-spacing: 0.3px;
  border: 1px solid transparent;
  text-shadow: 0 1px 1px rgba(0, 0, 0, 0.25);
}

/* 物理／特殊／變化的底色與字色沿用 style.css 的 .category-badge（兩個主題都看得清楚） */

/* rate cells (shared) */
.rate-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.move-presence-value {
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.move-presence-count {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.rate-bar {
  height: 8px;
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, var(--accent), #74cec0);
  min-width: 2px;
  flex-shrink: 0;
  max-width: 100px;
}

.rate-bar.item-bar {
  background: linear-gradient(90deg, #ab6ac8, #fa7179);
}

.rate-bar.ability-bar {
  background: linear-gradient(90deg, #f59e0b, #f97316);
}

/* ════════ Modal ════════ */
.modal-panel {
  padding: 24px;
}

.detail-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.detail-sprite {
  width: 56px;
  height: 56px;
  object-fit: contain;
  image-rendering: pixelated;
  flex-shrink: 0;
}

.detail-actions {
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--border);
}

.detail-header-text {
  flex: 1;
  min-width: 0;
}

.detail-name {
  margin: 0 0 4px;
  font-size: var(--fs-lg);
}

.detail-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: var(--fs-xs);
  color: var(--accent-text);
  text-decoration: none;
}

.detail-link:hover { text-decoration: underline; }
.detail-link .material-symbols-rounded { font-size: 14px; }

.detail-close {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.detail-close:hover {
  color: var(--accent-text);
  border-color: var(--accent-glow);
}

.modal-body {
  display: flex;
  flex-direction: column;
}

.detail-section-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 16px 0 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-glass);
  color: inherit;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
}

.detail-section-toggle:hover {
  border-color: var(--accent-glow);
  background: var(--bg-card-hover);
}

.detail-section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--fs-sm);
}

.modal-body > .detail-section-toggle:first-child { margin-top: 0; }

.detail-section-title .material-symbols-rounded {
  font-size: 18px;
  color: var(--accent-text);
}

.detail-section-chevron {
  font-size: 20px;
  color: var(--text-muted);
}

.detail-table-scroll {
  overflow-x: auto;
  margin-bottom: 4px;
}

.detail-table {
  width: 100%;
  border-collapse: collapse;
}

.detail-table th,
.detail-table td {
  padding: 7px 10px;
  font-size: var(--fs-sm);
  border-bottom: 1px solid var(--border);
  text-align: left;
}

.detail-table thead th {
  font-weight: 700;
  color: var(--text-secondary);
  background: var(--bg-glass);
}

/* teammates */
.teammates-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
  gap: 8px;
}

.teammate-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s, transform 0.15s, opacity 0.15s;
}

.teammate-card:hover {
  border-color: var(--accent-glow);
  background: var(--bg-card-hover);
}

.teammate-sprite {
  width: 40px;
  height: 40px;
  object-fit: contain;
  image-rendering: pixelated;
}

.teammate-name {
  font-size: var(--fs-xs);
  font-weight: 600;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.teammate-rate {
  font-size: var(--fs-2xs);
  font-weight: 700;
  color: var(--accent-text);
}

/* responsive */
@media (max-width: 640px) {

  .sub-tab {
    padding: 8px 12px;
    font-size: var(--fs-sm);
  }

  .modal-panel {
    padding: 16px;
  }

  .move-filter-row {
    flex-direction: column;
    align-items: stretch;
  }
}

.summary-bar { margin-bottom: 10px; }
.format-select, .sub-tabs .sub-tab, .search-bar .search-input { min-height: var(--control-h); }
.usage-card-top .usage-rank { font: italic 900 24px/1.1 var(--arena-numbers); color: var(--text-primary); }
.usage-rank[data-rank="1"], .usage-rank[data-rank="2"], .usage-rank[data-rank="3"] {
  background: #ffd365; color: #1a1c2e; padding: 1px 10px 3px 8px; border-radius: 5px;
}
.usage-rank[data-rank="2"] { background: #c1cee1; }
.usage-rank[data-rank="3"] { background: #f4a76b; }
.usage-row { min-width: 0; }
.usage-row .tournament-rate { margin-top: auto; flex-wrap: wrap; justify-content: center; }
.rate-track { width: 100%; height: 4px; border-radius: 2px; background: var(--border); overflow: hidden; }
.rate-track span { display: block; height: 100%; background: var(--arena-track); }
.usage-sort-btn { min-height: 36px; }
.type-filter-bar .type-filter-chip.active { box-shadow: 0 0 0 2px var(--text-primary); }
.type-select { display: none; }
@media(max-width: 768px) {
  .type-filter-bar { display: none; }
  .type-select {
    display: block; width: 100%; min-height: 44px; margin-bottom: 12px;
    border: 1px solid var(--border-light); border-radius: 10px; padding: 6px 12px;
    background: var(--arena-surface); color: var(--text-primary);
  }
  .usage-sort { width: 100%; }
  .usage-sort-btn { flex: 1; min-height: 42px; }
  .tournament-rate-note { flex-wrap: nowrap; }
  .usage-list .usage-row { gap: 6px; padding: 10px; }
  .usage-types .type-badge { font-size: var(--fs-2xs); padding-inline: 7px; }
  .usage-row .usage-name { white-space: normal; overflow-wrap: anywhere; }
  .summary-bar { padding: 10px 12px; }
}
</style>
