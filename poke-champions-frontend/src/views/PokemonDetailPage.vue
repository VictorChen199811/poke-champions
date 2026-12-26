<script setup>
import { useBattlePreference } from '../composables/useBattlePreference'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import PokemonQuickActions from '../components/PokemonQuickActions.vue'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import {
  getMoveCatalog,
  mergeMoveChineseFromCatalog,
  getMoveLookupMap,
  localizedMoveLabelFromMeta,
} from '../utils/moveCatalog'
import { getItemLookupMap, itemFromMetaLabel, localizedItemLabelFromMeta } from '../utils/itemCatalog'
import { pokemonTypesForDisplay, typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { localizedName, localizedTypeName, localizedDescription } from '../utils/localizedName'
import { setPageSeo } from '../seo/runtime'
import { fill, pokemonNameFor, pokemonSeoText, speedRank, totalRank } from '../seo/pokemon.js'
import PokemonRelated from '../components/PokemonRelated.vue'
import { sortMoves } from '../utils/moveSort'
import NatureGridSelector from '../components/NatureGridSelector.vue'
import { getNatureMultiplier, NATURE_DEFS } from '../constants/pokemonNatures'
import { useLocalePath } from '../composables/useLocalePath'
import { trackEvent } from '../utils/analytics'
import { limitlessSpeciesIdFromPokemon, buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import { calcSpeeds, calcDoubled } from '../utils/speedTiersCalc'
import { abilityDefenseModifier, abilityKey, applyAbilityToMatchupProfile } from '../utils/battleRules'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import ItemIcon from '../components/ItemIcon.vue'
import { isOpggMetaSource, rankedSourceLabel } from '../api/vgcMeta'
import RankedSourceAttribution from '../components/RankedSourceAttribution.vue'
import MetaRollPanel from '../components/MetaRollPanel.vue'

const { t, locale } = useI18n()
const { fetchSnapshot: fetchVgcMetaSnapshot } = useVgcMetaCached()
const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const rankedSource = isOpggMetaSource()
const vgcBattleMode = ref(useBattlePreference().mode.value)
const battleModeOptions = computed(() => [
  { value: 'single', label: t('vgcMetaPage.modeSingle') },
  { value: 'double', label: t('vgcMetaPage.modeDouble') },
])
const route = useRoute()
const router = useRouter()
const { localePath } = useLocalePath()

const loading = ref(true)
const error = ref('')
const pokemon = ref(null)

/** 圖鑑名冊（load 時填入），供 VGC 隊友 slug → 多語名稱 */
const pokemonRosterForVgc = ref([])
const matchup = ref(null)
const learnedMoves = ref([])
const abilities = ref([])

// 分頁記在網址（?tab=moves），重新整理或分享連結都會停在同一頁
const TAB_IDS = ['stats', 'moves', 'matchup', 'meta']
function tabFromQuery(value) {
  return TAB_IDS.includes(value) ? value : 'stats'
}
const tab = ref(tabFromQuery(route.query.tab))
const natureExpanded = ref(false)
const selectedMove = ref(null)
const moveSortKey = ref('type')
const moveSortDir = ref('asc')

const vgcMeta = ref(null)
const vgcMetaLoading = ref(false)
const vgcMetaError = ref('')
const vgcMoveLookup = ref(null)
const vgcItemLookup = ref(null)
let vgcMetaReqId = 0

function vgcMoveDisplay(moveName) {
  void locale.value
  return localizedMoveLabelFromMeta(moveName, vgcMoveLookup.value)
}

function vgcItemDisplay(itemLabel) {
  void locale.value
  const raw = (itemLabel || '').trim()
  if (raw === 'NONE') return t('pokemonDetail.vgcMeta.itemNone')
  return localizedItemLabelFromMeta(raw, vgcItemLookup.value)
}

function vgcItemForDisplay(itemLabel) {
  return itemFromMetaLabel(itemLabel, vgcItemLookup.value) || itemLabel
}

const vgcPokemonByLimitlessSlug = computed(() => buildPokemonByLimitlessSlugMap(pokemonRosterForVgc.value))

function vgcTeammateDisplay(teammateSpeciesId) {
  void locale.value
  const raw = (teammateSpeciesId || '').trim()
  if (!raw) return ''
  const p = vgcPokemonByLimitlessSlug.value.get(raw.toLowerCase())
  if (p) return localizedName(p)
  return ''
}

function formatMetaRate(r) {
  if (r == null || Number.isNaN(Number(r))) return '—'
  return `${(Number(r) * 100).toFixed(1)}%`
}

function formatMetaWindowEnd(val) {
  if (val == null || val === '') return '—'
  const raw = typeof val === 'string' ? val : String(val)
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw
  const loc =
    locale.value === 'ja' ? 'ja-JP' : locale.value === 'en' || locale.value === 'en-US' ? 'en-US' : 'zh-TW'
  return d.toLocaleDateString(loc, { year: 'numeric', month: 'short', day: 'numeric' })
}

function toggleMoveSort(key) {
  if (moveSortKey.value === key) {
    moveSortDir.value = moveSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    moveSortKey.value = key
    moveSortDir.value = key === 'power' || key === 'accuracy' || key === 'pp' ? 'desc' : 'asc'
  }
}

const sortedMoves = computed(() => sortMoves(learnedMoves.value, moveSortKey.value, moveSortDir.value))


function moveRowKey(m) {
  return m?.id ?? m?.name ?? ''
}

function toggleMoveDetail(m) {
  const k = moveRowKey(m)
  const cur = selectedMove.value
  if (cur && moveRowKey(cur) === k) selectedMove.value = null
  else selectedMove.value = m
}

function closeMoveDetail() {
  selectedMove.value = null
}

function categoryLabel(cat) {
  if (!cat) return '—'
  return t('pokemon.categories.' + cat) || String(cat)
}

function learnSourceLabel(m) {
  return m._learnSource ?? m.source ?? ''
}

function onMoveDetailKeydown(e) {
  if (e.key === 'Escape') closeMoveDetail()
}

onMounted(() => window.addEventListener('keydown', onMoveDetailKeydown))
onUnmounted(() => window.removeEventListener('keydown', onMoveDetailKeydown))

const STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
const STAT_COLORS = {
  hp: 'var(--stat-hp)',
  attack: 'var(--stat-attack)',
  defense: 'var(--stat-defense)',
  specialAttack: 'var(--stat-special-attack)',
  specialDefense: 'var(--stat-special-defense)',
  speed: 'var(--stat-speed)',
}
const TOTAL_EV = 66
const MAX_PER = 32

const currentNature = ref('serious')
const statPoints = ref(emptyPoints())

function emptyPoints() {
  return { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 }
}

const remainingPoints = computed(() => {
  const used = STAT_KEYS.reduce((s, k) => s + (statPoints.value[k] || 0), 0)
  return TOTAL_EV - used
})

function adjustStatPoint(key, delta) {
  if (!STAT_KEYS.includes(key)) return
  const cur = statPoints.value[key] || 0
  if (delta > 0) {
    if (remainingPoints.value <= 0) return
    if (cur >= MAX_PER) return
    statPoints.value[key] = cur + 1
  } else if (delta < 0) {
    if (cur <= 0) return
    statPoints.value[key] = cur - 1
  }
}

function maxStatPoint(key) {
  if (!STAT_KEYS.includes(key)) return
  const cur = statPoints.value[key] || 0
  const canAdd = Math.min(MAX_PER - cur, remainingPoints.value)
  if (canAdd > 0) statPoints.value[key] = cur + canAdd
}

function clearStatPoint(key) {
  if (!STAT_KEYS.includes(key)) return
  statPoints.value[key] = 0
}

function actualStatForPoints(p, pts, nature, key) {
  const b = (k) => Number(p[k] ?? 0)
  switch (key) {
    case 'hp':
      return b('hp') + 75 + (pts.hp || 0)
    case 'attack':
      return Math.floor((b('attack') + 20 + (pts.attack || 0)) * getNatureMultiplier(nature, 'attack'))
    case 'defense':
      return Math.floor((b('defense') + 20 + (pts.defense || 0)) * getNatureMultiplier(nature, 'defense'))
    case 'specialAttack':
      return Math.floor(
        (b('specialAttack') + 20 + (pts.specialAttack || 0)) * getNatureMultiplier(nature, 'specialAttack'),
      )
    case 'specialDefense':
      return Math.floor(
        (b('specialDefense') + 20 + (pts.specialDefense || 0)) * getNatureMultiplier(nature, 'specialDefense'),
      )
    case 'speed':
      return Math.floor((b('speed') + 20 + (pts.speed || 0)) * getNatureMultiplier(nature, 'speed'))
    default:
      return 0
  }
}

// 速度線參考（與速度線頁相同的簡化公式，資料驅動）
const speedBenchmarks = computed(() => {
  const p = pokemon.value
  if (!p || p.speed == null) return null
  const s = calcSpeeds(p.speed)
  const d = calcDoubled(p.speed)
  return {
    base: s.base,
    noEv: s.noEv,
    maxSpd: s.maxSpd,
    extreme: s.extreme,
    maxDoubled: d.maxDoubled,
    extremeDoubled: d.extremeDoubled,
  }
})

const STAT_BAR_POINTS_COLOR = 'var(--points)'

const currentNatureLabel = computed(() => {
  const id = currentNature.value
  return t('pokemon.natures.' + id)
})

function natureTrendForStat(natureId, statKey) {
  if (statKey === 'hp') return 'neutral'
  const m = NATURE_DEFS[natureId]?.mult?.[statKey]
  if (m == null) return 'neutral'
  if (m > 1) return 'up'
  if (m < 1) return 'down'
  return 'neutral'
}

const natureEffectSummary = computed(() => {
  const id = currentNature.value
  const def = NATURE_DEFS[id]
  if (!def) return ''
  const mult = def.mult || {}
  const keys = Object.keys(mult)
  if (!keys.length) {
    return t('pokemon.natureNeutral', { name: t('pokemon.natures.' + id) })
  }
  const upKeys = keys.filter((k) => mult[k] > 1)
  const downKeys = keys.filter((k) => mult[k] < 1)
  const upStr = upKeys.map((k) => t('pokemon.stats.' + k)).join('、')
  const downStr = downKeys.map((k) => t('pokemon.stats.' + k)).join('、')
  return t('pokemon.natureEffect', { name: t('pokemon.natures.' + id), up: upStr, down: downStr })
})

const baseStatTotal = computed(() => {
  const p = pokemon.value
  if (!p) return 0
  return STAT_KEYS.reduce((sum, key) => sum + Number(p[key] ?? 0), 0)
})

const baseStatRows = computed(() => {
  const p = pokemon.value
  if (!p) return []
  const BAR = {
    hp: 500,
    attack: 320,
    defense: 320,
    specialAttack: 320,
    specialDefense: 320,
    speed: 320,
  }
  const n = currentNature.value
  const zeroPoints = emptyPoints()
  return STAT_KEYS.map((key) => {
    const base = Number(p[key] ?? 0)
    const barMax = BAR[key] || 300
    const actualNoPoints = actualStatForPoints(p, zeroPoints, n, key)
    return {
      key,
      label: t('pokemon.stats.' + key),
      color: STAT_COLORS[key],
      pointsBarColor: STAT_BAR_POINTS_COLOR,
      natureTrend: natureTrendForStat(n, key),
      base,
      barMax,
      barPctBase: Math.min(100, (actualNoPoints / barMax) * 100),
    }
  })
})

const statRows = computed(() => {
  const p = pokemon.value
  if (!p) return []
  const pts = statPoints.value
  const n = currentNature.value
  return baseStatRows.value.map((row) => {
    const actual = actualStatForPoints(p, pts, n, row.key)
    const barPct = Math.min(100, (actual / row.barMax) * 100)
    const barPctBase = row.barPctBase
    const barPctPoints = Math.max(0, barPct - barPctBase)
    const flexBase = barPctPoints > 0 ? Math.max(barPctBase, 0.0001) : Math.max(barPctBase, 0.0001)
    const flexPoints = Math.max(barPctPoints, 0)
    return {
      ...row,
      points: pts[row.key] || 0,
      actual,
      barPct,
      barPctBase,
      barPctPoints,
      barFlexBase: flexBase,
      barFlexPoints: flexPoints,
    }
  })
})

function normalizeMovesPayload(data) {
  if (!data) return []
  const arr = Array.isArray(data) ? data : data.moves || data.content || []
  return arr
    .map((row) => {
      if (row?.move) return { ...row.move, _learnSource: row.source, _verified: row.verified }
      return row
    })
    .filter(Boolean)
}

function typeNameOfMove(m) {
  if (typeof m.type === 'object') return m.type?.name || ''
  return m.type || m.typeName || ''
}

async function load() {
  loading.value = true
  error.value = ''
  pokemon.value = null
  matchup.value = null
  learnedMoves.value = []
  abilities.value = []
  const apiName = route.params.apiName
  try {
    const { data: all } = await pokemonRosterApi.getPokemonList()
    const arr = Array.isArray(all) ? all : []
    pokemonRosterForVgc.value = arr
    const sameApi = arr.filter((x) => x.apiName === apiName)
    const found =
      sameApi.find((x) => String(x.formId || '').endsWith('-000')) ||
      sameApi[0]
    if (!found) {
      error.value = t('pokemonDetail.notFound')
      setPageSeo({ noindex: true })
      return
    }

    const [typesRes, matchupRes, movesRes, abilitiesRes] = await Promise.allSettled([
      pokemonRosterApi.getPokemonTypes(apiName),
      pokemonRosterApi.getPokemonMatchup(apiName),
      pokemonRosterApi.getPokemonMoves(apiName),
      pokemonRosterApi.getPokemonAbilities(apiName),
    ])

    let merged = { ...found }
    if (typesRes.status === 'fulfilled') {
      const td = typesRes.value.data
      const info = td?.typesInfo || td?.types || (Array.isArray(td) ? td : null)
      if (Array.isArray(info) && info.length) {
        merged = { ...merged, typesInfo: info }
      }
    }
    pokemon.value = merged
    // GA4：名冊裡確實有這隻才送（apiName 來自名冊，不是網址原字串）
    trackEvent('pokemon_detail_view', {
      pokemon: found.apiName,
      is_mega: Boolean(found.isMega || found.mega),
      tab: tab.value,
    })

    if (matchupRes.status === 'fulfilled') {
      matchup.value = matchupRes.value.data
    }

    if (abilitiesRes.status === 'fulfilled') {
      const ad = abilitiesRes.value.data
      abilities.value = Array.isArray(ad) ? ad : []
    }

    let moves = []
    if (movesRes.status === 'fulfilled') {
      moves = normalizeMovesPayload(movesRes.value.data)
    }
    try {
      const catalog = await getMoveCatalog()
      moves = mergeMoveChineseFromCatalog(moves, catalog)
    } catch {
      /* catalog load failure still shows the list */
    }
    learnedMoves.value = moves
  } catch (e) {
    error.value = e?.response?.data?.message || e.message || t('pokemonDetail.loadFailed')
  } finally {
    loading.value = false
  }
}

// 資料載入完成後，依實際資料寫入標題、摘要與麵包屑名稱（沒有的資料不會出現在文字裡）；
// 切換語言或換一隻寶可夢時重算。載入失敗或找不到時維持路由的通用標題。
watch(
  () => [loading.value, pokemon.value, locale.value, route.path],
  () => {
    if (loading.value || !pokemon.value) return
    const text = pokemonSeoText({
      pokemon: pokemon.value,
      matchup: matchup.value,
      moves: learnedMoves.value,
      abilities: abilities.value,
      locale: locale.value,
      t,
    })
    setPageSeo({ crumbLabel: text.name, title: text.title, description: text.description })
  },
)

/** 種族值排名（和名冊中能力值已同步的寶可夢比）；沒有能力值時不顯示 */
const statRankLines = computed(() => {
  if (!pokemon.value) return []
  const roster = pokemonRosterForVgc.value
  return [
    ['rankSpeed', speedRank(roster, pokemon.value)],
    ['rankTotal', totalRank(roster, pokemon.value)],
  ]
    .filter(([, rank]) => rank)
    .map(([key, rank]) => fill(t(`seo.pokemon.${key}`), rank))
})

watch(
  () => route.params.apiName,
  () => {
    currentNature.value = 'serious'
    statPoints.value = emptyPoints()
    tab.value = tabFromQuery(route.query.tab)
    selectedMove.value = null
    abilities.value = []
    pokemonRosterForVgc.value = []
    vgcMetaReqId += 1
    vgcMeta.value = null
    vgcMetaError.value = ''
    vgcMetaLoading.value = false
    vgcMoveLookup.value = null
    vgcItemLookup.value = null
    load()
  },
  { immediate: true },
)

watch(tab, (v) => {
  if (v !== 'moves') selectedMove.value = null
  if (route.name !== 'pokemon-detail') return
  const current = tabFromQuery(route.query.tab)
  if (current === v && (v !== 'stats' || !route.query.tab)) return
  const query = { ...route.query }
  if (v === 'stats') delete query.tab
  else query.tab = v
  router.replace({ query })
})

watch(
  () => route.query.tab,
  (v) => {
    if (route.name === 'pokemon-detail') tab.value = tabFromQuery(v)
  },
)

watch(
  [tab, pokemon, vgcBattleMode],
  async () => {
    if (tab.value !== 'meta' || !pokemon.value) return
    const speciesId = limitlessSpeciesIdFromPokemon(pokemon.value)
    if (!speciesId) {
      vgcMeta.value = null
      vgcMetaError.value = ''
      vgcMoveLookup.value = null
      vgcItemLookup.value = null
      return
    }
    const id = (vgcMetaReqId += 1)
    vgcMetaLoading.value = true
    vgcMetaError.value = ''
    try {
      const [data, moveMap, itemMap] = await Promise.all([
        rankedSource
          ? fetchVgcMetaSnapshot({ battleMode: vgcBattleMode.value, speciesId, compact: true })
          : fetchVgcMetaSnapshot({ format: VGC_FORMAT, speciesId, compact: true }),
        getMoveLookupMap(),
        getItemLookupMap(),
      ])
      if (id !== vgcMetaReqId) return
      vgcMeta.value = data
      vgcMoveLookup.value = moveMap
      vgcItemLookup.value = itemMap
    } catch (e) {
      if (id !== vgcMetaReqId) return
      vgcMeta.value = null
      vgcMoveLookup.value = null
      vgcItemLookup.value = null
      vgcMetaError.value =
        e?.response?.data?.message || e?.message || t('pokemonDetail.vgcMeta.loadError')
    } finally {
      if (id === vgcMetaReqId) vgcMetaLoading.value = false
    }
  },
  { flush: 'post' },
)

const tabs = computed(() => [
  { id: 'stats', label: t('pokemonDetail.tabs.stats'), icon: 'bar_chart' },
  { id: 'moves', label: t('pokemonDetail.tabs.moves'), icon: 'bolt' },
  { id: 'matchup', label: t('pokemonDetail.tabs.matchup'), icon: 'shield' },
  { id: 'meta', label: t('pokemonDetail.tabs.meta'), icon: 'insights' },
])

const vgcMetaSummaryLine = computed(() => {
  const m = vgcMeta.value
  if (!m || m.message) return ''
  if (rankedSource) {
    return t('pokemonDetail.vgcMeta.rankedSummary', {
      source: rankedSourceLabel(m),
      mode: t(vgcBattleMode.value === 'single' ? 'vgcMetaPage.modeSingle' : 'vgcMetaPage.modeDouble'),
      season: m.season || '—',
      updated: formatMetaWindowEnd(m.sourceUpdatedAt || m.computedAt),
      n: m.rankedCount ?? 0,
    })
  }
  return t('pokemonDetail.vgcMeta.summary', {
    format: m.format ?? VGC_FORMAT,
    end: formatMetaWindowEnd(m.windowEnd),
    n: m.totalTeams ?? 0,
  })
})

const vgcSpeciesIdLine = computed(() => {
  const p = pokemon.value
  if (!p) return ''
  return limitlessSpeciesIdFromPokemon(p)
})

const vgcBringRow = computed(() => {
  const rows = rankedSource ? vgcMeta.value?.speciesRankings : vgcMeta.value?.speciesBring
  if (!Array.isArray(rows) || !rows.length) return null
  const target = (vgcSpeciesIdLine.value || '').toLowerCase()
  if (!target) return null
  const hit = rows.find((r) => (r.speciesId || '').toLowerCase() === target)
  return hit ?? rows[0] ?? null
})

/** 僅顯示可對照圖鑑多語名之列（無對應則捨棄） */
const vgcSpeciesMovesFiltered = computed(() => {
  const rows = vgcMeta.value?.speciesMoves
  if (!Array.isArray(rows)) return []
  return rows.filter((row) => vgcMoveDisplay(row.moveName))
})

const vgcSpeciesItemsFiltered = computed(() => {
  const rows = vgcMeta.value?.speciesItems
  if (!Array.isArray(rows)) return []
  return rows.filter((row) => vgcItemDisplay(row.itemLabel))
})

const vgcSpeciesTeammatesFiltered = computed(() => {
  const rows = vgcMeta.value?.speciesTeammates
  if (!Array.isArray(rows)) return []
  return rows.filter((row) => vgcTeammateDisplay(row.teammateSpeciesId))
})

// 會改變防禦相性的特性（飄浮、引火、蓄水…）。只有一個特性時直接套用；有多個時由使用者切換。
const matchupAbilityOptions = computed(() =>
  (abilities.value || []).filter((a) => abilityDefenseModifier(a)),
)
const matchupAbilityKey = ref('')
watch(
  abilities,
  (list) => {
    const only = Array.isArray(list) && list.length === 1 ? list[0] : null
    matchupAbilityKey.value = only && abilityDefenseModifier(only) ? abilityKey(only) : ''
  },
  { immediate: true },
)
const matchupAbility = computed(() =>
  matchupAbilityOptions.value.find((a) => abilityKey(a) === matchupAbilityKey.value) || null,
)
const adjustedMatchup = computed(() => applyAbilityToMatchupProfile(matchup.value, matchupAbility.value))

const matchupSections = computed(() => {
  if (!adjustedMatchup.value) return []
  const m = adjustedMatchup.value
  const sections = []
  if (m.immunities?.length) sections.push({ title: t('pokemonDetail.matchup.immune'), items: m.immunities, cls: 'immune' })
  if (m.quadResistances?.length) sections.push({ title: t('pokemonDetail.matchup.quadResist'), items: m.quadResistances, cls: 'great' })
  if (m.resistances?.length) sections.push({ title: t('pokemonDetail.matchup.resist'), items: m.resistances, cls: 'good' })
  if (m.neutral?.length) sections.push({ title: t('pokemonDetail.matchup.neutral'), items: m.neutral, cls: 'neutral-cls' })
  if (m.weaknesses?.length) sections.push({ title: t('pokemonDetail.matchup.weak'), items: m.weaknesses, cls: 'warn' })
  if (m.quadWeaknesses?.length) sections.push({ title: t('pokemonDetail.matchup.quadWeak'), items: m.quadWeaknesses, cls: 'danger' })
  return sections
})
</script>

<template>
  <div class="container arena-page page">
    <RouterLink :to="localePath('/pokemon')" class="back-link">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
      <span>{{ t('pokemonDetail.backToList') }}</span>
    </RouterLink>

    <AsyncState v-if="loading" />
    <AsyncState v-else-if="error" state="error" :message="error" />

    <template v-else-if="pokemon">
      <header class="detail-hero">
        <div class="hero-art-wrap">
          <div class="hero-art-glow"></div>
          <img class="hero-art" :src="getPokemonImageUrl(pokemon)" :alt="localizedName(pokemon)" />
        </div>
        <div class="hero-info">
          <span class="hero-dex">#{{ String(pokemon.nationalDexNumber).padStart(4, '0') }}</span>
          <h1 class="hero-name race-title">{{ pokemonNameFor(pokemon, locale) }}</h1>
          <p v-if="pokemon.displayName !== pokemonNameFor(pokemon, locale)" class="hero-en">{{ pokemon.displayName }}</p>
          <div class="hero-types">
            <span
              v-for="tp in pokemonTypesForDisplay(pokemon)"
              :key="tp.name"
              :class="typeBadgeClasses(tp.name)"
            >
              {{ t('pokemon.types.' + tp.name, tp.name) }}
            </span>
          </div>
        </div>
        <div v-if="abilities.length" class="hero-abilities">
          <div v-for="a in abilities" :key="`${a.name}-${a.slot ?? ''}`" class="ability-item">
            <div class="ability-head">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">auto_awesome</span>
              <span class="ability-name">{{ localizedName(a) }}</span>
            </div>
            <p v-if="localizedDescription(a)" class="ability-desc">
              {{ localizedDescription(a) }}
            </p>
          </div>
        </div>
        <PokemonQuickActions class="hero-actions" :api-name="pokemon.apiName" />
      </header>

      <nav class="tab-bar" role="tablist" :aria-label="localizedName(pokemon)">
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          role="tab"
          class="tab-btn"
          :class="{ active: tab === t.id }"
          :aria-selected="tab === t.id"
          @click="tab = t.id"
        >
          <span translate="no" class="material-symbols-rounded tab-icon" aria-hidden="true">{{ t.icon }}</span>
          <span>{{ t.label }}</span>
        </button>
      </nav>

      <!-- Stats -->
      <section v-show="tab === 'stats'" class="panel stats-panel">
        <div class="base-summary">
          <div class="base-summary-total">
            <span>{{ t('pokemonDetail.baseTotal') }}</span>
            <strong>{{ baseStatTotal }}</strong>
          </div>
          <p class="base-summary-note">{{ t('pokemonDetail.statsNote') }}</p>
          <ul v-if="statRankLines.length" class="base-summary-ranks">
            <li v-for="line in statRankLines" :key="line">{{ line }}</li>
          </ul>
        </div>

        <div class="nature-collapse">
          <button type="button" class="nature-toggle" @click="natureExpanded = !natureExpanded">
            <span translate="no" class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true">psychology</span>
            <span>{{ t('pokemonDetail.natureSelect') }}</span>
            <span class="nature-current-wrap">
              <span class="nature-current">{{ currentNatureLabel }}</span>
              <span v-if="!natureExpanded" class="nature-current-id">（{{ currentNature }}）</span>
            </span>
            <span translate="no" class="material-symbols-rounded toggle-arrow" :class="{ expanded: natureExpanded }" aria-hidden="true">expand_more</span>
          </button>
          <div v-show="natureExpanded" class="nature-body">
            <NatureGridSelector v-model="currentNature" />
          </div>
        </div>

        <p class="nature-effect-summary">{{ natureEffectSummary }}</p>

        <div class="ev-bar">
          <div class="ev-bar-info">
            <span>{{ t('pokemonDetail.remainingPoints') }}</span>
            <strong :class="{ 'ev-zero': remainingPoints === 0 }">{{ remainingPoints }}</strong>
            <span class="ev-total">/ {{ TOTAL_EV }}</span>
          </div>
          <div class="ev-track">
            <div class="ev-fill" :style="{ width: ((TOTAL_EV - remainingPoints) / TOTAL_EV * 100) + '%' }"></div>
          </div>
          <p class="stepper-legend">{{ t('pokemonDetail.stepperLegend', { max: MAX_PER }) }}</p>
        </div>

        <ul class="stat-list">
          <li v-for="row in statRows" :key="row.key" class="stat-row">
            <div class="stat-head">
              <span class="stat-name-col">
              <span class="stat-label-wrap">
                <span class="stat-label" :style="{ color: row.color }">{{ row.label }}</span>
                <span v-if="row.natureTrend === 'up'" class="nature-trend nature-trend-up" :title="t('pokemonDetail.natureUp')">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">trending_up</span>
                </span>
                <span v-else-if="row.natureTrend === 'down'" class="nature-trend nature-trend-down" :title="t('pokemonDetail.natureDown')">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">trending_down</span>
                </span>
              </span>
              <span class="stat-base">{{ t('pokemonDetail.baseShort') }} {{ row.base }}</span>
              </span>
              <span class="stat-actual">{{ row.actual }}</span>
              <div class="stepper">
                <button
                  type="button"
                  class="step-btn step-bulk"
                  :disabled="(statPoints[row.key] || 0) <= 0"
                  @click="clearStatPoint(row.key)"
                  :title="t('pokemonDetail.clearAll')"
                  :aria-label="t('pokemonDetail.stepAria', { stat: row.label, action: t('pokemonDetail.clearAll') })"
                >
                  <span class="bulk-label">−−</span>
                </button>
                <button
                  type="button"
                  class="step-btn"
                  :disabled="(statPoints[row.key] || 0) <= 0"
                  @click="adjustStatPoint(row.key, -1)"
                  :aria-label="t('pokemonDetail.stepAria', { stat: row.label, action: t('pokemonDetail.stepDec') })"
                >
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">remove</span>
                </button>
                <span class="pts" aria-live="polite">{{ row.points }}</span>
                <button
                  type="button"
                  class="step-btn"
                  :disabled="remainingPoints <= 0 || (statPoints[row.key] || 0) >= MAX_PER"
                  @click="adjustStatPoint(row.key, 1)"
                  :aria-label="t('pokemonDetail.stepAria', { stat: row.label, action: t('pokemonDetail.stepInc') })"
                >
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">add</span>
                </button>
                <button
                  type="button"
                  class="step-btn step-bulk"
                  :disabled="remainingPoints <= 0 || (statPoints[row.key] || 0) >= MAX_PER"
                  @click="maxStatPoint(row.key)"
                  :title="t('pokemonDetail.fillAll')"
                  :aria-label="t('pokemonDetail.stepAria', { stat: row.label, action: t('pokemonDetail.fillAll') })"
                >
                  <span class="bulk-label">++</span>
                </button>
              </div>
            </div>
            <div class="bar-track">
              <div class="bar-composite" :style="{ width: row.barPct + '%' }">
                <div
                  class="bar-seg bar-seg-base"
                  :style="{
                    flex: `${row.barFlexBase} 1 0%`,
                    background: `linear-gradient(90deg, ${row.color}, color-mix(in srgb, ${row.color} 55%, transparent))`,
                  }"
                />
                <div
                  v-if="row.barPctPoints > 0"
                  class="bar-seg bar-seg-points"
                  :style="{
                    flex: `${row.barFlexPoints} 1 0%`,
                    background: `linear-gradient(90deg, ${row.pointsBarColor}, color-mix(in srgb, ${row.pointsBarColor} 67%, transparent))`,
                  }"
                />
              </div>
            </div>
          </li>
        </ul>

        <!-- 速度線參考（資料驅動） -->
        <div v-if="speedBenchmarks" class="speed-ref">
          <h2 class="speed-ref-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">speed</span>
            {{ t('pokemonDetail.speedRef.title') }}
          </h2>
          <div class="speed-ref-grid">
            <div class="speed-ref-cell">
              <span class="speed-ref-label">{{ t('pokemonDetail.speedRef.noEv') }}</span>
              <strong>{{ speedBenchmarks.noEv }}</strong>
            </div>
            <div class="speed-ref-cell">
              <span class="speed-ref-label">{{ t('pokemonDetail.speedRef.max') }}</span>
              <strong>{{ speedBenchmarks.maxSpd }}</strong>
            </div>
            <div class="speed-ref-cell">
              <span class="speed-ref-label">{{ t('pokemonDetail.speedRef.extreme') }}</span>
              <strong>{{ speedBenchmarks.extreme }}</strong>
            </div>
            <div class="speed-ref-cell">
              <span class="speed-ref-label">{{ t('pokemonDetail.speedRef.doubled') }}</span>
              <strong>{{ speedBenchmarks.maxDoubled }}</strong>
            </div>
            <div class="speed-ref-cell">
              <span class="speed-ref-label">{{ t('pokemonDetail.speedRef.extremeDoubled') }}</span>
              <strong>{{ speedBenchmarks.extremeDoubled }}</strong>
            </div>
          </div>
          <p class="speed-ref-note">
            {{ t('pokemonDetail.speedRef.note') }}
            <RouterLink :to="localePath('/speed-tiers')" class="speed-ref-link">{{ t('pokemonDetail.speedRef.link') }}</RouterLink>
          </p>
        </div>
      </section>

      <!-- Moves -->
      <section v-show="tab === 'moves'" class="panel">
        <p v-if="!learnedMoves.length" class="empty-hint">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
          {{ t('pokemonDetail.noMoveData') }}
        </p>
        <div v-else class="moves-table-wrap">
          <table class="detail-moves-table">
            <thead>
              <tr>
                <th class="sortable-th" @click="toggleMoveSort('name')">
                  {{ t('pokemonDetail.moveTable.name') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'name' }">{{ moveSortKey === 'name' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('type')">
                  {{ t('pokemonDetail.moveTable.type') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'type' }">{{ moveSortKey === 'type' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('category')">
                  {{ t('pokemonDetail.moveTable.category') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'category' }">{{ moveSortKey === 'category' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('power')">
                  {{ t('pokemonDetail.moveTable.power') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'power' }">{{ moveSortKey === 'power' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('accuracy')">
                  {{ t('pokemonDetail.moveTable.accuracy') }}
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'accuracy' }">{{ moveSortKey === 'accuracy' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
                <th class="sortable-th" @click="toggleMoveSort('pp')">
                  PP
                  <span class="sort-arrow" :class="{ active: moveSortKey === 'pp' }">{{ moveSortKey === 'pp' ? (moveSortDir === 'asc' ? '▲' : '▼') : '⇅' }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="m in sortedMoves"
                :key="m.id ?? m.name"
                class="move-row-click"
                :class="{ 'move-row-selected': selectedMove && moveRowKey(selectedMove) === moveRowKey(m) }"
                @click="toggleMoveDetail(m)"
              >
                <td class="move-name-cell">{{ localizedName(m) || m.name }}</td>
                <td>
                  <span v-if="typeNameOfMove(m)" :class="typeBadgeClasses(typeNameOfMove(m))">
                    {{ typeof m.type === 'object' ? localizedTypeName(m.type) : t('pokemon.types.' + typeNameOfMove(m)) }}
                  </span>
                </td>
                <td>
                  <span v-if="m.category" :class="'category-badge ' + (m.category || '').toLowerCase()">
                    {{ categoryLabel(m.category) }}
                  </span>
                </td>
                <td class="num-cell">{{ m.power ?? '—' }}</td>
                <td class="num-cell">{{ m.accuracy != null ? m.accuracy + '%' : '—' }}</td>
                <td class="num-cell">{{ m.pp ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Matchup -->
      <section v-show="tab === 'matchup'" class="panel">
        <template v-if="matchupSections.length">
          <div v-if="matchupAbilityOptions.length" class="matchup-ability-note">
            <p v-if="matchupAbility">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">auto_awesome</span>
              {{ t('pokemonDetail.matchup.abilityApplied', { name: localizedName(matchupAbility) }) }}
            </p>
            <p v-else>
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
              {{ t('pokemonDetail.matchup.abilityNotApplied') }}
            </p>
            <div v-if="(abilities || []).length > 1" class="matchup-ability-chips" role="group" :aria-label="t('pokemonDetail.matchup.abilityChooser')">
              <button
                type="button"
                class="matchup-ability-chip"
                :class="{ active: !matchupAbilityKey }"
                :aria-pressed="!matchupAbilityKey"
                @click="matchupAbilityKey = ''"
              >{{ t('pokemonDetail.matchup.abilityNone') }}</button>
              <button
                v-for="a in matchupAbilityOptions"
                :key="abilityKey(a)"
                type="button"
                class="matchup-ability-chip"
                :class="{ active: matchupAbilityKey === abilityKey(a) }"
                :aria-pressed="matchupAbilityKey === abilityKey(a)"
                @click="matchupAbilityKey = abilityKey(a)"
              >{{ localizedName(a) }}</button>
            </div>
          </div>
          <div class="matchup-grid">
            <div v-for="sec in matchupSections" :key="sec.title" class="matchup-group">
              <h3 :class="['matchup-title', sec.cls]">{{ sec.title }}</h3>
              <div class="matchup-badges">
                <span v-for="item in sec.items" :key="item.type" :class="`type-badge ${item.type}`">
                  {{ t('pokemon.types.' + item.type, item.type) }}<small v-if="item.byAbility" class="matchup-by-ability">{{ t('pokemonDetail.matchup.byAbility') }}</small>
                </span>
              </div>
            </div>
          </div>
        </template>
        <template v-else-if="matchup">
          <pre class="raw-json">{{ JSON.stringify(matchup, null, 2) }}</pre>
        </template>
        <p v-else class="empty-hint">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
          {{ t('pokemonDetail.noMatchupData') }}
        </p>
      </section>

      <!-- VGC / Limitless meta -->
      <section v-show="tab === 'meta'" class="panel vgc-meta-panel">
        <p class="meta-footnote">{{ t(rankedSource ? 'pokemonDetail.vgcMeta.rankedFootnote' : 'pokemonDetail.vgcMeta.footnote') }}</p>
        <SegmentedControl
          v-if="rankedSource && tab === 'meta'"
          v-model="vgcBattleMode"
          class="vgc-mode-toggle"
          size="sm"
          :options="battleModeOptions"
          :aria-label="t('vgcMetaPage.battleModeLabel')"
        />
        <p v-if="vgcMetaLoading" class="empty-hint">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">hourglass_empty</span>
          {{ t('pokemonDetail.vgcMeta.loading') }}
        </p>
        <AsyncState v-else-if="vgcMetaError" state="error" :message="vgcMetaError" />
        <template v-else-if="vgcMeta">
          <template v-if="vgcMeta.message">
            <p class="empty-hint">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
              {{ t('pokemonDetail.vgcMeta.noData') }}
            </p>
          </template>
          <template v-else>
            <p class="vgc-meta-summary">{{ vgcMetaSummaryLine }}</p>
            <RankedSourceAttribution v-if="rankedSource && vgcMeta && !vgcMeta.message" :meta="vgcMeta" />
            <!-- <p v-if="vgcSpeciesIdLine" class="vgc-species-id mono">
              {{ t('pokemonDetail.vgcMeta.speciesKey', { id: vgcSpeciesIdLine }) }}
            </p> -->
            <p v-if="vgcMeta.lowSampleWarning" class="meta-warn">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
              {{ t('pokemonDetail.vgcMeta.lowSample') }}
            </p>

            <template v-if="vgcBringRow">
              <h3 class="vgc-section-title">{{ t(rankedSource ? 'pokemonDetail.vgcMeta.rankTitle' : 'pokemonDetail.vgcMeta.bringTitle') }}</h3>
              <p class="vgc-bring-line">
                {{
                  rankedSource
                    ? t('pokemonDetail.vgcMeta.rankValue', { rank: vgcBringRow.rank ?? '—' })
                    : t('pokemonDetail.vgcMeta.bringValue', { pct: formatMetaRate(vgcBringRow.bringRate) })
                }}
              </p>
            </template>

            <template v-if="vgcSpeciesMovesFiltered.length">
              <h3 class="vgc-section-title">{{ t('pokemonDetail.vgcMeta.movesTitle') }}</h3>
              <div class="vgc-table-scroll">
                <table class="vgc-meta-table">
                  <thead>
                    <tr>
                      <th>{{ t('pokemonDetail.vgcMeta.colMove') }}</th>
                      <th>{{ t('pokemonDetail.vgcMeta.colPresence') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in vgcSpeciesMovesFiltered" :key="row.moveName">
                      <td class="vgc-move-name-cell">{{ vgcMoveDisplay(row.moveName) }}</td>
                      <td class="num">{{ formatMetaRate(row.presenceRate) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>

            <template v-if="vgcSpeciesItemsFiltered.length">
              <h3 class="vgc-section-title">{{ t('pokemonDetail.vgcMeta.itemsTitle') }}</h3>
              <div class="vgc-table-scroll vgc-table-scroll-short">
                <table class="vgc-meta-table">
                  <thead>
                    <tr>
                      <th>{{ t('pokemonDetail.vgcMeta.colItem') }}</th>
                      <th>{{ t('pokemonDetail.vgcMeta.colItemRate') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in vgcSpeciesItemsFiltered" :key="row.itemLabel">
                      <td class="item-name-cell">
                        <ItemIcon :item="vgcItemForDisplay(row.itemLabel)" :size="20" />
                        {{ vgcItemDisplay(row.itemLabel) }}
                      </td>
                      <td class="num">{{ formatMetaRate(row.rate) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>

            <template v-if="vgcSpeciesTeammatesFiltered.length">
              <h3 class="vgc-section-title">{{ t('pokemonDetail.vgcMeta.teammatesTitle') }}</h3>
              <p class="vgc-teammates-footnote">{{ t('pokemonDetail.vgcMeta.teammatesFootnote') }}</p>
              <div class="vgc-table-scroll vgc-table-scroll-short">
                <table class="vgc-meta-table">
                  <thead>
                    <tr>
                      <th>{{ t('pokemonDetail.vgcMeta.colTeammate') }}</th>
                      <th>{{ t('pokemonDetail.vgcMeta.colTeammateRate') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in vgcSpeciesTeammatesFiltered" :key="row.teammateSpeciesId">
                      <td class="vgc-teammate-name-cell" :title="row.teammateSpeciesId">
                        {{ vgcTeammateDisplay(row.teammateSpeciesId) }}
                      </td>
                      <td class="num">{{ formatMetaRate(row.teammateRate) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>

            <p
              v-if="
                !vgcBringRow &&
                !vgcSpeciesMovesFiltered.length &&
                !vgcSpeciesItemsFiltered.length &&
                !vgcSpeciesTeammatesFiltered.length
              "
              class="empty-hint"
            >
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
              {{ t('pokemonDetail.vgcMeta.noData') }}
            </p>
          </template>
        </template>
        <MetaRollPanel
          v-if="tab === 'meta' && (!rankedSource || vgcBattleMode === 'double')"
          :species-id="vgcSpeciesIdLine"
          :roster="pokemonRosterForVgc"
        />
      </section>

      <PokemonRelated :pokemon="pokemon" :roster="pokemonRosterForVgc" />
    </template>

    <Teleport to="body">
      <div
        v-if="selectedMove"
        class="move-detail-backdrop"
        aria-modal="true"
        role="dialog"
        aria-labelledby="move-detail-title"
        @click.self="closeMoveDetail"
      >
        <div class="move-detail-modal" @click.stop>
          <button type="button" class="move-detail-close" :aria-label="t('common.close')" @click="closeMoveDetail">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
          </button>

          <h2 id="move-detail-title" class="move-detail-title">
            {{ localizedName(selectedMove) || selectedMove.name }}
          </h2>
          <p v-if="selectedMove.displayName" class="move-detail-sub">
            {{ selectedMove.displayName }}
          </p>
          <p class="move-detail-slug mono">{{ selectedMove.name }}</p>

          <div class="move-detail-stats">
            <div v-if="typeNameOfMove(selectedMove)" class="move-detail-stat">
              <span class="move-detail-stat-label">{{ t('pokemonDetail.moveTable.type') }}</span>
              <span :class="typeBadgeClasses(typeNameOfMove(selectedMove))">
                {{ typeof selectedMove.type === 'object' ? localizedTypeName(selectedMove.type) : t('pokemon.types.' + typeNameOfMove(selectedMove)) }}
              </span>
            </div>
            <div v-if="selectedMove.category" class="move-detail-stat">
              <span class="move-detail-stat-label">{{ t('pokemonDetail.moveTable.category') }}</span>
              <span :class="'category-badge ' + (selectedMove.category || '').toLowerCase()">
                {{ categoryLabel(selectedMove.category) }}
              </span>
            </div>
            <div class="move-detail-stat">
              <span class="move-detail-stat-label">{{ t('pokemonDetail.moveTable.power') }}</span>
              <span class="move-detail-stat-val">{{ selectedMove.power ?? '—' }}</span>
            </div>
            <div class="move-detail-stat">
              <span class="move-detail-stat-label">{{ t('pokemonDetail.moveTable.accuracy') }}</span>
              <span class="move-detail-stat-val">{{
                selectedMove.accuracy != null ? selectedMove.accuracy + '%' : '—'
              }}</span>
            </div>
            <div class="move-detail-stat">
              <span class="move-detail-stat-label">PP</span>
              <span class="move-detail-stat-val">{{ selectedMove.pp ?? '—' }}</span>
            </div>
          </div>

          <div v-if="localizedDescription(selectedMove)" class="move-detail-desc-block">
            <h3 class="move-detail-desc-heading">{{ t('pokemonDetail.effectDesc') }}</h3>
            <p class="move-detail-desc">{{ localizedDescription(selectedMove) }}</p>
          </div>
          
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.back-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 24px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  transition: color 0.2s;
}

.back-link:hover {
  color: var(--text-primary);
}

.back-link .material-symbols-rounded {
  font-size: 18px;
}

.detail-hero {
  display: grid;
  grid-template-columns: 140px minmax(0, 1fr);
  gap: 14px 32px;
  align-items: center;
  margin-bottom: 24px;
  padding: 32px;
  background: linear-gradient(115deg, var(--arena-base) 18%, transparent 18%), var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  backdrop-filter: var(--glass-blur);
  animation: fadeIn 0.4s ease;
}

.hero-art-wrap {
  grid-row: 1 / 4;
  position: relative;
  width: 140px;
  height: 140px;
  flex-shrink: 0;
}

.hero-art-glow {
  position: absolute;
  inset: -20px;
  border-radius: 50%;
  border: 1px solid var(--border-light);
  background: var(--arena-dots), var(--accent-soft);
}

.hero-art {
  width: 100%;
  height: 100%;
  object-fit: contain;
  position: relative;
  z-index: 1;
  filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.4));
}

.hero-info {
  min-width: 0;
  overflow-wrap: anywhere;
}

.hero-dex {
  font: italic 900 24px/1.1 var(--arena-numbers);
  color: var(--accent-text);
}

.hero-name {
  font-size: var(--fs-2xl);
  font-weight: 800;
  margin: 4px 0;
  letter-spacing: -0.03em;
}

.hero-en {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  margin-bottom: 12px;
}

.hero-types {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.hero-abilities {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 8px;
}

.ability-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  border: 1px solid var(--border);
  max-width: 100%;
}

.ability-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
}

.ability-head .material-symbols-rounded {
  font-size: 14px;
  color: var(--accent-text);
}

.ability-name {
  font-size: var(--fs-sm);
  font-weight: 600;
}

.ability-desc {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  line-height: 1.5;
  word-break: break-word;
}

.tab-bar {
  display: flex;
  gap: 6px;
  margin-bottom: 20px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.tab-btn {
  min-height: var(--control-h);
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-muted);
  padding: 10px 18px;
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  font-weight: 600;
  white-space: nowrap;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.tab-icon {
  font-size: 18px;
}

.tab-btn:hover {
  color: var(--text-secondary);
  border-color: var(--border-light);
}

.tab-btn.active {
  border-color: var(--accent);
  color: var(--accent-text);
  background: var(--accent-soft);
}

.panel {
  padding: 24px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--bg-card);
  backdrop-filter: var(--glass-blur);
  animation: fadeIn 0.3s ease;
}

.speed-ref {
  margin-top: 28px;
  padding: 20px 24px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.speed-ref-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-md);
  font-weight: 700;
  margin-bottom: 8px;
}

.speed-ref-title .material-symbols-rounded {
  font-size: 20px;
  color: var(--accent-text);
}

.speed-ref-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 10px;
}

.speed-ref-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  text-align: center;
}

.speed-ref-label {
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.speed-ref-cell strong {
  font-size: var(--fs-lg);
  color: var(--text-primary);
}

.speed-ref-note {
  margin-top: 12px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  line-height: 1.7;
}

.speed-ref-link {
  color: var(--accent-text);
  text-decoration: underline;
}

.stats-panel {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.nature-collapse {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.nature-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 14px 18px;
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
  text-align: left;
  transition: background 0.15s;
}

.nature-toggle:hover {
  background: rgba(255, 255, 255, 0.06);
}

.nature-current-wrap {
  margin-left: auto;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px 6px;
  max-width: 55%;
}

.nature-current {
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-primary);
}

.nature-current-id {
  font-size: var(--fs-xs);
  font-weight: 500;
  color: var(--text-muted);
}

.toggle-arrow {
  font-size: 20px;
  color: var(--text-muted);
  transition: transform 0.25s ease;
}

.toggle-arrow.expanded {
  transform: rotate(180deg);
}

.nature-body {
  padding: 16px 18px 18px;
  border-top: 1px solid var(--border);
  animation: fadeIn 0.2s ease;
}

.nature-effect-summary {
  margin: 0;
  padding: 10px 14px;
  font-size: var(--fs-sm);
  line-height: 1.5;
  color: var(--text-secondary);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.ev-bar {
  padding: 16px 20px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.ev-bar-info {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: var(--fs-sm);
  margin-bottom: 10px;
  color: var(--text-secondary);
}

.ev-bar-info strong {
  font-size: var(--fs-lg);
  color: var(--text-primary);
}

.ev-zero {
  color: var(--accent-text) !important;
}

.ev-total {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.ev-track {
  height: 6px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
}

.ev-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, var(--accent), #ffb86b);
  transition: width 0.3s ease;
}

.stat-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.stat-row {
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}

.stat-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.stat-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.base-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-bottom: 16px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.02);
}

.base-summary-total {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.base-summary-total strong {
  color: var(--text-primary);
  font-size: var(--fs-xl);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.base-summary-note {
  flex: 1 1 240px;
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.base-summary-ranks {
  flex: 1 1 100%;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}

.stepper-legend {
  margin: 8px 0 0;
  color: var(--text-muted);
  font-size: var(--fs-xs);
}

.stat-name-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 4.5em;
}

.stat-base {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.stat-label-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.stat-label {
  font-weight: 700;
  min-width: 3em;
  font-size: var(--fs-sm);
}

.nature-trend {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.nature-trend .material-symbols-rounded {
  font-size: 18px;
  font-variation-settings: 'FILL' 1;
}

.nature-trend-up {
  color: var(--success);
}

.nature-trend-down {
  color: var(--danger);
}

.stat-base {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  min-width: 2em;
}

.stepper {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.step-btn {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-secondary);
  transition: background-color 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s, transform 0.15s, opacity 0.15s;
}

.step-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.08);
  border-color: var(--border-light);
}

.step-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.step-btn .material-symbols-rounded {
  font-size: 16px;
}

.step-bulk {
  background: rgba(255, 255, 255, 0.02);
  border-color: rgba(255, 255, 255, 0.05);
}

.step-bulk:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.06);
  border-color: var(--accent);
}

.bulk-label {
  font-size: var(--fs-xs);
  font-weight: 800;
  letter-spacing: -1px;
  line-height: 1;
}

.pts {
  min-width: 2em;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  font-size: var(--fs-sm);
}

.stat-actual {
  font-weight: 800;
  font-size: var(--fs-lg);
  min-width: 3em;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.bar-track {
  height: 8px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
}

.bar-composite {
  display: flex;
  height: 100%;
  min-width: 0;
  border-radius: var(--radius-pill);
  overflow: hidden;
  transition: width 0.3s ease;
}

.bar-seg {
  min-width: 0;
  height: 100%;
  transition: flex 0.25s ease;
}

.bar-seg-points {
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
}

.stat-formula {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  text-align: center;
  padding-top: 4px;
}

.move-table-hint {
  margin: 0 0 10px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

.moves-table-wrap {
  overflow-x: auto;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
}

.move-row-click {
  cursor: pointer;
  transition: background 0.15s ease;
}

.move-row-selected {
  background: rgba(230, 83, 79, 0.08) !important;
  box-shadow: inset 0 0 0 1px rgba(230, 83, 79, 0.25);
}

.detail-moves-table {
  width: 100%;
  border-collapse: collapse;
  background: rgba(255, 255, 255, 0.02);
}

.detail-moves-table th {
  text-align: left;
  padding: 12px 14px;
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-bottom: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.02);
}

.sortable-th {
  cursor: pointer;
  user-select: none;
  transition: color 0.15s;
}
.sortable-th:hover {
  color: var(--text-primary);
}
.sort-arrow {
  font-size: var(--fs-2xs);
  margin-left: 4px;
  opacity: 0.35;
  transition: opacity 0.15s;
}
.sort-arrow.active {
  opacity: 1;
  color: var(--accent-text);
}

.detail-moves-table td {
  padding: 10px 14px;
  font-size: var(--fs-sm);
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}

.detail-moves-table tr:last-child td {
  border-bottom: none;
}

.detail-moves-table tr:hover {
  background: rgba(255, 255, 255, 0.03);
}

.detail-moves-table .move-name-cell {
  font-weight: 600;
}

.detail-moves-table .num-cell {
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  color: var(--text-secondary);
}

.move-detail-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  animation: fadeIn 0.2s ease;
}

.move-detail-modal {
  position: relative;
  width: 100%;
  max-width: 440px;
  max-height: min(88vh, 640px);
  overflow-y: auto;
  padding: 24px 22px 20px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--bg-secondary);
  box-shadow: var(--shadow-lg);
  animation: slideUp 0.25s ease;
}

.move-detail-close {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-secondary);
  transition: background 0.15s, color 0.15s;
}

.move-detail-close:hover {
  background: rgba(255, 255, 255, 0.1);
  color: var(--text-primary);
}

.move-detail-title {
  font-size: var(--fs-xl);
  font-weight: 800;
  margin: 0 40px 6px 0;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.move-detail-sub {
  margin: 0 0 4px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

.move-detail-slug {
  margin: 0 0 18px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.move-detail-stats {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px 16px;
  margin-bottom: 16px;
}

.move-detail-stat {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.move-detail-stat-label {
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.4px;
}

.move-detail-stat-val {
  font-size: var(--fs-md);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.move-detail-meta {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  margin-bottom: 16px;
  line-height: 1.5;
}

.move-detail-meta-label {
  font-weight: 600;
  margin-right: 6px;
  color: var(--text-secondary);
}

.move-detail-meta-sep {
  margin: 0 6px;
}

.move-detail-desc-block {
  margin-bottom: 18px;
}

.move-detail-desc-heading {
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin: 0 0 8px;
}

.move-detail-desc {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  line-height: 1.65;
}

.move-detail-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--accent-text);
  transition: opacity 0.15s;
}

.move-detail-link:hover {
  opacity: 0.9;
}

.matchup-ability-note {
  margin-bottom: 16px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}
.matchup-ability-note p { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; }
.matchup-ability-note .material-symbols-rounded { font-size: 18px; }
.matchup-ability-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.matchup-ability-chip {
  min-height: 36px;
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font: inherit;
  cursor: pointer;
}
.matchup-ability-chip.active { border-color: var(--accent); background: var(--accent-soft, rgba(230, 83, 79, 0.12)); font-weight: 600; }
.matchup-by-ability {
  margin-left: 4px;
  padding: 0 4px;
  border-radius: var(--radius-xs);
  background: rgba(0, 0, 0, 0.35);
  font-size: var(--fs-2xs);
}
.matchup-grid {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.matchup-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.matchup-title {
  font-size: var(--fs-sm);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.matchup-title.danger { color: var(--danger); }
.matchup-title.warn { color: var(--warning); }
.matchup-title.good { color: var(--success); }
.matchup-title.great { color: var(--success); }
.matchup-title.immune { color: var(--eff-immune); }
.matchup-title.neutral-cls { color: var(--text-muted); }

.matchup-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.vgc-meta-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.vgc-mode-toggle {
  margin-bottom: var(--space-3);
}
.vgc-teammates-footnote {
  margin: -4px 0 10px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  line-height: 1.45;
}

.vgc-meta-summary {
  margin: 0;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-secondary);
}

.vgc-species-id {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.meta-warn {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: rgba(250, 180, 50, 0.12);
  border: 1px solid rgba(250, 180, 50, 0.35);
  color: var(--warning);
  font-size: var(--fs-sm);
}

.vgc-section-title {
  margin: 8px 0 0;
  font-size: var(--fs-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--text-muted);
}

.vgc-bring-line {
  margin: 0;
  font-size: var(--fs-md);
  color: var(--text-primary);
}

.vgc-table-scroll {
  max-height: 420px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.vgc-table-scroll-short {
  max-height: 280px;
}

.vgc-meta-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.vgc-meta-table th,
.vgc-meta-table td {
  padding: 10px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}

.vgc-meta-table th {
  position: sticky;
  top: 0;
  background: var(--bg-secondary);
  font-weight: 600;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.vgc-meta-table td.num {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  width: 1%;
}

.item-name-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.vgc-move-name-cell {
  font-weight: 500;
  color: var(--text-primary);
}

.vgc-teammate-name-cell {
  font-weight: 500;
  color: var(--text-primary);
}

.empty-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.empty-hint .material-symbols-rounded {
  font-size: 18px;
}

.raw-json {
  margin: 0;
  padding: 16px;
  border-radius: var(--radius-sm);
  background: rgba(0, 0, 0, 0.2);
  border: 1px solid var(--border);
  font-size: var(--fs-xs);
  overflow-x: auto;
  color: var(--text-muted);
  font-family: 'SF Mono', ui-monospace, monospace;
}

@media (max-width: 768px) {
  .detail-hero {
    grid-template-columns: 86px minmax(0, 1fr);
    padding: 16px;
    gap: 14px 18px;
    margin-bottom: 16px;
  }

  .hero-art-wrap { grid-row: auto; width: 86px; height: 86px; }
  .hero-art-glow { inset: -6px; }
  .hero-abilities, .hero-actions { grid-column: 1 / -1; }
  .detail-hero .hero-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hero-actions :deep(.quick-action) {
    justify-content: center;
    padding: 6px;
    border-radius: var(--radius-sm);
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: center;
  }

  .hero-name {
    font-size: var(--fs-xl);
  }

  .tab-bar {
    gap: 4px;
  }

  .tab-btn {
    padding: 8px 14px;
    font-size: var(--fs-sm);
  }

  .panel {
    padding: 18px;
  }
}

</style>
