<script setup>
import { BUILDER_SOURCE, useTeamSources } from '../composables/useTeamSources'
import BattleModeSwitch from '../components/ui/BattleModeSwitch.vue'
import { SP_ORDER, NB_ORDER, encodeSide, toBase64Url } from '../utils/damageShare'
import CommonRivalPicker from '../components/CommonRivalPicker.vue'
import PlannerSync from '../components/PlannerSync.vue'
import { useBuildGoals } from '../composables/useBuildGoals'
import { useLocalePath } from '../composables/useLocalePath'
import { liveProfile, rivalSpeed } from '../utils/buildGoals'
import { buildMegaCandidatesByDex, resolveEffectivePokemon } from '../utils/battleRules'
import {
  makeDamageScenario, withPercent, describeKo, moveTypeName, moveSlug,
  isMega, isPhysicalMove, normalizeTypesFromPokemon, speedOf, computeStat,
} from '../utils/damageInputs'
import QuickDamagePanel from '../components/QuickDamagePanel.vue'
import SectionJumps from '../components/ui/SectionJumps.vue'
import { useBattlePreference } from '../composables/useBattlePreference'
import AsyncState from '../components/ui/AsyncState.vue'
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { ref, reactive, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { findPokemonByApiName, queryString } from '../utils/pokemonHandoff'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName, localizedDescription } from '../utils/localizedName'
import { sortMoves } from '../utils/moveSort'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { useTeamStore } from '../composables/useTeamStore'
import { useAuth } from '../composables/useAuth'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { normalizeSearchKeyword, includesNormalized } from '../utils/searchNormalize'
import {
  isStatusLikeMove, abilityAffects, DAMAGE_ABILITIES, ABILITY_TOGGLES,
  SPECIAL_VS_DEFENSE_MOVES, TERRAINS, WEATHERS, SCREENS, ATK_ITEMS, DEF_ITEMS, STATUS_CONDITIONS,
} from '../utils/damageCalc'
import {
  calcScenario, MOVE_CONDITIONS, moveHitRange, defaultHits, isWeightMove, usesWeightRatio,
  SPEED_MOVES, ATTACKER_HP_MOVES, DEFENDER_HP_MOVES,
} from '../utils/damageScenario'
import { getDamageCalcItemSpriteSlug } from '../utils/itemImage'
import { getItemCatalog } from '../utils/itemCatalog'
import { getAbilityCatalog } from '../utils/abilityCatalog'
import { FIXED_POWERLESS, moveDrawbacks } from '../utils/moveTraits'
import { copyText } from '../utils/clipboard'
import { withShareSource, xIntentUrl, shareHashtags } from '../utils/share'
import { trackEvent, createSettledTracker } from '../utils/analytics'
import { hasMoveFlags, isContactMove, hasSecondaryEffect, isSpreadMove } from '../data/moveFlags'
import { speciesWeight } from '../data/speciesWeights'
import ItemIcon from '../components/ItemIcon.vue'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'
import PokemonPicker from '../components/ui/PokemonPicker.vue'

const EV_PRESETS = [0, 4, 12, 20, 32]
const HP_PRESETS = [100, 75, 50, 33, 25]
const RANK_OPTIONS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]
const METRONOME_OPTIONS = [1, 2, 3, 4, 5]
const RAGE_FIST_OPTIONS = [0, 1, 2, 3, 4, 5, 6]
const MAX_COMPARE = 4
const TOTAL_EV = 66
const MAX_PER = 32
const NATURE_IDS = Object.keys(NATURE_DEFS)
/** 招式選單用的分類圖示 */
const CATEGORY_ICONS = { PHYSICAL: 'swords', SPECIAL: 'auto_awesome' }

const { t, te, tm, rt, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { teamMembers } = useTeamStore()
const { isLoggedIn, waitForInit } = useAuth()

const loading = ref(true)
const allPokemon = ref([])
const learnableMoves = ref([])
const myTeams = ref([])
const myTeamsLoading = ref(false)
const myTeamsError = ref('')
const selectedImportSource = ref(BUILDER_SOURCE)
const selectedSavedTeamMembers = ref(Array.from({ length: 6 }, () => null))
const selectedSavedTeamLoading = ref(false)
const selectedSavedTeamError = ref('')
const savedTeamSnapshotCache = new Map()
// 手機上預設收起隊伍列，讓攻擊方／防禦方留在第一屏
const teamImportCollapsed = ref(
  typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches,
)

const ALL_STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']

function freshStatPoints() {
  return { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 }
}
/** 攻守兩邊都保存五項性格加減，交換攻守時才能完整帶過去 */
function freshNatureBoost() {
  return { attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 }
}
function freshSide(extra) {
  return {
    pokemon: null, types: [],
    natureBoost: freshNatureBoost(),
    statPoints: freshStatPoints(),
    /** 這隻寶可夢可以有的特性（特性圖鑑資料），用來排序選單與自動選擇 */
    abilityOptions: [],
    ability: null, item: null, rank: 0,
    status: null,
    /** 目前 HP（%）：影響猛火、噴火、多重鱗片、硬壓、擊倒判定 */
    hpPct: 100,
    /** 從隊伍匯入時的招式；teamMovesFor 記錄是哪一隻寶可夢的，換寶可夢後自動失效 */
    teamMoves: [],
    teamMovesFor: null,
    ...extra,
  }
}

const attacker = reactive(freshSide({
  /** 招式不在旗標表內時，硬爪（接觸類）、強行（追加效果）的套用條件由使用者確認 */
  abilityCondition: true,
  crit: false,
  /** 引火已發動、分析（後攻）、正電／負電的同伴等條件 */
  abilityOn: false,
  /** 已倒下的同伴數（大將） */
  alliesFainted: 0,
  /** 輔助力量：提升中的能力等級總和 */
  boostCount: 0,
  /** 節拍器：連續使用的第幾次（1 = 第 2 次使用） */
  metronomeUses: 1,
}))

const defender = reactive(freshSide({
  /** 欺詐：目標的攻擊等級 */
  atkRank: 0,
}))

/** 道具圖鑑、特性圖鑑（slug → 資料），用來顯示在地化名稱與說明 */
const itemCatalogBySlug = ref(new Map())
const abilityCatalogBySlug = ref(new Map())

/** 場地：對戰形式、天候、場地、雙方場上的狀態。冠軍賽以雙打為主，預設雙打。 */
function freshSideField() {
  return { helpingHand: false, screen: null, friendGuard: false, stealthRock: false }
}
const { teamFormat } = useBattlePreference()
function freshField() {
  return {
    format: teamFormat.value,
    weather: null,
    terrain: null,
    /** 攻擊方、防禦方各自場上的狀態；交換攻守時跟著兩邊的寶可夢一起交換 */
    sides: { attacker: freshSideField(), defender: freshSideField() },
    /** 全體技是否命中 2 個以上目標；選招時依招式自動設定 */
    spreadHitsMultiple: true,
  }
}
const field = reactive(freshField())
if (['singles', 'doubles'].includes(route.query.format)) field.format = route.query.format
const modes = ['quick', 'batch', 'advanced']
const modeIcons = { quick: 'bolt', batch: 'groups', advanced: 'tune' }
const calcMode = ref(route.query.calc ? 'advanced' : modes.includes(route.query.mode) ? route.query.mode : 'quick')
const advanced = computed(() => calcMode.value === 'advanced')
const fieldOpen = ref(false)
const modeBar = ref(null)
const quickPanel = ref(null)
const advancedVisited = ref(advanced.value)
function switchMode(mode) {
  if (mode === 'advanced' && !advancedVisited.value) {
    advancedVisited.value = true
    if (quickPanel.value?.openSelection()) return
  }
  calcMode.value = mode
}
const handoff = ref(0)
const isDoubles = computed(() => field.format === 'doubles')
/** 已倒下的同伴數：單打帶 3 隻最多 2，雙打帶 4 隻最多 3 */
const faintedOptions = computed(() => (isDoubles.value ? [0, 1, 2, 3] : [0, 1, 2]))
watch(isDoubles, (d) => {
  if (d) return
  attacker.alliesFainted = Math.min(attacker.alliesFainted, 2)
  lastRespectsBoostCount.value = Math.min(lastRespectsBoostCount.value, 2)
})
const activeField = computed(() => [
  field.weather, field.terrain, field.sides.defender.screen, field.sides.defender.stealthRock,
  isDoubles.value && field.sides.attacker.helpingHand, isDoubles.value && field.sides.defender.friendGuard,
  isDoubles.value && !field.spreadHitsMultiple,
].filter(Boolean).length)
const atkField = computed(() => field.sides.attacker)
const defField = computed(() => field.sides.defender)
function resetField() {
  Object.assign(field, freshField(), { format: field.format })
}

const selectedMove = ref(null)
const moveSearch = ref('')
const moveSortKey = ref('type')
const lastRespectsBoostCount = ref(0)
const pokePickerOpen = ref(false)
const pokePickerTarget = ref('attacker')

/** 招式專屬的選項（換招時重設） */
function freshMoveOpts() {
  return { hits: null, moveCondition: false, rageFistHits: 0, atkWeight: null, defWeight: null, atkSpeed: null, defSpeed: null }
}
const moveOpts = reactive(freshMoveOpts())

/** 比較用：釘選的招式（最多 4 招） */
const pinnedMoves = ref([])
const shareStatus = ref('')

const baseForms = computed(() =>
  allPokemon.value.filter((p) => !p.mega && !p.isMega).sort(comparePokemonByFormId),
)

const selSlug = computed(() => moveSlug(selectedMove.value))
/** 物理招式，或精神衝擊這類「特殊招式打物防」 */
const selectedMoveUsesDefense = computed(() => {
  const m = selectedMove.value
  if (!m) return null
  return isPhysicalMove(m) || SPECIAL_VS_DEFENSE_MOVES.includes(selSlug.value)
})
/** 目前招式是否為全體技（只在雙打有意義） */
const selectedMoveIsSpread = computed(() => {
  if (!selectedMove.value) return false
  return isSpreadMove(selSlug.value) || (selSlug.value === 'expanding-force' && field.terrain === 'psychic')
})
const spreadApplies = computed(() => isDoubles.value && selectedMoveIsSpread.value && field.spreadHitsMultiple)
/** 硬爪、強行需要招式條件 */
const attackerAbilityCondition = computed(() =>
  attacker.ability === 'tough-claws' ? 'contact' : attacker.ability === 'sheer-force' ? 'secondary' : null,
)
/**
 * 硬爪、強行的套用條件：招式在旗標表內時自動判斷（auto），否則由使用者切換。
 * @returns {null | { auto: boolean, met: boolean }}
 */
const abilityConditionState = computed(() => {
  const cond = attackerAbilityCondition.value
  const m = selectedMove.value
  if (!cond || !m) return null
  const slug = selSlug.value
  if (!hasMoveFlags(slug)) return { auto: false, met: attacker.abilityCondition }
  return { auto: true, met: cond === 'contact' ? isContactMove(slug) : hasSecondaryEffect(slug) }
})

/** 攻擊方用哪一項能力攻擊（扑擊用防禦、欺詐用目標的攻擊） */
const attackerStatKey = computed(() => {
  if (selSlug.value === 'body-press') return 'defense'
  if (!selectedMove.value) return null
  return isPhysicalMove(selectedMove.value) ? 'attack' : 'specialAttack'
})
const activeDefKey = computed(() => {
  if (selectedMoveUsesDefense.value === null) return 'defense'
  return selectedMoveUsesDefense.value ? 'defense' : 'specialDefense'
})
const selectedNeedsSpeed = computed(() => SPEED_MOVES.includes(selSlug.value))
const attackerEvKeys = computed(() => {
  let keys = ['attack', 'specialAttack']
  if (selSlug.value === 'body-press') keys = ['defense']
  else if (selSlug.value === 'foul-play') keys = []
  if (selectedNeedsSpeed.value) keys = [...keys, 'speed']
  return keys
})
const defenderEvKeys = computed(() => {
  const keys = ['hp', activeDefKey.value]
  if (selSlug.value === 'foul-play') keys.push('attack')
  if (selectedNeedsSpeed.value) keys.push('speed')
  return keys
})

const { options: importSourceOptions, current: importSource } = useTeamSources(myTeams, selectedImportSource, 'damageCalc.sourceBuilder')
const selectedImportSourceLabel = computed(
  () => importSource.value?.label || '',
)
const activeImportMembers = computed(() =>
  selectedImportSource.value === BUILDER_SOURCE ? teamMembers : selectedSavedTeamMembers.value,
)
const teamImportSlots = computed(() =>
  Array.from({ length: 6 }, (_, idx) => {
    const member = activeImportMembers.value[idx] || null
    return {
      idx,
      member,
      pokemon: resolvePokemonFromTeamMember(member),
    }
  }),
)
const importedPokemonCount = computed(() => teamImportSlots.value.filter((x) => !!x.pokemon).length)
const explainerSections = computed(() => {
  const rows = tm('damageCalc.explainer.sections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        body: rt(section.body),
      }))
    : []
})

const filteredMoves = computed(() => {
  let list = learnableMoves.value || []
  const q = normalizeSearchKeyword(moveSearch.value)
  if (q) {
    list = list.filter(
      (m) =>
        includesNormalized(m.displayName, q) ||
        includesNormalized(m.chineseName, q) ||
        includesNormalized(m.japaneseName, q) ||
        includesNormalized(m.name, q) ||
        includesNormalized(m.apiName, q),
    )
  }
  list = list.filter((m) => !isStatusLikeMove(m) || moveHitRange(moveSlug(m)) || FIXED_POWERLESS.includes(moveSlug(m)))
  const dir = moveSortKey.value === 'power' ? 'desc' : 'asc'
  return sortMoves(list, moveSortKey.value, dir)
})
/** 分享連結或重新整理時，等可學招式載入後再選招 */
let pendingMove = null
let quickLearnset = null
// Snapshot only the attacker's custom values. Per-target speed and weight belong to each defender.
const advancedSource = computed(() => {
  if (!attacker.pokemon || !selectedMove.value) return null
  const options = { ...moveOpts, defWeight: null, defSpeed: null }
  return {
    pokemon: attacker.pokemon, nature: natureIdOf(attacker), ability: attacker.ability,
    heldItem: attacker.item, statPoints: { ...attacker.statPoints },
    moves: [selectedMove.value],
    custom: {
      box: { ...attacker, statPoints: { ...attacker.statPoints }, natureBoost: { ...attacker.natureBoost } },
      options, move: moveSlug(selectedMove.value), lastRespects: lastRespectsBoostCount.value,
    },
  }
})

// After the first visit, only an explicit edit action replaces the advanced setup.
async function editQuickResult({ attack, target, move, learnset, custom }) {
  const same = attacker.pokemon?.apiName === attack.pokemon.apiName
  const spread = field.spreadHitsMultiple
  pendingMove = null
  autoPickTopMove = false
  if (!same) quickLearnset = learnset
  for (const [side, box, data] of [['attacker', attacker, attack], ['defender', defender, target]]) {
    clearSide(side)
    Object.assign(box, data, { statPoints: { ...data.statPoints }, natureBoost: { ...data.natureBoost } })
    pokemonRosterApi.getPokemonAbilities(data.pokemon.apiName).then(res => {
      if (box.pokemon?.apiName === data.pokemon.apiName && Array.isArray(res.data)) box.abilityOptions = res.data
    }).catch(() => {})
  }
  pinnedMoves.value = []
  moveSearch.value = ''
  learnableMoves.value = learnset
  advancedVisited.value = true
  calcMode.value = 'advanced'
  await nextTick()
  selectedMove.value = move
  await nextTick()
  field.spreadHitsMultiple = spread
  if (custom) {
    Object.assign(moveOpts, custom.options)
    lastRespectsBoostCount.value = custom.lastRespects
    attacker.abilityCondition = custom.box.abilityCondition
  }
  modeBar.value?.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true })
  modeBar.value?.scrollIntoView({ block: 'start' })
}

/** 從隊伍匯入後，等招式載入、推薦算好再自動選第一名（手動選招會取消） */
let autoPickTopMove = false

watch(
  () => attacker.pokemon?.apiName,
  async (apiName) => {
    learnableMoves.value = []
    selectedMove.value = null
    pinnedMoves.value = []
    moveSearch.value = ''
    if (!apiName) return
    if (quickLearnset) {
      learnableMoves.value = quickLearnset
      quickLearnset = null
      return
    }
    try {
      const { data } = await pokemonRosterApi.getPokemonMoves(apiName)
      if (attacker.pokemon?.apiName !== apiName) return
      learnableMoves.value = Array.isArray(data) ? data : []
    } catch {
      if (attacker.pokemon?.apiName !== apiName) return
      learnableMoves.value = []
    }
    if (pendingMove) {
      const m = learnableMoves.value.find((x) => moveSlug(x) === pendingMove.slug)
      if (m) selectedMove.value = m
      else pendingMove = null
    }
  },
  { immediate: true },
)

watch(selectedMove, (move) => {
  if (move) autoPickTopMove = false
  if (moveSlug(move) !== 'last-respects') lastRespectsBoostCount.value = 0
  attacker.abilityCondition = true
  field.spreadHitsMultiple = true
  Object.assign(moveOpts, freshMoveOpts())
  if (pendingMove && moveSlug(move) === pendingMove.slug) {
    Object.assign(moveOpts, pendingMove.opts || {})
    if (pendingMove.lastRespects != null) lastRespectsBoostCount.value = pendingMove.lastRespects
    if (pendingMove.spread != null) field.spreadHitsMultiple = pendingMove.spread
    if (pendingMove.abilityCondition != null) attacker.abilityCondition = pendingMove.abilityCondition
    pendingMove = null
  }
})

/** 依寶可夢載入可用特性，並自動選擇第一個對這一邊有傷害效果的特性 */
async function loadAbilities(side, p) {
  const box = side === 'attacker' ? attacker : defender
  box.abilityOptions = []
  if (!p?.apiName) return
  try {
    const { data } = await pokemonRosterApi.getPokemonAbilities(p.apiName)
    if (box.pokemon?.apiName !== p.apiName) return
    box.abilityOptions = Array.isArray(data) ? data.filter((a) => a?.name) : []
  } catch { box.abilityOptions = [] }
  const own = box.abilityOptions.map((a) => String(a.name).toLowerCase())
  box.ability = own.find((n) => abilityAffects(n, side)) || own[0] || null
}

async function applyPokemon(side, p, { keepAbility = false } = {}) {
  const box = side === 'attacker' ? attacker : defender
  box.pokemon = p
  box.types = normalizeTypesFromPokemon(p)
  if (isMega(p)) box.item = null
  const typesTask = (async () => {
    if (box.types.length || !p?.apiName) return
    try {
      const { data } = await pokemonRosterApi.getPokemonTypes(p.apiName)
      const info = data?.typesInfo || data?.types || (Array.isArray(data) ? data : null)
      if (Array.isArray(info) && info.length)
        box.types = info.map((x) => (typeof x === 'string' ? x : x?.type?.name || x?.name || ''))
          .map((x) => String(x).toLowerCase()).filter(Boolean)
    } catch { /* ignore */ }
  })()
  const prevAbility = box.ability
  await Promise.all([typesTask, loadAbilities(side, p)])
  if (keepAbility) box.ability = prevAbility
  if (side === 'attacker') selectedMove.value = null
}

function openPokePicker(target) {
  pokePickerTarget.value = target
  pokePickerOpen.value = true
}
function closePokePicker() { pokePickerOpen.value = false }

async function pickPokemon(p) {
  closePokePicker()
  await applyPokemon(pokePickerTarget.value, p)
}

function formOptionsFor(side) {
  const box = side === 'attacker' ? attacker : defender
  const p = box.pokemon
  if (!p) return []
  const dex = Number(p.nationalDexNumber)
  return allPokemon.value.filter((x) => Number(x.nationalDexNumber) === dex).sort(comparePokemonByFormId)
}

async function onFormSelect(side, apiName) {
  const p = allPokemon.value.find((x) => x.apiName === apiName)
  if (p) await applyPokemon(side, p)
}

function clearSide(side) {
  const box = side === 'attacker' ? attacker : defender
  const fresh = side === 'attacker'
    ? freshSide({ abilityCondition: true, crit: false, abilityOn: false, alliesFainted: 0, boostCount: 0, metronomeUses: 1 })
    : freshSide({ atkRank: 0 })
  Object.assign(box, fresh)
  if (side === 'attacker') selectedMove.value = null
}

const SWAP_KEYS = ['pokemon', 'types', 'statPoints', 'natureBoost', 'abilityOptions', 'ability', 'item', 'rank', 'status', 'hpPct', 'teamMoves', 'teamMovesFor']
/** 交換攻守：寶可夢連同能力點數、性格、特性、道具、能力等級、狀態、HP 一起交換，
 *  雙方場上的狀態（幫助、壁、友情防守、隱形岩）也跟著交換；天候、場地不動。
 *  招式因可學招式不同而清空。 */
function swapSides() {
  const pick = (box) => Object.fromEntries(SWAP_KEYS.map((k) => {
    const v = box[k]
    return [k, Array.isArray(v) ? [...v] : v && typeof v === 'object' && k !== 'pokemon' ? { ...v } : v]
  }))
  const a = pick(attacker)
  const d = pick(defender)
  Object.assign(attacker, d)
  Object.assign(defender, a)
  const sides = field.sides
  field.sides = { attacker: { ...sides.defender }, defender: { ...sides.attacker } }
  selectedMove.value = null
}

function cycleNatureBoost(side, key) {
  const box = side === 'attacker' ? attacker : defender
  const cur = box.natureBoost[key] || 0
  if (cur === 0) box.natureBoost[key] = 1
  else if (cur === 1) box.natureBoost[key] = -1
  else box.natureBoost[key] = 0
}

/** 性格下拉：依目前的加減推回性格（不成對時顯示「自訂」） */
function natureIdOf(box) {
  const nb = box.natureBoost
  const up = Object.keys(nb).find((k) => nb[k] === 1)
  const down = Object.keys(nb).find((k) => nb[k] === -1)
  if (!up && !down) return 'serious'
  if (!up || !down) return ''
  return NATURE_IDS.find((id) => NATURE_DEFS[id].mult[up] === 1.1 && NATURE_DEFS[id].mult[down] === 0.9) || ''
}
function setNature(side, id) {
  const box = side === 'attacker' ? attacker : defender
  if (!NATURE_DEFS[id]) return
  for (const k of Object.keys(box.natureBoost)) box.natureBoost[k] = natureBoostValue(id, k)
}

function natureMulText(natureVal) {
  const v = natureVal || 0
  if (v === 1) return t('damageCalc.natureMultUp')
  if (v === -1) return t('damageCalc.natureMultDown')
  return t('damageCalc.natureMultNeutral')
}

/** 能力點數一律以全部 6 項計算 66 點上限（含畫面上沒顯示、從隊伍匯入的點數） */
function usedEV(box) {
  return ALL_STAT_KEYS.reduce((s, k) => s + (box.statPoints[k] || 0), 0)
}

/** 畫面上沒顯示、但已分配的點數 */
function hiddenEV(box, visibleKeys) {
  return ALL_STAT_KEYS.filter((k) => !visibleKeys.includes(k))
    .reduce((s, k) => s + (box.statPoints[k] || 0), 0)
}

/** 數字輸入框：即時套用並封頂（單項 32、總計 66），輸入框顯示實際允許的值 */
function onEvInput(box, key, event) {
  const raw = event.target.value
  if (raw === '') return
  const n = Math.trunc(Number(raw))
  if (!Number.isFinite(n)) return
  setEV(box, key, n)
  if (String(box.statPoints[key]) !== raw) event.target.value = box.statPoints[key]
}

function setEV(box, key, val) {
  const others = ALL_STAT_KEYS.filter((k) => k !== key).reduce((s, k) => s + (box.statPoints[k] || 0), 0)
  box.statPoints[key] = Math.max(0, Math.min(val, MAX_PER, TOTAL_EV - others))
}

/** 目前 HP（%）輸入：1～100 */
function onHpInput(box, event) {
  const n = Math.trunc(Number(event.target.value))
  if (!Number.isFinite(n) || event.target.value === '') return
  box.hpPct = Math.max(1, Math.min(100, n))
}

function slugFallbackName(slug) {
  return String(slug).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}
/** 道具選單文字：固定道具用 i18n；半減果、屬性強化道具用道具圖鑑的在地化名稱 */
function itemLabel(item) {
  if (item.label) return t('damageCalc.' + item.label)
  const hit = itemCatalogBySlug.value.get(item.id)
  const name = (hit && localizedName(hit)) || slugFallbackName(item.id)
  if (item.boostType) return t('damageCalc.typeBoostItem', { name, type: t('pokemon.types.' + item.boostType) })
  if (!item.berryType) return name
  const type = t('pokemon.types.' + item.berryType)
  return item.berryType === 'normal'
    ? t('damageCalc.berryResistNormal', { name, type })
    : t('damageCalc.berryResist', { name, type })
}
async function loadCatalogs() {
  const toMap = (list) => new Map(
    (Array.isArray(list) ? list : []).filter((x) => x?.name).map((x) => [String(x.name).toLowerCase(), x]),
  )
  await Promise.all([
    getItemCatalog().then((list) => { itemCatalogBySlug.value = toMap(list) }).catch(() => {}),
    getAbilityCatalog().then((list) => { abilityCatalogBySlug.value = toMap(list) }).catch(() => {}),
  ])
}

/* ── 特性選單 ── */
function abilityData(box, slug) {
  return box.abilityOptions.find((a) => String(a.name).toLowerCase() === slug) || abilityCatalogBySlug.value.get(slug) || null
}
/** 特性名稱：特性圖鑑的在地化名稱；冠軍賽新特性若圖鑑還沒有中文／日文名稱，用 i18n 的備援名稱 */
function abilityLabel(box, slug) {
  const d = abilityData(box, slug)
  const fallbackKey = 'damageCalc.abilityNames.' + slug
  const localMissing = locale.value === 'zh-TW' ? !d?.chineseName : locale.value === 'ja' ? !d?.japaneseName : false
  if ((!d || localMissing) && te(fallbackKey)) return t(fallbackKey)
  return (d && localizedName(d)) || slugFallbackName(slug)
}
/** 這隻寶可夢的特性（含沒有傷害效果的）＋其他有效果的特性（技能交換、隊友） */
function abilityGroups(side) {
  const box = side === 'attacker' ? attacker : defender
  const own = box.abilityOptions.map((a) => String(a.name).toLowerCase())
  const others = Object.keys(DAMAGE_ABILITIES)
    .filter((id) => abilityAffects(id, side) && !own.includes(id))
    .sort((x, y) => abilityLabel(box, x).localeCompare(abilityLabel(box, y)))
  return {
    own: own.map((id) => ({ id, label: abilityLabel(box, id), noEffect: !abilityAffects(id, side) })),
    others: others.map((id) => ({ id, label: abilityLabel(box, id) })),
  }
}
function abilityDescription(side) {
  const box = side === 'attacker' ? attacker : defender
  if (!box.ability) return ''
  return localizedDescription(abilityData(box, box.ability))
}
const attackerAbilityToggle = computed(() => (ABILITY_TOGGLES.includes(attacker.ability) ? attacker.ability : null))
const atkAbilityNoEffect = computed(() => !!attacker.ability && !abilityAffects(attacker.ability, 'attacker'))
const defAbilityNoEffect = computed(() => !!defender.ability && !abilityAffects(defender.ability, 'defender'))

function toggleRadio(obj, key, value) { obj[key] = obj[key] === value ? null : value }

function pokeLabel(p) { return localizedName(p) || p.displayName || p.apiName }
function moveLabel(m) { return localizedName(m) || m.displayName || m.name || m.apiName }
/** 依性格回傳某項能力的加減（1 = 上升、-1 = 下降、0 = 不變） */
function natureBoostValue(natureId, statKey) {
  const m = NATURE_DEFS[natureId]?.mult?.[statKey]
  if (m > 1) return 1
  if (m < 1) return -1
  return 0
}
function cloneStatPoints(points) {
  return Object.fromEntries(ALL_STAT_KEYS.map((k) => [k, Number(points?.[k]) || 0]))
}
function resolvePokemonFromTeamMember(member) {
  const apiName = member?.pokemon?.apiName
  if (!apiName) return null
  return allPokemon.value.find((x) => x.apiName === apiName) || member.pokemon
}
function normalizeImportedTeamMembers(snapshot) {
  const list = Array.isArray(snapshot) ? snapshot : []
  return Array.from({ length: 6 }, (_, idx) => {
    const raw = list[idx]
    if (!raw?.pokemon) return null
    return {
      pokemon: raw.pokemon,
      statPoints: cloneStatPoints(raw.statPoints),
      nature: raw.nature || 'serious',
      ability: raw.ability || null,
      item: raw.item || raw.heldItem || null,
      moves: Array.isArray(raw.moves) ? raw.moves : [],
    }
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
      return
    }
    const { data } = await teamShareApi.getByShareCode(shareCode)
    if (selectedImportSource.value !== shareCode) return
    const members = normalizeImportedTeamMembers(data?.teamSnapshot)
    savedTeamSnapshotCache.set(shareCode, members)
    selectedSavedTeamMembers.value = members
  } catch (e) {
    if (selectedImportSource.value !== shareCode) return
    selectedSavedTeamMembers.value = Array.from({ length: 6 }, () => null)
    selectedSavedTeamError.value = t('damageCalc.loadSavedTeamError')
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
  } catch (e) {
    myTeams.value = []
    myTeamsError.value = t('damageCalc.loadTeamsError')
  } finally {
    myTeamsLoading.value = false
  }
}
/** 隊伍成員的特性、道具可能是字串 slug 或物件 */
function slugOfField(v) {
  if (!v) return null
  const s = typeof v === 'string' ? v : v.name || v.apiName || ''
  return String(s).toLowerCase().trim().replace(/\s+/g, '-') || null
}
async function importFromTeamMember(side, member) {
  const pokemon = resolvePokemonFromTeamMember(member)
  if (!pokemon) return
  await applyPokemon(side, pokemon)

  const box = side === 'attacker' ? attacker : defender
  box.statPoints = cloneStatPoints(member?.statPoints)
  for (const k of Object.keys(box.natureBoost)) box.natureBoost[k] = natureBoostValue(member?.nature, k)
  const ab = slugOfField(member?.ability)
  if (ab) box.ability = ab
  const it = slugOfField(member?.item || member?.heldItem)
  const list = side === 'attacker' ? ATK_ITEMS : DEF_ITEMS
  if (it && !isMega(pokemon)) box.item = list.some((x) => x.id === it) ? it : 'other-item'
  box.teamMoves = (Array.isArray(member?.moves) ? member.moves : []).map(slugOfField).filter(Boolean)
  box.teamMovesFor = box.teamMoves.length ? pokemon.apiName : null
  // 匯入攻擊方：選好推薦的第一招；匯入防禦方：還沒選招時才自動選
  if (side === 'attacker' || !selectedMove.value) autoPickTopMove = true
}

/* ═══ 計算 ═══ */

const atkWeightAuto = computed(() => speciesWeight(attacker.pokemon?.apiName))
const defWeightAuto = computed(() => speciesWeight(defender.pokemon?.apiName))

function buildScenario(m, opts = freshMoveOpts(), extra = {}) {
  return makeDamageScenario(attacker, defender, field, m, opts, extra)
}

const goalScenario = computed(() => buildScenario(selectedMove.value, moveOpts, {
  lastRespects: lastRespectsBoostCount.value,
  abilityCondition: attacker.abilityCondition,
  spreadHitsMultiple: field.spreadHitsMultiple,
}))
const damagePreview = computed(() => {
  const sc = goalScenario.value
  if (!sc) return null
  return withPercent(calcScenario(sc))
})

/* GA4：結果是即時算的，所以「攻擊方＋防禦方＋招式」的組合穩定 1.5 秒才算一次計算；
   同一組合調整努力值、道具等不重複送（docs/analytics-events.md） */
const calcTracker = createSettledTracker(1500)
onUnmounted(() => calcTracker.cancel())
watch(
  () => (damagePreview.value && attacker.pokemon && defender.pokemon
    ? `${attacker.pokemon.apiName}|${defender.pokemon.apiName}|${selSlug.value}`
    : ''),
  (key) => {
    calcTracker.schedule(key, () => trackEvent('damage_calculate', {
      attacker: attacker.pokemon?.apiName,
      defender: defender.pokemon?.apiName,
      move: selSlug.value,
      battle_format: field.format,
      is_immune: Boolean(damagePreview.value?.immune),
      calc_source: route.query.calc ? 'share_link' : (route.query.attacker || route.query.defender ? 'handoff' : 'direct'),
    }))
  },
)

const koTextOf = (result) => describeKo(result, t)
const koText = computed(() => koTextOf(damagePreview.value))

/** 無效的原因：屬性、特性、道具、精神場地、招式失敗 */
const immuneText = computed(() => {
  const r = damagePreview.value
  if (!r?.immune) return ''
  const reason = r.immuneReason
  if (reason === 'type') return t('damageCalc.immuneResult', { type: t('pokemon.types.' + r.moveType) })
  if (reason === 'psychic-terrain') return t('damageCalc.immunePsychicTerrain')
  if (reason === 'fail') return t('damageCalc.immuneFail')
  if (reason === 'air-balloon') return t('damageCalc.immuneByItem', { name: t('damageCalc.itemAirBalloon') })
  return t('damageCalc.immuneByAbility', { name: abilityLabel(defender, reason) })
})

const damageBar = computed(() => {
  const preview = damagePreview.value
  if (!preview || preview.immune) return null
  const hpPct = preview.hp > 0 ? Math.round((preview.curHp / preview.hp) * 1000) / 10 : 100
  const min = Math.max(0, Math.min(preview.pctMin, preview.pctMax))
  const max = Math.max(0, Math.max(preview.pctMin, preview.pctMax))
  const cappedMin = Math.min(hpPct, min)
  const cappedMax = Math.min(hpPct, max)
  return {
    min,
    max,
    remaining: hpPct,
    left: cappedMin,
    width: Math.max(0, cappedMax - cappedMin),
    overflow: Math.max(0, Math.round((max - hpPct) * 10) / 10),
  }
})

/** 結果卡上的生效條件 */
const activeConditions = computed(() => {
  const r = damagePreview.value
  if (!r || r.immune) return []
  const list = []
  const rankText = (n) => (n > 0 ? '+' + n : String(n))
  if (attacker.rank) list.push(t('damageCalc.condAtkRank', { rank: rankText(attacker.rank) }))
  if (defender.rank) list.push(t('damageCalc.condDefRank', { rank: rankText(defender.rank) }))
  if (r.crit) list.push(t('damageCalc.crit'))
  if (field.weather) list.push(t('damageCalc.' + WEATHERS.find((w) => w.id === field.weather).label))
  if (field.terrain) list.push(t('damageCalc.' + TERRAINS.find((x) => x.id === field.terrain).label))
  if (attacker.ability && !atkAbilityNoEffect.value) list.push(abilityLabel(attacker, attacker.ability))
  if (defender.ability && !defAbilityNoEffect.value) {
    list.push(r.defAbilityIgnored
      ? t('damageCalc.condAbilityIgnored', { name: abilityLabel(defender, defender.ability) })
      : abilityLabel(defender, defender.ability))
  }
  if (attacker.status) list.push(t('damageCalc.condAtkStatus', { status: t('damageCalc.' + STATUS_CONDITIONS.find((s) => s.id === attacker.status).label) }))
  if (defender.status) list.push(t('damageCalc.condDefStatus', { status: t('damageCalc.' + STATUS_CONDITIONS.find((s) => s.id === defender.status).label) }))
  if (attacker.hpPct < 100) list.push(t('damageCalc.condAtkHp', { pct: attacker.hpPct }))
  if (defender.hpPct < 100) list.push(t('damageCalc.condDefHp', { pct: defender.hpPct }))
  return list
})

/* ── 比較 ── */
function isPinned(m) {
  return pinnedMoves.value.some((x) => moveSlug(x) === moveSlug(m))
}
function togglePin(m) {
  if (!m) return
  if (isPinned(m)) pinnedMoves.value = pinnedMoves.value.filter((x) => moveSlug(x) !== moveSlug(m))
  else if (pinnedMoves.value.length < MAX_COMPARE) pinnedMoves.value = [...pinnedMoves.value, m]
}
const comparisonRows = computed(() =>
  pinnedMoves.value.map((m) => {
    const isSel = moveSlug(m) === selSlug.value
    let r = damagePreview.value
    if (!isSel) {
      const sc = buildScenario(m)
      r = sc ? withPercent(calcScenario(sc)) : null
    }
    return { move: m, result: r, ko: r && !r.immune ? koTextOf(r) : null, selected: isSel }
  }),
)

/* ── 出招推薦 ── */
const RECOMMEND_COUNT = 4
/** 只推薦隊伍配置裡的招式（有從隊伍匯入招式時才會顯示開關） */
const recommendTeamOnly = ref(true)
const attackerTeamMoves = computed(() =>
  attacker.teamMovesFor && attacker.teamMovesFor === attacker.pokemon?.apiName ? attacker.teamMoves : [],
)
const recommendFromTeam = computed(() => recommendTeamOnly.value && attackerTeamMoves.value.length > 0)
/** 依目前條件計算所有可學招式，取擊倒最快、傷害最高的幾招 */
const recommendations = computed(() => {
  if (!attacker.pokemon || !defender.pokemon) return []
  const teamSet = recommendFromTeam.value ? new Set(attackerTeamMoves.value) : null
  const list = (learnableMoves.value || []).filter(
    (m) => (!teamSet || teamSet.has(moveSlug(m))) &&
      (!isStatusLikeMove(m) || moveHitRange(moveSlug(m)) || FIXED_POWERLESS.includes(moveSlug(m))),
  )
  const seen = new Set()
  const rows = []
  for (const m of list) {
    const slug = moveSlug(m)
    if (seen.has(slug)) continue
    seen.add(slug)
    const sc = buildScenario(m, freshMoveOpts(), {
      abilityCondition: attacker.abilityCondition,
      spreadHitsMultiple: field.spreadHitsMultiple,
    })
    if (!sc) continue
    const r = calcScenario(sc)
    if (!r || r.immune || !(r.max > 0)) continue
    const drawbacks = moveDrawbacks(slug, { weather: field.weather, ability: attacker.ability, item: attacker.item })
    rows.push({
      move: m,
      result: withPercent(r),
      ko: koTextOf(r),
      drawbacks,
      major: drawbacks.some((d) => d.major),
      koHits: r.ko ? r.ko.hits : 99,
      koChance: r.ko && !r.ko.beyond ? r.ko.chance : 0,
      avg: r.rolls.reduce((a, b) => a + b, 0) / r.rolls.length,
    })
  }
  // 有重大代價的招式（倒下、下回合不能動、蓄力、限第一回合）視為多花一回合
  const turns = (r) => r.koHits + (r.major ? 1 : 0)
  rows.sort((a, b) =>
    (turns(a) - turns(b)) || (a.major - b.major) || (b.koChance - a.koChance) || (b.avg - a.avg))
  return rows.slice(0, RECOMMEND_COUNT)
})
watch(recommendations, (recs) => {
  if (!autoPickTopMove || !recs.length) return
  autoPickTopMove = false
  selectedMove.value = recs[0].move
})
function compareRecommended() {
  pinnedMoves.value = recommendations.value.map((r) => r.move).slice(0, MAX_COMPARE)
}

/* ── 分享連結 ── */
const ATK_EXTRA = ['crit', 'abilityOn', 'alliesFainted', 'boostCount', 'metronomeUses']
const DEF_EXTRA = ['atkRank']
function buildShareState() {
  return {
    v: 1,
    a: encodeSide(attacker, ATK_EXTRA),
    d: encodeSide(defender, DEF_EXTRA),
    f: { fm: field.format, w: field.weather, t: field.terrain, s: field.sides },
    m: selectedMove.value ? {
      s: selSlug.value, o: { ...moveOpts }, lr: lastRespectsBoostCount.value,
      sp: field.spreadHitsMultiple, ac: attacker.abilityCondition,
    } : null,
    c: pinnedMoves.value.map(moveSlug),
  }
}
function fromBase64Url(s) {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}
function calcShareUrl() {
  const state = toBase64Url(JSON.stringify(buildShareState()))
  const href = router.resolve({ name: route.name, query: { calc: state } }).href
  return new URL(href, window.location.origin).toString()
}
async function copyShareLink() {
  const ok = await copyText(withShareSource(calcShareUrl(), 'copy_link', 'damage_calc'))
  if (ok) trackEvent('content_share', { content_type: 'damage_calc', method: 'copy_link' })
  shareStatus.value = ok ? t('damageCalc.shareCopied') : t('damageCalc.shareFailed')
  setTimeout(() => { shareStatus.value = '' }, 2500)
}
/** X 投稿的預設文字：「攻擊方の招式 → 防禦方：最小〜最大%（確定數）」；沒有結果時只放頁面名稱 */
function calcShareText() {
  const r = damagePreview.value
  if (!attacker.pokemon || !defender.pokemon || !selectedMove.value || !r) return t('damageCalc.shareTextFallback')
  const names = { attacker: pokeLabel(attacker.pokemon), defender: pokeLabel(defender.pokemon), move: moveLabel(selectedMove.value) }
  if (r.immune) return t('damageCalc.shareTextImmune', names)
  const base = t('damageCalc.shareText', { ...names, min: r.pctMin, max: r.pctMax })
  return koText.value ? `${base}（${koText.value.text}）` : base
}
function shareCalcOnX() {
  const intent = xIntentUrl({
    text: calcShareText(),
    url: withShareSource(calcShareUrl(), 'x', 'damage_calc'),
    hashtags: shareHashtags(locale.value),
  })
  window.open(intent, '_blank', 'noopener,noreferrer')
  trackEvent('content_share', { content_type: 'damage_calc', method: 'x' })
}
function applySpread(box, s) {
  if (Array.isArray(s.sp)) SP_ORDER.forEach((k, i) => { box.statPoints[k] = Math.max(0, Math.min(MAX_PER, Number(s.sp[i]) || 0)) })
  if (Array.isArray(s.n)) NB_ORDER.forEach((k, i) => { box.natureBoost[k] = Math.sign(Number(s.n[i]) || 0) })
}
async function applySide(side, s, extraKeys, current = () => true) {
  if (!s?.p) return
  const p = allPokemon.value.find((x) => x.apiName === s.p)
  if (!p) return
  await applyPokemon(side, p)
  if (!current()) return
  const box = side === 'attacker' ? attacker : defender
  applySpread(box, s)
  if ('ab' in s) box.ability = s.ab || null
  if ('it' in s) box.item = s.it || null
  box.rank = Math.max(-6, Math.min(6, Number(s.r) || 0))
  box.status = STATUS_CONDITIONS.some((x) => x.id === s.st) ? s.st : null
  box.hpPct = Math.max(1, Math.min(100, Number(s.hp) || 100))
  for (const k of extraKeys) if (k in s) box[k] = s[k]
}
async function applyShareState(encoded, current = () => true) {
  let st
  try { st = JSON.parse(fromBase64Url(encoded)) } catch { return false }
  if (!st || st.v !== 1) return false
  if (st.f) {
    field.format = st.f.fm === 'singles' ? 'singles' : 'doubles'
    field.weather = WEATHERS.some((w) => w.id === st.f.w) ? st.f.w : null
    field.terrain = TERRAINS.some((x) => x.id === st.f.t) ? st.f.t : null
    if (st.f.s?.attacker && st.f.s?.defender) {
      field.sides = { attacker: { ...freshSideField(), ...st.f.s.attacker }, defender: { ...freshSideField(), ...st.f.s.defender } }
    }
  }
  if (st.m?.s) {
    pendingMove = { slug: st.m.s, opts: st.m.o, lastRespects: st.m.lr, spread: st.m.sp, abilityCondition: st.m.ac }
  }
  await applySide('defender', st.d, DEF_EXTRA, current)
  if (!current()) return false
  await applySide('attacker', st.a, ATK_EXTRA, current)
  if (!current()) return false
  if (Array.isArray(st.c) && st.c.length) {
    const stop = watch(learnableMoves, (list) => {
      if (!list.length) return
      pinnedMoves.value = st.c.map((slug) => list.find((x) => moveSlug(x) === slug)).filter(Boolean).slice(0, MAX_COMPARE)
      stop()
    })
  }
  return true
}

watch(
  selectedImportSource,
  async (source) => {
    selectedSavedTeamError.value = ''
    if (source === BUILDER_SOURCE) {
      field.format = teamFormat.value
      return
    }
    const option = importSource.value
    if (!option) return
    const saved = option.local || option.account
    if (saved?.battleFormat === 'singles' || saved?.battleFormat === 'doubles') {
      field.format = saved.battleFormat
    }
    if (option.local) {
      selectedSavedTeamMembers.value = normalizeImportedTeamMembers(option.local.members)
      return
    }
    await loadSavedTeamSnapshot(source)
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
  }
})

const { book, save, locked: plannerLocked, uid: plannerUid, whenReady } = useBuildGoals()
const { localePath } = useLocalePath()
const goalId = queryString(route.query.goal)
const goalKind = ref(route.query.kind === 'survive' ? 'survive' : 'ko')
const rivalId = ref(queryString(route.query.rival))
const goalMessage = ref('')
const goalBox = computed(() => goalKind.value === 'ko' ? attacker : defender)
const rivalBox = computed(() => goalKind.value === 'ko' ? defender : attacker)
const rivalSide = computed(() => goalKind.value === 'ko' ? 'defender' : 'attacker')
const megaForms = computed(() => buildMegaCandidatesByDex(allPokemon.value))
const teamMatch = api => teamMembers.find(m => api && resolveEffectivePokemon(m, megaForms.value)?.apiName === api)
const builderLink = computed(() => {
  const api = goalBox.value.pokemon?.apiName
  const existing = teamMatch(api)
  return { path: localePath('/team-builder'), query: {
    plan: 1, rival: rivalId.value, member: existing?.pokemon.apiName, add: existing ? undefined : api,
  } }
})
watch([goalKind, goalScenario, rivalId], () => { goalMessage.value = '' }, { flush: 'sync' })
function rivalLabel(r) {
  const p = findPokemonByApiName(allPokemon.value, r.build.p)
  return p ? (r.name || localizedName(p)) + ' · ' + rivalSpeed(p, r.build) : r.build.p
}
// A speed preset omits the calculator's default ability and incidental battle fields.
// Reuse its identity while the loaded side is unchanged. Edits produce a separate variant.
let loadedRival
let libraryGeneration = 0
let loadingLibrary = false
watch(plannerUid, (_, previous) => {
  libraryGeneration++
  if (loadedRival || loadingLibrary) {
    clearSide('attacker')
    clearSide('defender')
    resetField()
    pendingMove = null
  }
  loadedRival = null
  loadingLibrary = false
  if (previous || !loading.value) rivalId.value = ''
  goalMessage.value = ''
}, { flush: 'sync' })
watch(book, (current, before) => {
  if (before.rivals.some(r => r.id === rivalId.value) && !current.rivals.some(r => r.id === rivalId.value)) rivalId.value = ''
})
function rivalSnapshot() {
  return encodeSide(rivalBox.value, rivalSide.value === 'attacker' ? ATK_EXTRA : DEF_EXTRA)
}
function rememberRival(id) {
  loadedRival = { id, side: rivalSide.value, snapshot: JSON.stringify(rivalSnapshot()) }
}
async function recordGoal(withGoal) {
  const m = selectedMove.value
  const goal = withGoal ? {
    kind: goalKind.value, actor: goalBox.value.pokemon.apiName, state: buildShareState(),
    scenario: goalScenario.value,
    move: { displayName: m.displayName, chineseName: m.chineseName, japaneseName: m.japaneseName },
  } : null
  const build = rivalSnapshot()
  const original = loadedRival?.side === rivalSide.value && loadedRival.snapshot === JSON.stringify(build)
    ? book.value.rivals.find(r => r.id === loadedRival.id) : null
  const generation = libraryGeneration
  const side = rivalSide.value
  const id = await save(original?.build || build, '', goal)
  if (id && generation === libraryGeneration && side === rivalSide.value && JSON.stringify(build) === JSON.stringify(rivalSnapshot())) {
    rivalId.value = id
    rememberRival(id)
    goalMessage.value = withGoal ? 'savedGoal' : 'savedRival'
  }
}
async function useCommonRival(pokemon, profile) {
  const side = rivalSide.value
  libraryGeneration++
  loadedRival = null
  loadingLibrary = false
  rivalId.value = ''
  goalMessage.value = ''
  clearSide(side)
  applySpread(rivalBox.value, profile.build)
  await applyPokemon(side, pokemon)
}
async function loadRival() {
  const r = book.value.rivals.find(r => r.id === rivalId.value)
  if (!r) return
  const generation = libraryGeneration
  const current = () => generation === libraryGeneration
  const side = rivalSide.value
  loadingLibrary = true
  clearSide(side)
  await nextTick()
  if (!current()) return
  await applySide(side, r.build, side === 'attacker' ? ATK_EXTRA : DEF_EXTRA, current)
  if (!current()) return
  loadingLibrary = false
  if (side === rivalSide.value && rivalBox.value.pokemon?.apiName === r.build.p) rememberRival(r.id)
}
async function openPlan() {
  if (!goalId && !route.query.actor) return false
  await waitForInit()
  const generation = libraryGeneration
  const current = () => generation === libraryGeneration
  if (!await whenReady() || !current()) return false
  const savedGoal = book.value.goals.find(g => g.id === goalId && g.state)
  if (savedGoal) {
    rivalId.value = savedGoal.rival
    goalKind.value = savedGoal.kind
  }
  const attack = goalKind.value === 'ko'
  const side = attack ? 'attacker' : 'defender'
  const api = savedGoal?.actor || queryString(route.query.actor)
  const member = teamMatch(api)
  const pokemon = findPokemonByApiName(allPokemon.value, api)
  const box = member && pokemon && liveProfile(member, pokemon, side)
  if (savedGoal?.state) {
    const state = JSON.parse(JSON.stringify(savedGoal.state))
    if (box) {
      const own = attack ? state.a : state.d
      const { sp, n, ab, it } = encodeSide(box, [])
      Object.assign(own, { sp, n, ab, it })
      delete state.m.o[attack ? 'atkSpeed' : 'defSpeed']
    }
    loadingLibrary = true
    const restored = await applyShareState(toBase64Url(JSON.stringify(state)), current)
    if (!current()) return false
    loadingLibrary = false
    if (restored) rememberRival(savedGoal.rival)
    return restored
  }
  if (!api || !pokemon) return false
  await loadRival()
  if (!current()) return false
  if (box) {
    await applySide(side, encodeSide(box, []), [], current)
    if (!current()) return false
    goalBox.value.teamMoves = box.teamMoves
    goalBox.value.teamMovesFor = box.teamMovesFor
  } else await applyPokemon(side, pokemon)
  autoPickTopMove = true
  if (recommendations.value.length) selectedMove.value = recommendations.value[0].move
  return true
}

/** 工具互通：從圖鑑、環境統計或全站搜尋帶入攻擊方／防禦方（?attacker=、?defender=） */
async function applyHandoffFromQuery() {
  for (const side of ['attacker', 'defender']) {
    const p = findPokemonByApiName(allPokemon.value, queryString(route.query[side]))
    const box = side === 'attacker' ? attacker : defender
    if (p && box.pokemon?.apiName !== p.apiName) await applyPokemon(side, p)
  }
}

watch(
  () => [route.query.attacker, route.query.defender, route.query.format],
  async () => {
    if (!allPokemon.value.length || route.query.calc) return
    if (['singles', 'doubles'].includes(route.query.format)) field.format = route.query.format
    await applyHandoffFromQuery()
    handoff.value++
  },
)

onMounted(async () => {
  loading.value = true
  try {
    loadCatalogs()
    const pokRes = await pokemonRosterApi.getPokemonList()
    allPokemon.value = Array.isArray(pokRes.data) ? pokRes.data : []
    const shared = queryString(route.query.calc)
    if (!(shared && await applyShareState(shared)) && !(advanced.value && await openPlan())) await applyHandoffFromQuery()
    await waitForInit()
    if (isLoggedIn.value) await fetchMyTeamsForImport()
  } catch (e) { console.error(e) }
  finally { loading.value = false }
})

/* ── 範本用的小工具 ── */
function statKeyLabel(key) {
  return t('pokemon.stats.' + key)
}
const moveCondKey = computed(() => MOVE_CONDITIONS[selSlug.value] || null)
const selHitRange = computed(() => {
  const r = moveHitRange(selSlug.value)
  if (!r) return null
  if (selSlug.value === 'population-bomb') return { min: 1, max: 10 }
  if (r.fixed && selSlug.value !== 'triple-axel') return null
  return r.fixed ? { min: 1, max: r.max } : r
})
const selHits = computed(() => moveOpts.hits ?? defaultHits(selSlug.value, attacker.ability))
const showMoveOptions = computed(() => {
  const s = selSlug.value
  if (!s) return false
  return !!(moveCondKey.value || selHitRange.value || isWeightMove(s) || SPEED_MOVES.includes(s) ||
    ['stored-power', 'power-trip', 'rage-fist', 'last-respects', 'foul-play', 'knock-off', 'poltergeist', 'acrobatics'].includes(s) ||
    ATTACKER_HP_MOVES.includes(s) || DEFENDER_HP_MOVES.includes(s))
})
const selNeedsAtkHp = computed(() => ATTACKER_HP_MOVES.includes(selSlug.value))
const selNeedsDefHp = computed(() => DEFENDER_HP_MOVES.includes(selSlug.value))
const atkAdvancedOpen = computed(() => attacker.hpPct < 100 || !!attacker.status || selNeedsAtkHp.value)
const defAdvancedOpen = computed(() => defender.hpPct < 100 || !!defender.status || selNeedsDefHp.value)
</script>

<template>
  <div class="container arena-page damage-calc-page" :class="{ compact: !advanced }">
    <PageHeader icon="calculate" :title="t('damageCalc.title')" />

    <AsyncState v-if="loading" />

    <template v-else>
      <div ref="modeBar" class="calc-modes" role="group" :aria-label="t('quickCalc.mode')">
        <button v-for="mode in modes" :key="mode" type="button" :aria-pressed="calcMode === mode" @click="switchMode(mode)">
          <span class="material-symbols-rounded" aria-hidden="true" translate="no">{{ modeIcons[mode] }}</span>
          {{ t('quickCalc.' + mode) }}
        </button>
      </div>
      <SectionJumps v-if="advanced" class="calc-jumps" :items="[
        { id: 'calc-goals', label: t('planner.goals'), icon: 'flag' },
        { id: 'calc-field', label: t('damageCalc.fieldTitle'), icon: 'stadium' },
        { id: 'calc-atk', label: t('damageCalc.attacker'), icon: 'swords' },
        { id: 'calc-def', label: t('damageCalc.defender'), icon: 'shield' },
      ]" />
      <section v-if="advanced" class="capture arena-strip" id="calc-goals" tabindex="-1">
        <PlannerSync />
        <div class="capture-row">
          <strong>{{ t('planner.goals') }}</strong>
          <button v-for="k in ['ko','survive']" :key="k" :aria-pressed="goalKind === k" @click="goalKind = k">{{ t('planner.'+k) }}</button>
        </div>
        <div class="capture-row">
          <select v-if="book.rivals.length" v-model="rivalId" :aria-label="t('planner.rivals')">
            <option value="">{{ t('planner.rivals') }}</option>
            <option v-for="r in book.rivals" :key="r.id" :value="r.id">{{ rivalLabel(r) }}</option>
          </select>
          <button v-if="book.rivals.length" :disabled="!rivalId" class="load-rival" @click="loadRival">{{ t('planner.load') }} · {{ t('damageCalc.'+rivalSide) }}</button>
          <CommonRivalPicker :roster="allPokemon" :format="field.format" @select="useCommonRival" />
        </div>
        <p v-if="rivalBox.pokemon" class="rival-speed" role="status">
          {{ localizedName(rivalBox.pokemon) }} · {{ t('planner.points') }} {{ rivalBox.statPoints.speed }}
          · {{ t('pokemon.stats.speed') }} <b>{{ computeStat(rivalBox, 'speed') }}</b>
        </p>
        <p>{{ t('planner.' + (goalKind === 'ko' ? 'koHint' : 'surviveHint')) }}</p>
        <div class="capture-row">
          <button :disabled="plannerLocked || !rivalBox.pokemon" @click="recordGoal(false)">{{ t('planner.keep') }} · {{ localizedName(rivalBox.pokemon) || '—' }}</button>
          <button class="record-goal" :disabled="plannerLocked || !damagePreview" @click="recordGoal(true)">{{ t('planner.record') }} · {{ localizedName(goalBox.pokemon) || '—' }}</button>
          <RouterLink v-if="goalMessage === 'savedGoal'" :to="builderLink">{{ t('planner.team') }} ↗</RouterLink>
        </div>
        <p v-if="goalMessage" role="status">{{ t('planner.' + goalMessage) }}</p>
      </section>
      <section v-if="advanced" class="team-import-card arena-strip" :class="{ collapsed: teamImportCollapsed }">
        <div class="team-import-head">
          <h2 class="team-import-title">{{ t('damageCalc.importTeamTitle') }}</h2>
          <div class="team-import-tools">
            <div class="team-import-source">
              <label for="calc-import" class="field-label">{{ t('damageCalc.importSourceLabel') }}</label>
              <div class="team-import-source-row">
                <select id="calc-import" v-model="selectedImportSource" class="field-select team-source-select">
                  <option v-for="opt in importSourceOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <button
                  type="button"
                  class="team-collapse-btn"
                  :class="{ active: teamImportCollapsed }"
                  @click="teamImportCollapsed = !teamImportCollapsed"
                >
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ teamImportCollapsed ? 'expand_more' : 'expand_less' }}</span>
                  {{ teamImportCollapsed ? t('damageCalc.expandTeamRow') : t('damageCalc.collapseTeamRow') }}
                </button>
              </div>
            </div>
          </div>
        </div>
        <p v-if="!isLoggedIn" class="team-import-hint">{{ t('damageCalc.loginForSavedTeams') }}</p>
        <p v-else-if="myTeamsLoading" class="team-import-hint">{{ t('damageCalc.loadingTeams') }}</p>
        <p v-else-if="myTeamsError" class="team-import-hint error">{{ myTeamsError }}</p>
        <p v-else-if="myTeams.length === 0" class="team-import-hint">{{ t('damageCalc.noSavedTeams') }}</p>
        <p v-if="selectedImportSource !== BUILDER_SOURCE && selectedSavedTeamLoading" class="team-import-hint">
          {{ t('common.loading') }}
        </p>
        <p v-if="selectedImportSource !== BUILDER_SOURCE && selectedSavedTeamError" class="team-import-hint error">
          {{ selectedSavedTeamError }}
        </p>
        <div v-if="teamImportCollapsed" class="team-collapsed-summary">
          <span class="team-summary-chip">{{ t('damageCalc.importSourceLabel') }}: {{ selectedImportSourceLabel }}</span>
          <span class="team-summary-chip">{{ t('damageCalc.importReadyCount', { filled: importedPokemonCount }) }}</span>
        </div>
        <div v-show="!teamImportCollapsed" class="team-import-grid">
          <article v-for="slot in teamImportSlots" :key="slot.idx" class="team-slot-card" :class="{ empty: !slot.pokemon }">
            <div class="team-slot-top">
              <span class="team-slot-index">{{ t('damageCalc.teamSlot', { idx: slot.idx + 1 }) }}</span>
            </div>
            <template v-if="slot.pokemon">
              <img :src="getPokemonImageUrl(slot.pokemon)" class="team-slot-sprite" alt="" />
              <div class="team-slot-name">{{ pokeLabel(slot.pokemon) }}</div>
              <div class="team-slot-actions">
                <button type="button" class="team-slot-btn atk" @click="importFromTeamMember('attacker', slot.member)">
                  {{ t('damageCalc.importAttacker') }}
                </button>
                <button type="button" class="team-slot-btn def" @click="importFromTeamMember('defender', slot.member)">
                  {{ t('damageCalc.importDefender') }}
                </button>
              </div>
            </template>
            <template v-else>
              <div class="team-slot-empty">{{ t('damageCalc.emptyTeamSlot') }}</div>
            </template>
          </article>
        </div>
      </section>

      <!-- ═══════════ 場地 ═══════════ -->
      <section id="calc-field" tabindex="-1" class="side-card field-card" :aria-label="t('damageCalc.fieldTitle')">
        <div class="field-card-head">
          <h2 v-if="advanced" class="side-title field">{{ t('damageCalc.fieldTitle') }}</h2>
          <button v-else type="button" class="field-toggle" :aria-expanded="fieldOpen" aria-controls="field-controls" @click="fieldOpen = !fieldOpen">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">stadium</span>
            {{ t('damageCalc.fieldTitle') }}<b v-if="activeField">{{ activeField }}</b>
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ fieldOpen ? 'expand_less' : 'expand_more' }}</span>
          </button>
          <BattleModeSwitch v-model="field.format" team-format class="format-switch" :aria-label="t('damageCalc.formatTitle')" />
          <button v-if="advanced || fieldOpen" type="button" class="linkish" @click="resetField">{{ t('damageCalc.resetField') }}</button>
        </div>
        <div v-show="advanced || fieldOpen" id="field-controls" class="field-grid">
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.weatherTitle') }}</label>
            <div class="toggle-chips">
              <button v-for="w in WEATHERS" :key="w.id" type="button" class="toggle-chip" :class="{ active: field.weather === w.id }" :aria-pressed="field.weather === w.id" @click="toggleRadio(field, 'weather', w.id)">{{ t('damageCalc.' + w.label) }}</button>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.terrainTitle') }}</label>
            <div class="toggle-chips">
              <button v-for="tr in TERRAINS" :key="tr.id" type="button" class="toggle-chip" :class="{ active: field.terrain === tr.id }" :aria-pressed="field.terrain === tr.id" @click="toggleRadio(field, 'terrain', tr.id)">{{ t('damageCalc.' + tr.label) }}</button>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.attackerSideTitle') }}</label>
            <div class="toggle-chips">
              <button v-if="isDoubles" type="button" class="toggle-chip" :class="{ active: atkField.helpingHand }" :aria-pressed="atkField.helpingHand" @click="atkField.helpingHand = !atkField.helpingHand">{{ t('damageCalc.helpingHand') }}</button>
              <button
                v-if="isDoubles && (!advanced || selectedMoveIsSpread)"
                type="button"
                class="toggle-chip"
                :class="{ active: field.spreadHitsMultiple }"
                :aria-pressed="field.spreadHitsMultiple"
                :title="t('damageCalc.spreadHint')"
                @click="field.spreadHitsMultiple = !field.spreadHitsMultiple"
              >{{ t('damageCalc.spread') }}</button>
              <span v-if="!isDoubles" class="hint-muted small">{{ t('damageCalc.singlesNoAllyHint') }}</span>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.defenderSideTitle') }}</label>
            <div class="toggle-chips">
              <button v-for="sc in SCREENS" :key="sc.id" type="button" class="toggle-chip" :class="{ active: defField.screen === sc.id }" :aria-pressed="defField.screen === sc.id" @click="toggleRadio(defField, 'screen', sc.id)">{{ t('damageCalc.' + sc.label) }}</button>
              <button v-if="isDoubles" type="button" class="toggle-chip" :class="{ active: defField.friendGuard }" :aria-pressed="defField.friendGuard" @click="defField.friendGuard = !defField.friendGuard">{{ t('damageCalc.friendGuard') }}</button>
              <button type="button" class="toggle-chip" :class="{ active: defField.stealthRock }" :aria-pressed="defField.stealthRock" @click="defField.stealthRock = !defField.stealthRock">{{ t('damageCalc.stealthRock') }}</button>
            </div>
            <p v-if="defField.screen" class="hint-muted small">{{ t(isDoubles ? 'damageCalc.screenDoublesHint' : 'damageCalc.screenSinglesHint') }}</p>
          </div>
        </div>
      </section>

      <KeepAlive :max="1">
        <QuickDamagePanel
          v-if="!advanced" ref="quickPanel" :key="handoff" :batch="calcMode === 'batch'" :roster="allPokemon" :field="field"
          :members="teamMembers" :advanced-source="advancedSource" :initial-attack="attacker.pokemon" :initial-target="defender.pokemon"
          @edit="editQuickResult"
        />
      </KeepAlive>
      <div v-if="advanced" class="calc-grid">
        <!-- ═══════════ 攻擊方 ═══════════ -->
        <section id="calc-atk" tabindex="-1" class="side-card">
          <h2 class="side-title atk">{{ t('damageCalc.attacker') }}</h2>

          <!-- 寶可夢 -->
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.selectPokemon') }}</label>
            <button v-if="!attacker.pokemon" type="button" class="btn-pick full" @click="openPokePicker('attacker')">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">add_circle</span>
              {{ t('damageCalc.selectPokemon') }}
            </button>
            <div v-else class="poke-row">
              <img :src="getPokemonImageUrl(attacker.pokemon)" class="poke-sprite" alt="" />
              <div class="poke-info">
                <div class="poke-name">{{ pokeLabel(attacker.pokemon) }}</div>
                <button type="button" class="linkish" @click="openPokePicker('attacker')">{{ t('common.change') }}</button>
                <button type="button" class="linkish danger" @click="clearSide('attacker')">{{ t('common.clear') }}</button>
              </div>
            </div>
          </div>

          <template v-if="attacker.pokemon">
            <!-- Mega -->
            <div v-if="formOptionsFor('attacker').length > 1" class="field-block">
              <label class="field-label">{{ t('damageCalc.megaForm') }}</label>
              <select class="field-select" :value="attacker.pokemon.apiName" @change="onFormSelect('attacker', $event.target.value)">
                <option v-for="opt in formOptionsFor('attacker')" :key="opt.apiName" :value="opt.apiName">
                  {{ pokeLabel(opt) }}{{ isMega(opt) ? t('damageCalc.megaSuffix') : '' }}
                </option>
              </select>
            </div>

            <!-- 特性 -->
            <div class="field-block">
              <label class="field-label" for="atk-ability">{{ t('damageCalc.atkAbilityTitle') }}</label>
              <select id="atk-ability" class="field-select" v-model="attacker.ability">
                <option :value="null">--</option>
                <optgroup v-if="abilityGroups('attacker').own.length" :label="t('damageCalc.abilityOwnGroup')">
                  <option v-for="a in abilityGroups('attacker').own" :key="a.id" :value="a.id">{{ a.label }}{{ a.noEffect ? t('damageCalc.abilityNoEffectSuffix') : '' }}</option>
                </optgroup>
                <optgroup :label="t('damageCalc.abilityOtherGroup')">
                  <option v-for="a in abilityGroups('attacker').others" :key="a.id" :value="a.id">{{ a.label }}</option>
                </optgroup>
              </select>
              <p v-if="abilityDescription('attacker')" class="hint-muted small ability-desc">{{ abilityDescription('attacker') }}</p>
              <p v-if="atkAbilityNoEffect" class="hint-muted small">{{ t('damageCalc.abilityNoEffectHint') }}</p>
              <p
                v-if="abilityConditionState?.auto"
                class="hint-muted small ability-cond-auto"
                :class="{ met: abilityConditionState.met }"
              >
                {{ t('damageCalc.abilityCondAuto.' + attackerAbilityCondition + (abilityConditionState.met ? 'Yes' : 'No'), { move: moveLabel(selectedMove) }) }}
              </p>
              <template v-else-if="abilityConditionState">
                <div class="toggle-chips sub">
                  <button
                    type="button"
                    class="toggle-chip small"
                    :class="{ active: attacker.abilityCondition }"
                    :aria-pressed="attacker.abilityCondition"
                    @click="attacker.abilityCondition = !attacker.abilityCondition"
                  >
                    {{ t(attackerAbilityCondition === 'contact' ? 'damageCalc.abilityCondContact' : 'damageCalc.abilityCondSecondary') }}
                  </button>
                </div>
                <p class="hint-muted small">{{ t('damageCalc.abilityCondHint') }}</p>
              </template>
              <div v-if="attackerAbilityToggle" class="toggle-chips sub">
                <button
                  type="button"
                  class="toggle-chip small"
                  :class="{ active: attacker.abilityOn }"
                  :aria-pressed="attacker.abilityOn"
                  @click="attacker.abilityOn = !attacker.abilityOn"
                >{{ t('damageCalc.abilityToggle.' + attackerAbilityToggle) }}</button>
              </div>
              <div v-if="attacker.ability === 'supreme-overlord'" class="sub-row">
                <span class="hint-muted small">{{ t('damageCalc.alliesFainted') }}</span>
                <div class="toggle-chips">
                  <button v-for="n in faintedOptions" :key="n" type="button" class="toggle-chip small" :class="{ active: attacker.alliesFainted === n }" :aria-pressed="attacker.alliesFainted === n" @click="attacker.alliesFainted = n">{{ n }}</button>
                </div>
              </div>
            </div>

            <!-- 道具 -->
            <div class="field-block">
              <label class="field-label" for="atk-item">{{ t('damageCalc.itemTitle') }}</label>
              <p v-if="isMega(attacker.pokemon)" class="hint-muted small">{{ t('damageCalc.megaStoneLocked') }}</p>
              <div v-else class="item-select-row">
                <ItemIcon v-if="attacker.item && attacker.item !== 'other-item'" :slug="getDamageCalcItemSpriteSlug(attacker.item)" :size="24" />
                <select id="atk-item" class="field-select" v-model="attacker.item">
                  <option :value="null">{{ t('damageCalc.itemNone') }}</option>
                  <option v-for="i in ATK_ITEMS" :key="i.id" :value="i.id">{{ itemLabel(i) }}</option>
                </select>
              </div>
              <div v-if="attacker.item === 'metronome' && !isMega(attacker.pokemon)" class="sub-row">
                <span class="hint-muted small">{{ t('damageCalc.metronomeUses') }}</span>
                <div class="toggle-chips">
                  <button v-for="n in METRONOME_OPTIONS" :key="n" type="button" class="toggle-chip small" :class="{ active: attacker.metronomeUses === n }" :aria-pressed="attacker.metronomeUses === n" @click="attacker.metronomeUses = n">{{ t('damageCalc.metronomeUseN', { n: n + 1 }) }}</button>
                </div>
              </div>
            </div>

            <!-- 能力點數與性格 -->
            <div class="field-block">
              <div class="ev-head">
                <label class="field-label">{{ t('damageCalc.evPoints', { used: usedEV(attacker), total: TOTAL_EV }) }}</label>
                <select class="nature-select" :value="natureIdOf(attacker)" :aria-label="t('damageCalc.natureSelectAria')" @change="setNature('attacker', $event.target.value)">
                  <option value="" disabled>{{ t('damageCalc.natureCustom') }}</option>
                  <option v-for="id in NATURE_IDS" :key="id" :value="id">{{ t('pokemon.natures.' + id) }}</option>
                </select>
              </div>
              <p v-if="hiddenEV(attacker, attackerEvKeys) > 0" class="hint-muted small">{{ t('damageCalc.hiddenEvNote', { n: hiddenEV(attacker, attackerEvKeys) }) }}</p>
              <p v-if="selSlug === 'foul-play'" class="hint-muted small">{{ t('damageCalc.foulPlayHint') }}</p>
              <p v-if="selSlug === 'body-press'" class="hint-muted small">{{ t('damageCalc.bodyPressHint') }}</p>
              <div class="stat-rows">
                <div v-for="key in attackerEvKeys" :key="'a-' + key" class="stat-row">
                  <span class="stat-label">{{ statKeyLabel(key) }}</span>
                  <button
                    type="button"
                    class="nature-arrow"
                    :class="{ up: attacker.natureBoost[key] === 1, down: attacker.natureBoost[key] === -1 }"
                    :title="t('damageCalc.natureBoostTitle')"
                    :aria-label="t('damageCalc.natureBoostAria', { stat: statKeyLabel(key) })"
                    @click="cycleNatureBoost('attacker', key)"
                  >
                    <span class="nature-chip">{{ t('damageCalc.natureShort') }}</span>
                    <span class="nature-ctrl-mul">{{ natureMulText(attacker.natureBoost[key]) }}</span>
                    <span v-if="attacker.natureBoost[key] === 1" translate="no" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_up</span>
                    <span v-else-if="attacker.natureBoost[key] === -1" translate="no" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_down</span>
                    <span v-else class="nature-ctrl-ico nature-ctrl-ico--neutral" aria-hidden="true">—</span>
                  </button>
                  <div class="ev-controls">
                    <div class="ev-presets">
                      <button v-for="ev in EV_PRESETS" :key="ev" type="button" class="ev-btn" :class="{ active: attacker.statPoints[key] === ev }" :aria-pressed="attacker.statPoints[key] === ev" @click="setEV(attacker, key, ev)">{{ ev }}</button>
                    </div>
                    <input
                      type="number"
                      class="ev-input"
                      inputmode="numeric"
                      min="0"
                      :max="MAX_PER"
                      step="1"
                      :value="attacker.statPoints[key]"
                      :aria-label="t('damageCalc.evInputAria', { stat: statKeyLabel(key) })"
                      @input="onEvInput(attacker, key, $event)"
                      @blur="$event.target.value = attacker.statPoints[key]"
                    />
                  </div>
                  <span class="stat-val">{{ computeStat(attacker, key) }}</span>
                </div>
              </div>
            </div>

            <!-- Rank -->
            <div v-if="selSlug !== 'foul-play'" class="field-block">
              <label class="field-label">{{ attackerStatKey ? t('damageCalc.rankFor', { stat: statKeyLabel(attackerStatKey) }) : t('damageCalc.rank') }}</label>
              <div class="rank-row">
                <span class="rank-edge">-6</span>
                <div class="rank-chips">
                  <button v-for="r in RANK_OPTIONS" :key="r" type="button" class="rank-chip" :class="{ active: attacker.rank === r, negative: r < 0, positive: r > 0 }" :aria-pressed="attacker.rank === r" @click="attacker.rank = attacker.rank === r ? 0 : r">{{ r > 0 ? '+' + r : r }}</button>
                </div>
                <span class="rank-edge">+6</span>
              </div>
            </div>

            <!-- 招式 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.selectMove') }}</label>
              <p v-if="!learnableMoves.length" class="hint-muted small">{{ t('damageCalc.noLearnableMoves') }}</p>
              <template v-else>
                <div v-if="recommendations.length || recommendFromTeam" class="recommend-box">
                  <div class="recommend-head">
                    <span class="recommend-title"><span translate="no" class="material-symbols-rounded" aria-hidden="true">recommend</span>{{ t('damageCalc.recommendTitle') }}</span>
                    <button v-if="recommendations.length" type="button" class="linkish small" @click="compareRecommended">{{ t('damageCalc.recommendCompare') }}</button>
                  </div>
                  <p class="hint-muted small recommend-hint">{{ t('damageCalc.recommendHint') }}</p>
                  <label v-if="attackerTeamMoves.length" class="recommend-team-toggle">
                    <input v-model="recommendTeamOnly" type="checkbox" />
                    <span>{{ t('damageCalc.recommendTeamOnly', { n: attackerTeamMoves.length }) }}</span>
                  </label>
                  <p v-if="recommendFromTeam && !recommendations.length" class="hint-muted small">{{ t('damageCalc.recommendTeamEmpty') }}</p>
                  <ol class="recommend-list">
                    <li v-for="(rec, i) in recommendations" :key="rec.move.name">
                      <button
                        type="button"
                        class="recommend-item"
                        :class="['type-' + moveTypeName(rec.move), { active: selectedMove?.name === rec.move.name }]"
                        :aria-pressed="selectedMove?.name === rec.move.name"
                        @click="selectedMove = rec.move"
                      >
                        <span class="recommend-rank">{{ i + 1 }}</span>
                        <span class="recommend-name">
                          <span class="move-type-dot" aria-hidden="true" />{{ moveLabel(rec.move) }}
                        </span>
                        <span class="recommend-pct">{{ rec.result.pctMin }}–{{ rec.result.pctMax }}%</span>
                        <span v-if="rec.ko" class="recommend-ko" :class="'ko-' + rec.ko.level">{{ rec.ko.text }}</span>
                        <span v-if="rec.drawbacks.length" class="recommend-tags">
                          <span v-for="d in rec.drawbacks" :key="d.key" class="recommend-tag" :class="{ major: d.major }">{{ t('damageCalc.drawback.' + d.key) }}</span>
                        </span>
                      </button>
                    </li>
                  </ol>
                </div>
                <div class="move-search-row">
                  <input v-model="moveSearch" type="search" class="field-search" :placeholder="t('common.search')" :aria-label="t('damageCalc.moveSearchAria')" />
                  <select v-model="moveSortKey" class="move-sort-select" :aria-label="t('damageCalc.moveSortAria')">
                    <option value="power">{{ t('damageCalc.sortByPower') }}</option>
                    <option value="name">{{ t('damageCalc.sortByName') }}</option>
                    <option value="type">{{ t('damageCalc.sortByType') }}</option>
                  </select>
                </div>
                <div class="move-chips">
                  <button
                    v-for="m in filteredMoves"
                    :key="m.name"
                    type="button"
                    class="move-chip"
                    :class="['type-' + moveTypeName(m), { active: selectedMove?.name === m.name }]"
                    :aria-pressed="selectedMove?.name === m.name"
                    :title="t('pokemon.types.' + moveTypeName(m)) + ' · ' + t(isPhysicalMove(m) ? 'damageCalc.categoryPhysical' : 'damageCalc.categorySpecial')"
                    @click="selectedMove = m"
                  >
                    <span class="move-type-dot" aria-hidden="true" />
                    <span translate="no" class="material-symbols-rounded move-cat" aria-hidden="true">{{ CATEGORY_ICONS[String(m.category || 'PHYSICAL').toUpperCase()] || 'swords' }}</span>
                    {{ moveLabel(m) }} <span class="move-pw">{{ m.power ?? '—' }}</span>
                    <span v-if="isPinned(m)" translate="no" class="material-symbols-rounded move-pin" aria-hidden="true">push_pin</span>
                  </button>
                </div>
              </template>
            </div>

            <!-- 招式條件 -->
            <div v-if="showMoveOptions" class="field-block move-options">
              <label class="field-label">{{ t('damageCalc.specialMoveTitle') }}</label>
              <div v-if="selHitRange" class="sub-row">
                <span class="hint-muted small">{{ t('damageCalc.hitCount') }}</span>
                <div class="toggle-chips">
                  <button
                    v-for="n in (selHitRange.max - selHitRange.min + 1)"
                    :key="n"
                    type="button"
                    class="toggle-chip small"
                    :class="{ active: selHits === n + selHitRange.min - 1 }"
                    :aria-pressed="selHits === n + selHitRange.min - 1"
                    @click="moveOpts.hits = n + selHitRange.min - 1"
                  >{{ t('damageCalc.hitN', { n: n + selHitRange.min - 1 }) }}</button>
                </div>
              </div>
              <div v-if="moveCondKey" class="toggle-chips sub">
                <button type="button" class="toggle-chip small" :class="{ active: moveOpts.moveCondition }" :aria-pressed="moveOpts.moveCondition" @click="moveOpts.moveCondition = !moveOpts.moveCondition">{{ t('damageCalc.moveCond.' + moveCondKey) }}</button>
              </div>
              <template v-if="selSlug === 'last-respects'">
                <p class="hint-muted small">{{ t('damageCalc.lastRespectsHint') }}</p>
                <div class="toggle-chips">
                  <button v-for="count in faintedOptions" :key="count" type="button" class="toggle-chip" :class="{ active: lastRespectsBoostCount === count }" :aria-pressed="lastRespectsBoostCount === count" @click="lastRespectsBoostCount = count">
                    {{ t('damageCalc.lastRespectsBoostCount', { count }) }}
                  </button>
                </div>
              </template>
              <div v-if="selSlug === 'rage-fist'" class="sub-row">
                <span class="hint-muted small">{{ t('damageCalc.rageFistHits') }}</span>
                <div class="toggle-chips">
                  <button v-for="n in RAGE_FIST_OPTIONS" :key="n" type="button" class="toggle-chip small" :class="{ active: moveOpts.rageFistHits === n }" :aria-pressed="moveOpts.rageFistHits === n" @click="moveOpts.rageFistHits = n">{{ n }}</button>
                </div>
              </div>
              <div v-if="selSlug === 'stored-power' || selSlug === 'power-trip'" class="sub-row">
                <label class="hint-muted small" for="boost-count">{{ t('damageCalc.boostCount') }}</label>
                <input id="boost-count" v-model.number="attacker.boostCount" type="number" min="0" max="30" class="ev-input" />
              </div>
              <div v-if="selSlug === 'foul-play'" class="sub-row column">
                <span class="hint-muted small">{{ t('damageCalc.foulPlayRank') }}</span>
                <div class="rank-chips">
                  <button v-for="r in RANK_OPTIONS" :key="r" type="button" class="rank-chip" :class="{ active: defender.atkRank === r, negative: r < 0, positive: r > 0 }" :aria-pressed="defender.atkRank === r" @click="defender.atkRank = defender.atkRank === r ? 0 : r">{{ r > 0 ? '+' + r : r }}</button>
                </div>
              </div>
              <template v-if="isWeightMove(selSlug)">
                <div v-if="usesWeightRatio(selSlug)" class="sub-row">
                  <label class="hint-muted small" for="atk-weight">{{ t('damageCalc.attackerWeight') }}</label>
                  <input id="atk-weight" type="number" min="0.1" step="0.1" class="weight-input" :value="moveOpts.atkWeight ?? atkWeightAuto ?? ''" @input="moveOpts.atkWeight = $event.target.value === '' ? null : Number($event.target.value)" />
                  <span class="hint-muted small">kg</span>
                </div>
                <div class="sub-row">
                  <label class="hint-muted small" for="def-weight">{{ t('damageCalc.defenderWeight') }}</label>
                  <input id="def-weight" type="number" min="0.1" step="0.1" class="weight-input" :value="moveOpts.defWeight ?? defWeightAuto ?? ''" @input="moveOpts.defWeight = $event.target.value === '' ? null : Number($event.target.value)" />
                  <span class="hint-muted small">kg</span>
                </div>
                <p v-if="atkWeightAuto == null || defWeightAuto == null" class="hint-muted small">{{ t('damageCalc.weightUnknown') }}</p>
              </template>
              <template v-if="selectedNeedsSpeed">
                <p class="hint-muted small">{{ t('damageCalc.speedHint', { atk: speedOf(attacker), def: defender.pokemon ? speedOf(defender) : '—' }) }}</p>
              </template>
              <p v-if="selSlug === 'knock-off'" class="hint-muted small">{{ t(damagePreview?.knockOffBoost ? 'damageCalc.knockOffOn' : 'damageCalc.knockOffOff') }}</p>
              <p v-if="selSlug === 'poltergeist'" class="hint-muted small">{{ t('damageCalc.poltergeistHint') }}</p>
              <p v-if="selSlug === 'acrobatics'" class="hint-muted small">{{ t('damageCalc.acrobaticsHint') }}</p>
              <p v-if="selNeedsAtkHp" class="hint-muted small">{{ t('damageCalc.atkHpMoveHint') }}</p>
              <p v-if="selNeedsDefHp" class="hint-muted small">{{ t('damageCalc.defHpMoveHint') }}</p>
            </div>

            <!-- 擊中要害 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.critTitle') }}</label>
              <div class="toggle-chips">
                <button type="button" class="toggle-chip" :class="{ active: attacker.crit }" :aria-pressed="attacker.crit" @click="attacker.crit = !attacker.crit">{{ t('damageCalc.crit') }}</button>
              </div>
            </div>

            <!-- 進階：異常狀態、目前 HP -->
            <details class="adv-block" :open="atkAdvancedOpen">
              <summary>{{ t('damageCalc.advancedTitle') }}</summary>
              <div class="field-block">
                <label class="field-label">{{ t('damageCalc.statusTitle') }}</label>
                <div class="toggle-chips">
                  <button type="button" class="toggle-chip" :class="{ active: !attacker.status }" :aria-pressed="!attacker.status" @click="attacker.status = null">{{ t('damageCalc.statusNone') }}</button>
                  <button v-for="s in STATUS_CONDITIONS" :key="s.id" type="button" class="toggle-chip" :class="{ active: attacker.status === s.id }" :aria-pressed="attacker.status === s.id" @click="toggleRadio(attacker, 'status', s.id)">{{ t('damageCalc.' + s.label) }}</button>
                </div>
              </div>
              <div class="field-block">
                <label class="field-label" for="atk-hp">{{ t('damageCalc.currentHp') }}</label>
                <div class="hp-row">
                  <div class="toggle-chips">
                    <button v-for="h in HP_PRESETS" :key="h" type="button" class="toggle-chip small" :class="{ active: attacker.hpPct === h }" :aria-pressed="attacker.hpPct === h" @click="attacker.hpPct = h">{{ h }}%</button>
                  </div>
                  <input id="atk-hp" type="number" min="1" max="100" class="ev-input" :value="attacker.hpPct" @input="onHpInput(attacker, $event)" @blur="$event.target.value = attacker.hpPct" />
                  <span class="hint-muted small">%</span>
                </div>
              </div>
            </details>
          </template>
        </section>

        <!-- ═══════════ ⇄ 交換按鈕 ═══════════ -->
        <div class="swap-col">
          <button type="button" class="btn-swap" :aria-label="t('damageCalc.swap')" :title="t('damageCalc.swapHint')" @click="swapSides">⇄</button>
        </div>

        <!-- ═══════════ 防禦方 ═══════════ -->
        <section id="calc-def" tabindex="-1" class="side-card">
          <h2 class="side-title def">{{ t('damageCalc.defender') }}</h2>

          <!-- 寶可夢 -->
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.selectPokemon') }}</label>
            <button v-if="!defender.pokemon" type="button" class="btn-pick full" @click="openPokePicker('defender')">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">add_circle</span>
              {{ t('damageCalc.selectPokemon') }}
            </button>
            <div v-else class="poke-row">
              <img :src="getPokemonImageUrl(defender.pokemon)" class="poke-sprite" alt="" />
              <div class="poke-info">
                <div class="poke-name">{{ pokeLabel(defender.pokemon) }}</div>
                <button type="button" class="linkish" @click="openPokePicker('defender')">{{ t('common.change') }}</button>
                <button type="button" class="linkish danger" @click="clearSide('defender')">{{ t('common.clear') }}</button>
              </div>
            </div>
          </div>

          <template v-if="defender.pokemon">
            <!-- Mega -->
            <div v-if="formOptionsFor('defender').length > 1" class="field-block">
              <label class="field-label">{{ t('damageCalc.megaForm') }}</label>
              <select class="field-select" :value="defender.pokemon.apiName" @change="onFormSelect('defender', $event.target.value)">
                <option v-for="opt in formOptionsFor('defender')" :key="opt.apiName" :value="opt.apiName">
                  {{ pokeLabel(opt) }}{{ isMega(opt) ? t('damageCalc.megaSuffix') : '' }}
                </option>
              </select>
            </div>

            <!-- 特性 -->
            <div class="field-block">
              <label class="field-label" for="def-ability">{{ t('damageCalc.defAbilityTitle') }}</label>
              <select id="def-ability" class="field-select" v-model="defender.ability">
                <option :value="null">--</option>
                <optgroup v-if="abilityGroups('defender').own.length" :label="t('damageCalc.abilityOwnGroup')">
                  <option v-for="a in abilityGroups('defender').own" :key="a.id" :value="a.id">{{ a.label }}{{ a.noEffect ? t('damageCalc.abilityNoEffectSuffix') : '' }}</option>
                </optgroup>
                <optgroup :label="t('damageCalc.abilityOtherGroup')">
                  <option v-for="a in abilityGroups('defender').others" :key="a.id" :value="a.id">{{ a.label }}</option>
                </optgroup>
              </select>
              <p v-if="abilityDescription('defender')" class="hint-muted small ability-desc">{{ abilityDescription('defender') }}</p>
              <p v-if="defAbilityNoEffect" class="hint-muted small">{{ t('damageCalc.abilityNoEffectHint') }}</p>
              <p v-if="damagePreview?.defAbilityIgnored" class="hint-muted small ability-cond-auto">{{ t('damageCalc.moldBreakerHint') }}</p>
            </div>

            <!-- 道具 -->
            <div class="field-block">
              <label class="field-label" for="def-item">{{ t('damageCalc.itemTitle') }}</label>
              <p v-if="isMega(defender.pokemon)" class="hint-muted small">{{ t('damageCalc.megaStoneLocked') }}</p>
              <div v-else class="item-select-row">
                <ItemIcon v-if="defender.item && defender.item !== 'other-item'" :slug="getDamageCalcItemSpriteSlug(defender.item)" :size="24" />
                <select id="def-item" class="field-select" v-model="defender.item">
                  <option :value="null">{{ t('damageCalc.itemNone') }}</option>
                  <option v-for="i in DEF_ITEMS" :key="i.id" :value="i.id">{{ itemLabel(i) }}</option>
                </select>
              </div>
            </div>

            <!-- 能力點數與性格 -->
            <div class="field-block">
              <div class="ev-head">
                <label class="field-label">{{ t('damageCalc.evPoints', { used: usedEV(defender), total: TOTAL_EV }) }}</label>
                <select class="nature-select" :value="natureIdOf(defender)" :aria-label="t('damageCalc.natureSelectAria')" @change="setNature('defender', $event.target.value)">
                  <option value="" disabled>{{ t('damageCalc.natureCustom') }}</option>
                  <option v-for="id in NATURE_IDS" :key="id" :value="id">{{ t('pokemon.natures.' + id) }}</option>
                </select>
              </div>
              <p v-if="hiddenEV(defender, defenderEvKeys) > 0" class="hint-muted small">{{ t('damageCalc.hiddenEvNote', { n: hiddenEV(defender, defenderEvKeys) }) }}</p>
              <p class="hint-muted small def-ev-hint">{{ t('damageCalc.defEvHint', { stat: statKeyLabel(activeDefKey) }) }}</p>
              <div class="stat-rows">
                <div v-for="key in defenderEvKeys" :key="'d-' + key" class="stat-row">
                  <span class="stat-label">{{ statKeyLabel(key) }}</span>
                  <template v-if="key !== 'hp'">
                    <button
                      type="button"
                      class="nature-arrow"
                      :class="{ up: defender.natureBoost[key] === 1, down: defender.natureBoost[key] === -1 }"
                      :title="t('damageCalc.natureBoostTitle')"
                      :aria-label="t('damageCalc.natureBoostAria', { stat: statKeyLabel(key) })"
                      @click="cycleNatureBoost('defender', key)"
                    >
                      <span class="nature-chip">{{ t('damageCalc.natureShort') }}</span>
                      <span class="nature-ctrl-mul">{{ natureMulText(defender.natureBoost[key]) }}</span>
                      <span v-if="defender.natureBoost[key] === 1" translate="no" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_up</span>
                      <span v-else-if="defender.natureBoost[key] === -1" translate="no" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_down</span>
                      <span v-else class="nature-ctrl-ico nature-ctrl-ico--neutral" aria-hidden="true">—</span>
                    </button>
                  </template>
                  <button v-else type="button" class="nature-arrow disabled" :title="t('damageCalc.natureHpNoEffect')" :aria-label="t('damageCalc.natureHpNoEffect')" disabled>
                    <span class="nature-chip">{{ t('damageCalc.natureShort') }}</span>
                    <span class="nature-ctrl-mul">HP</span>
                    <span class="nature-ctrl-ico nature-ctrl-ico--neutral" aria-hidden="true">—</span>
                  </button>
                  <div class="ev-controls">
                    <div class="ev-presets">
                      <button v-for="ev in EV_PRESETS" :key="ev" type="button" class="ev-btn" :class="{ active: defender.statPoints[key] === ev }" :aria-pressed="defender.statPoints[key] === ev" @click="setEV(defender, key, ev)">{{ ev }}</button>
                    </div>
                    <input
                      type="number"
                      class="ev-input"
                      inputmode="numeric"
                      min="0"
                      :max="MAX_PER"
                      step="1"
                      :value="defender.statPoints[key]"
                      :aria-label="t('damageCalc.evInputAria', { stat: statKeyLabel(key) })"
                      @input="onEvInput(defender, key, $event)"
                      @blur="$event.target.value = defender.statPoints[key]"
                    />
                  </div>
                  <span class="stat-val">{{ computeStat(defender, key) }}</span>
                </div>
              </div>
            </div>

            <!-- Rank -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.rankFor', { stat: statKeyLabel(activeDefKey) }) }}</label>
              <div class="rank-row">
                <span class="rank-edge">-6</span>
                <div class="rank-chips">
                  <button v-for="r in RANK_OPTIONS" :key="r" type="button" class="rank-chip" :class="{ active: defender.rank === r, negative: r < 0, positive: r > 0 }" :aria-pressed="defender.rank === r" @click="defender.rank = defender.rank === r ? 0 : r">{{ r > 0 ? '+' + r : r }}</button>
                </div>
                <span class="rank-edge">+6</span>
              </div>
            </div>

            <!-- 進階：異常狀態、目前 HP -->
            <details class="adv-block" :open="defAdvancedOpen">
              <summary>{{ t('damageCalc.advancedTitle') }}</summary>
              <div class="field-block">
                <label class="field-label">{{ t('damageCalc.statusTitle') }}</label>
                <div class="toggle-chips">
                  <button type="button" class="toggle-chip" :class="{ active: !defender.status }" :aria-pressed="!defender.status" @click="defender.status = null">{{ t('damageCalc.statusNone') }}</button>
                  <button v-for="s in STATUS_CONDITIONS" :key="'def-' + s.id" type="button" class="toggle-chip" :class="{ active: defender.status === s.id }" :aria-pressed="defender.status === s.id" @click="toggleRadio(defender, 'status', s.id)">{{ t('damageCalc.' + s.label) }}</button>
                </div>
              </div>
              <div class="field-block">
                <label class="field-label" for="def-hp">{{ t('damageCalc.currentHp') }}</label>
                <div class="hp-row">
                  <div class="toggle-chips">
                    <button v-for="h in HP_PRESETS" :key="h" type="button" class="toggle-chip small" :class="{ active: defender.hpPct === h }" :aria-pressed="defender.hpPct === h" @click="defender.hpPct = h">{{ h }}%</button>
                  </div>
                  <input id="def-hp" type="number" min="1" max="100" class="ev-input" :value="defender.hpPct" @input="onHpInput(defender, $event)" @blur="$event.target.value = defender.hpPct" />
                  <span class="hint-muted small">%</span>
                </div>
              </div>
            </details>
          </template>
        </section>
      </div>

      <!-- ═══════════ 招式比較 ═══════════ -->
      <section v-if="advanced && pinnedMoves.length" class="side-card compare-card" :aria-label="t('damageCalc.compareTitle')">
        <div class="compare-head">
          <h2 class="side-title field">{{ t('damageCalc.compareTitle') }}</h2>
          <button type="button" class="linkish" @click="pinnedMoves = []">{{ t('damageCalc.compareClear') }}</button>
        </div>
        <div class="compare-scroll">
          <table class="compare-table">
            <thead>
              <tr>
                <th scope="col">{{ t('damageCalc.selectMove') }}</th>
                <th scope="col">{{ t('damageCalc.damageRange') }}</th>
                <th scope="col">{{ t('damageCalc.compareHp') }}</th>
                <th scope="col">{{ t('damageCalc.compareKo') }}</th>
                <th scope="col"><span class="sr-only">{{ t('damageCalc.compareRemove') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.move.name" :class="{ selected: row.selected }">
                <th scope="row">
                  <button type="button" class="linkish compare-move" @click="selectedMove = row.move">
                    <span class="move-type-dot" :class="'type-' + moveTypeName(row.move)" aria-hidden="true" />{{ moveLabel(row.move) }}
                  </button>
                </th>
                <template v-if="row.result && !row.result.immune">
                  <td>{{ row.result.min }}–{{ row.result.max }}<span v-if="row.result.nHits > 1" class="hint-muted small">（{{ t('damageCalc.hitN', { n: row.result.nHits }) }}）</span></td>
                  <td>{{ row.result.pctMin }}–{{ row.result.pctMax }}%</td>
                  <td :class="'ko-' + (row.ko?.level || 'none')">{{ row.ko?.text || '—' }}</td>
                </template>
                <template v-else-if="row.result">
                  <td>0</td><td>0%</td><td class="ko-none">{{ t('damageCalc.compareImmune') }}</td>
                </template>
                <template v-else>
                  <td colspan="3" class="hint-muted small">{{ t('damageCalc.noDamage') }}</td>
                </template>
                <td>
                  <button type="button" class="icon-btn" :aria-label="t('damageCalc.compareRemove')" @click="togglePin(row.move)">
                    <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <CollapsibleCard class="guide-collapse" icon="menu_book" :title="t('damageCalc.explainer.title')">
        <p class="guide-lead">{{ t('damageCalc.explainer.lead') }}</p>
        <div class="guide-grid">
          <article v-for="section in explainerSections" :key="section.title" class="guide-item">
            <h3>{{ section.title }}</h3>
            <p>{{ section.body }}</p>
          </article>
        </div>
      </CollapsibleCard>

      <ToolInfoPanel section-key="damageCalc" />

    </template>

    <!-- ═══════════ 結果（sticky 底部）═══════════ -->
    <div v-if="advanced" class="result-sticky">
      <section v-if="damagePreview && damagePreview.immune" class="result-card result-immune" aria-live="polite">
        <div class="result-top">
          <div class="result-left">
            <h2>{{ t('damageCalc.resultTitle') }}</h2>
            <p class="result-move">{{ moveLabel(selectedMove) }} · {{ t('damageCalc.levelTag', { level: 50 }) }}</p>
            <div class="result-actions">
              <button
                type="button"
                class="toggle-chip small"
                :class="{ active: isPinned(selectedMove) }"
                :aria-pressed="isPinned(selectedMove)"
                :disabled="!isPinned(selectedMove) && pinnedMoves.length >= MAX_COMPARE"
                :title="t('damageCalc.compareHint', { n: MAX_COMPARE })"
                @click="togglePin(selectedMove)"
              >
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">push_pin</span>
                {{ isPinned(selectedMove) ? t('damageCalc.compareUnpin') : t('damageCalc.comparePin') }}
              </button>
              <button type="button" class="toggle-chip small" @click="copyShareLink">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">link</span>
                {{ t('damageCalc.shareLink') }}
              </button>
              <button type="button" class="toggle-chip small" @click="shareCalcOnX">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">send</span>
                {{ t('share.x') }}
              </button>
              <span v-if="shareStatus" class="hint-muted small" role="status">{{ shareStatus }}</span>
            </div>
          </div>
          <div class="result-center">
            <span class="dmg-range">0</span>
            <span class="dmg-label">{{ immuneText }}</span>
          </div>
        </div>
      </section>
      <section v-else-if="damagePreview" class="result-card" aria-live="polite">
        <div class="result-top">
          <div class="result-left">
            <h2>{{ t('damageCalc.resultTitle') }}</h2>
            <p class="result-move">
              {{ moveLabel(selectedMove) }} · {{ t('damageCalc.levelTag', { level: 50 }) }}
              <span v-if="damagePreview.moveType !== moveTypeName(selectedMove)" class="result-type">→ {{ t('pokemon.types.' + damagePreview.moveType) }}</span>
            </p>
            <div class="result-actions">
              <button
                type="button"
                class="toggle-chip small"
                :class="{ active: isPinned(selectedMove) }"
                :aria-pressed="isPinned(selectedMove)"
                :disabled="!isPinned(selectedMove) && pinnedMoves.length >= MAX_COMPARE"
                :title="t('damageCalc.compareHint', { n: MAX_COMPARE })"
                @click="togglePin(selectedMove)"
              >
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">push_pin</span>
                {{ isPinned(selectedMove) ? t('damageCalc.compareUnpin') : t('damageCalc.comparePin') }}
              </button>
              <button type="button" class="toggle-chip small" @click="copyShareLink">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">link</span>
                {{ t('damageCalc.shareLink') }}
              </button>
              <button type="button" class="toggle-chip small" @click="shareCalcOnX">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">send</span>
                {{ t('share.x') }}
              </button>
              <span v-if="shareStatus" class="hint-muted small" role="status">{{ shareStatus }}</span>
            </div>
          </div>
          <div class="result-center">
            <span class="dmg-range">{{ damagePreview.min }} — {{ damagePreview.max }}</span>
            <span class="dmg-label">
              {{ t('damageCalc.damageRange') }}
              <template v-if="damagePreview.nHits > 1">· {{ damagePreview.parentalBond ? t('damageCalc.parentalBondHits') : t('damageCalc.hitN', { n: damagePreview.nHits }) }}</template>
              <template v-if="damagePreview.fixed">· {{ t('damageCalc.fixedDamage') }}</template>
            </span>
            <span v-if="koText" class="ko-text" :class="'ko-' + koText.level">{{ koText.text }}</span>
          </div>
          <div class="result-right">
            <div v-if="damageBar" class="damage-bar-wrap">
              <div class="damage-bar-top">
                <span class="result-hp">{{ t('damageCalc.hpPercent', { min: damagePreview.pctMin, max: damagePreview.pctMax }) }}</span>
                <span v-if="damageBar.overflow > 0" class="damage-bar-overflow">{{ t('damageCalc.overflowPct', { pct: damageBar.overflow }) }}</span>
              </div>
              <div class="damage-bar-track" role="img" :aria-label="t('damageCalc.hpPercent', { min: damageBar.min, max: damageBar.max })">
                <!-- 目前 HP 以外（已損失）的部分 -->
                <div v-if="damageBar.remaining < 100" class="damage-bar-lost" :style="{ left: `${damageBar.remaining}%`, width: `${100 - damageBar.remaining}%` }" />
                <!-- 0% → min: 保證最小傷害（實心） -->
                <div
                  class="damage-bar-base"
                  :style="{ width: `${damageBar.left}%` }"
                />
                <!-- min → max: 浮動範圍（半透明延伸） -->
                <div
                  class="damage-bar-range"
                  :style="{ left: `${damageBar.left}%`, width: `${damageBar.width}%` }"
                />
              </div>
            </div>
          </div>
        </div>
        <div v-if="damagePreview.srDmg" class="sr-result">
          <span translate="no" class="material-symbols-rounded sr-icon" aria-hidden="true">landscape</span>
          <span>{{ t('damageCalc.srResult', { dmg: damagePreview.srDmg, pct: damagePreview.srPct }) }}</span>
        </div>
        <ul v-if="activeConditions.length" class="cond-chips" :aria-label="t('damageCalc.activeConditions')">
          <li v-for="c in activeConditions" :key="c">{{ c }}</li>
        </ul>
        <dl class="result-meta">
          <div v-if="!damagePreview.fixed"><dt>{{ t('damageCalc.metaStab') }}</dt><dd>×{{ damagePreview.stab }}</dd></div>
          <div><dt>{{ t('damageCalc.metaType') }}</dt><dd>×{{ damagePreview.typeMult }}</dd></div>
          <div v-if="damagePreview.screenApplied"><dt>{{ t('damageCalc.metaScreen') }}</dt><dd>×{{ isDoubles ? '2/3' : '0.5' }}</dd></div>
          <div v-if="damagePreview.spread"><dt>{{ t('damageCalc.metaSpread') }}</dt><dd>×0.75</dd></div>
          <div v-if="isDoubles && atkField.helpingHand"><dt>{{ t('damageCalc.metaHelpingHand') }}</dt><dd>×1.5</dd></div>
          <div v-if="isDoubles && defField.friendGuard"><dt>{{ t('damageCalc.metaFriendGuard') }}</dt><dd>×0.75</dd></div>
          <div v-if="damagePreview.typeBoostActivated"><dt>{{ t('damageCalc.metaTypeBoost') }}</dt><dd>×1.2</dd></div>
          <div v-if="damagePreview.berryActivated"><dt>{{ t('damageCalc.metaBerry') }}</dt><dd>×{{ defender.ability === 'ripen' ? 0.25 : 0.5 }}</dd></div>
          <div v-if="damagePreview.burnApplied"><dt>{{ t('damageCalc.metaBurn') }}</dt><dd>×0.5</dd></div>
          <template v-if="!damagePreview.fixed">
            <div><dt>{{ t('damageCalc.metaPower') }}</dt><dd>{{ damagePreview.power }}</dd></div>
            <div><dt>{{ t('damageCalc.metaAtk') }}</dt><dd>{{ damagePreview.A }}</dd></div>
            <div><dt>{{ t('damageCalc.metaDef') }}</dt><dd>{{ damagePreview.D }}</dd></div>
          </template>
          <div><dt>{{ t('damageCalc.metaHp') }}</dt><dd>{{ damagePreview.curHp < damagePreview.hp ? damagePreview.curHp + ' / ' : '' }}{{ damagePreview.hp }}</dd></div>
        </dl>
        <p v-if="damagePreview.nHits > 1" class="hint-muted small per-hit">
          {{ t('damageCalc.perHit') }}
          <span v-for="(h, i) in damagePreview.hitRolls" :key="i">{{ i ? ' / ' : '' }}{{ h[0] }}–{{ h[15] }}</span>
        </p>
      </section>
      <p v-else-if="attacker.pokemon && defender.pokemon && selectedMove" class="result-hint">{{ t('damageCalc.noDamage') }}</p>
      <p v-else class="result-hint">{{ t('damageCalc.needAll') }}</p>
    </div>

    <!-- Picker modal（共用 PokemonPicker：dialog 語意、焦點鎖定、Esc、方向鍵） -->
    <PokemonPicker
      :open="pokePickerOpen"
      :title="t('damageCalc.selectPokemon')"
      :pokemon="baseForms"
      @select="pickPokemon"
      @close="closePokePicker"
    />
  </div>
</template>

<style scoped>
.capture {
  display: grid; gap: 10px; margin-bottom: 16px; padding: 14px;
  background: var(--arena-surface); border: 1px solid var(--border); border-left: 4px solid var(--arena-track);
  border-radius: var(--radius-md); scroll-margin-top: 136px; font-size: var(--fs-sm);
}
.capture-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0 }
.capture-row :is(button,a,select) {
  display: flex; align-items: center; justify-content: center; min-height: 44px; padding: 7px 12px;
  border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--arena-base);
  color: var(--text-primary); font-weight: 650; text-decoration: none; overflow-wrap: anywhere;
}
.capture-row select { flex: 1 1 120px; min-width: 0; max-width: 350px; font-size: 16px }
.capture-row button[aria-pressed=true], .capture-row .record-goal { background: var(--accent-strong); color: white }
.capture-row button:disabled { opacity: .55; cursor: default }
.capture-row a { color: var(--accent-text) }
.capture p { margin: 0; font-size: 13px; color: var(--text-secondary) }
@media(max-width:600px) {
  .capture-row :is(button,a) { flex: 1 1 auto; padding: 6px 8px }
}

.damage-calc-page { padding-bottom: 200px; }
.damage-calc-page.compact { padding-bottom: 28px; }
.calc-modes {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px; padding: 4px; border-radius: var(--radius);
  border: 1px solid var(--border-light); background: var(--arena-base); scroll-margin-top: 78px;
}
.calc-modes button, .field-toggle {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 44px; background: transparent; border-radius: 8px;
  font-size: var(--fs-sm); font-weight: 800; color: var(--text-secondary);
}
.calc-modes button[aria-pressed=true] { color: white; background: var(--accent-strong); }
.calc-modes button:hover:not([aria-pressed=true]) { background: var(--bg-glass); }
.calc-modes:has(+ .calc-jumps) { margin-bottom: 16px; }
.calc-modes .material-symbols-rounded, .field-toggle .material-symbols-rounded { font-size: 20px; }
.compact .field-card { padding: 6px 0; margin-bottom: 4px; border: none; background: transparent; box-shadow: none; }
.compact .field-card .field-card-head { margin-bottom: 0; gap: 6px; flex-wrap: wrap; }
.compact .field-card .field-grid { padding: 10px 12px; background: var(--arena-surface); border-radius: var(--radius-md); margin-bottom: 8px; }
.compact .format-switch { margin-left: auto; }
.compact .field-card .toggle-chip { min-height: 44px; }
.field-toggle b { color: var(--accent-text); }
@media (max-width: 540px) {
  .calc-modes button { font-size: var(--fs-sm); gap: 3px; }
  .calc-modes .material-symbols-rounded { display: none; }
  .compact .field-card .toggle-chip { padding-inline: 10px; }
  .field-toggle { gap: 3px; }
}

.team-import-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  margin-bottom: 16px;
}
.team-import-card.collapsed {
  padding-bottom: 12px;
}
.team-import-head {
  margin-bottom: 8px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.team-import-title {
  margin: 0;
  font-size: var(--fs-md);
  font-weight: 700;
}
.team-import-tools {
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}
.team-import-source {
  width: min(520px, 100%);
}
.team-import-source-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.team-source-select {
  min-width: 260px;
  min-height: 34px;
  flex: 1;
}
.team-collapse-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 7px 11px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-secondary);
  font-size: var(--fs-xs);
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}
.team-collapse-btn .material-symbols-rounded {
  font-size: 17px;
}
.team-collapse-btn:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}
.team-collapse-btn.active {
  border-color: rgba(98, 188, 90, 0.5);
  color: var(--accent-text);
  background: var(--accent-soft);
}
.team-import-hint {
  margin: 0 0 8px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}
.team-import-hint.error {
  color: var(--danger);
}
.team-collapsed-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 2px 0 0;
}
.team-summary-chip {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background: var(--bg-glass);
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 600;
}
.team-import-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  margin-top: 4px;
}
.team-slot-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background: var(--bg-glass);
  min-height: 138px;
}
.team-slot-card.empty {
  justify-content: center;
}
.team-slot-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.team-slot-index {
  font-size: var(--fs-2xs);
  color: var(--text-muted);
}
.team-slot-sprite {
  width: 48px;
  height: 48px;
  image-rendering: pixelated;
}
.team-slot-name {
  font-size: var(--fs-xs);
  font-weight: 700;
  text-align: center;
  line-height: 1.25;
}
.team-slot-actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.team-slot-btn {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: var(--fs-2xs);
  font-family: inherit;
  font-weight: 600;
  padding: 4px 6px;
  cursor: pointer;
}
.team-slot-btn.atk:hover {
  border-color: rgba(229, 115, 115, 0.8);
  color: var(--side-enemy);
}
.team-slot-btn.def:hover {
  border-color: rgba(74, 144, 217, 0.8);
  color: var(--side-ally);
}
.team-slot-empty {
  text-align: center;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

/* ── Grid: atk | swap | def ── */
.calc-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 0;
  align-items: start;
  margin-bottom: 28px;
}

.guide-collapse {
  margin-top: var(--space-6);
  margin-bottom: 0;
}

/* 教學卡片與工具說明面板連在一起時縮小間距 */
.guide-collapse + .tool-info {
  margin-top: var(--space-3);
}

.guide-lead {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.75;
  margin-bottom: 18px;
}

.guide-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.guide-item {
  padding: 18px;
  border-radius: var(--radius-md);
  background: var(--bg-glass);
  border: 1px solid var(--border);
}

.guide-item h3 {
  font-size: var(--fs-md);
  margin-bottom: 8px;
}

.guide-item p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.65;
}

@media (max-width: 1024px) {
  .team-import-head {
    flex-direction: column;
    align-items: stretch;
  }
  .team-import-tools {
    width: 100%;
    justify-content: flex-start;
    align-items: stretch;
  }
  .team-import-source {
    width: 100%;
    min-width: 0;
  }
  .team-source-select {
    min-width: 0;
  }
  .team-import-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .calc-grid { grid-template-columns: minmax(0, 1fr); }
  .guide-grid { grid-template-columns: 1fr; }
  .swap-col {
    justify-content: center; padding: 4px 0;
    transform: rotate(90deg);
  }
}
@media (max-width: 640px) {
  .team-import-source-row {
    flex-direction: column;
    align-items: stretch;
  }
  .team-collapse-btn {
    width: 100%;
    justify-content: center;
  }
}

.swap-col {
  display: flex; align-items: flex-start; justify-content: center;
  padding: 0 6px; padding-top: 52px;
}
.btn-swap {
  width: 38px; height: 38px; border-radius: 50%;
  border: 1px solid var(--border); background: var(--bg-glass);
  color: var(--accent-text); font-size: var(--fs-lg); font-weight: 700;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  transition: background 0.15s, transform 0.15s;
}
.btn-swap:hover { background: var(--accent-soft); transform: scale(1.1); }

/* ── Side card ── */
.side-card {
  background: var(--bg-card); border: 1px solid var(--border);
  border-radius: var(--radius); padding: 18px 16px;
}
.side-title {
  margin: 0 0 14px; font-size: var(--fs-md);
  padding-bottom: 8px; border-bottom: 1px solid var(--border);
}
.side-title.atk { color: var(--side-enemy); }
.side-title.def { color: var(--side-ally); }
.ability-cond-auto { margin: 6px 0 0; }
.ability-cond-auto.met { color: var(--accent-text); font-weight: 600; }
.ko-text { display: inline-block; margin-top: 4px; font-size: var(--fs-sm); font-weight: 700; }
.ko-text.ko-sure { color: var(--side-enemy); }
.ko-text.ko-chance { color: #d97706; }
.ko-text.ko-none { color: var(--text-muted); font-weight: 600; }
.field-card { margin-bottom: 16px; }
.field-card-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.field-card-head .side-title { margin: 0; border: none; padding: 0; }
.field-card-head .linkish { margin-left: auto; }
.field-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px 24px; }
.field-grid .field-block { margin-bottom: 0; }

/* ── Field blocks ── */
.field-block { margin-bottom: 14px; }
.field-block:last-child { margin-bottom: 0; }
.field-label { display: block; font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); margin-bottom: 6px; }

.field-select {
  width: 100%; padding: 7px 10px; border-radius: var(--radius-sm);
  border: 1px solid var(--border); background: var(--bg-card);
  color: var(--text-primary); font-size: var(--fs-sm); font-family: inherit;
}

.item-select-row select { min-width: 0; }
.item-select-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.move-search-row {
  display: flex; gap: 8px; margin-bottom: 8px; align-items: center;
}
.field-search {
  min-width: 0; flex: 1; padding: 7px 10px; border-radius: var(--radius-sm);
  border: 1px solid var(--border); background: var(--bg-card); color: var(--text-primary);
  font-size: var(--fs-sm);
}
.move-sort-select {
  padding: 7px 10px; border-radius: var(--radius-sm);
  border: 1px solid var(--border); background: var(--bg-card); color: var(--text-secondary);
  font-size: var(--fs-xs); cursor: pointer; white-space: nowrap;
}

/* ── Pokemon row ── */
.btn-pick {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 10px 16px; border-radius: var(--radius-sm);
  border: 1px dashed var(--border); background: var(--bg-glass);
  color: var(--text-secondary); font-size: var(--fs-sm);
  cursor: pointer; font-family: inherit;
}
.btn-pick.full { width: 100%; justify-content: center; }
.btn-pick:hover { border-color: var(--accent); color: var(--accent-text); }

.poke-row { display: flex; gap: 12px; align-items: center; }
.poke-sprite { width: 56px; height: 56px; image-rendering: pixelated; flex-shrink: 0; }
.poke-info { flex: 1; min-width: 0; }
.poke-name { font-weight: 700; font-size: var(--fs-sm); margin-bottom: 4px; }
.linkish {
  display: inline-block; margin-right: 10px; padding: 0;
  border: none; background: none; color: var(--accent-text);
  font-size: var(--fs-xs); cursor: pointer; font-family: inherit; text-decoration: underline;
}
.linkish.danger { color: var(--text-muted); }

/* ── Stats ── */
.stat-rows { display: flex; flex-direction: column; gap: 8px; }
.stat-row { display: flex; align-items: center; gap: 6px; font-size: var(--fs-sm); }
.stat-label { width: 36px; flex-shrink: 0; font-weight: 600; white-space: nowrap; font-size: var(--fs-xs); margin-right: 10px; }

.nature-arrow {
  min-width: 92px; height: 32px; width: auto; flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  padding: 0 9px;
  border-radius: var(--radius-pill); border: 1.5px solid var(--border);
  background: linear-gradient(180deg, var(--bg-card) 0%, var(--bg-glass) 100%);
  color: var(--text-secondary);
  box-shadow: 0 1px 2px rgba(0,0,0,0.06);
  cursor: pointer; transition: background 0.12s, color 0.12s, border-color 0.12s, box-shadow 0.12s;
  font-family: inherit;
}
.nature-chip {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 2.7em; height: 18px; padding: 0 6px;
  border-radius: var(--radius-pill); border: 1px solid rgba(98,188,90,0.35);
  background: var(--accent-soft); color: var(--accent-text);
  font-size: var(--fs-2xs); font-weight: 800; letter-spacing: 0.02em; line-height: 1;
}
.nature-ctrl-mul { font-size: var(--fs-xs); font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1; }
.nature-ctrl-ico { font-size: 14px; line-height: 1; }
.nature-ctrl-ico--neutral { font-size: 11px; color: var(--text-muted); font-weight: 600; }
.nature-arrow .material-symbols-rounded { font-size: 15px; }
.nature-arrow.up { background: linear-gradient(180deg, rgba(229,83,79,0.2) 0%, rgba(229,83,79,0.08) 100%); border-color: rgba(229,83,79,0.55); color: #e55a56; box-shadow: 0 0 0 1px rgba(229,83,79,0.12); }
.nature-arrow.down { background: linear-gradient(180deg, rgba(74,144,217,0.2) 0%, rgba(74,144,217,0.08) 100%); border-color: rgba(74,144,217,0.5); color: #4a90d9; box-shadow: 0 0 0 1px rgba(74,144,217,0.1); }
.nature-arrow:hover { border-color: var(--accent); }
.nature-arrow.disabled { opacity: 0.68; cursor: not-allowed; }
.nature-arrow.disabled .nature-chip { border-color: var(--border); background: var(--bg-glass); color: var(--text-muted); }

.ev-controls { display: flex; align-items: center; gap: 6px; }
.ev-presets { display: flex; gap: 3px; flex-shrink: 0; }
.ev-input {
  width: 52px; height: 26px; padding: 0 4px; text-align: center;
  border-radius: var(--radius-xs); border: 1px solid var(--border);
  background: var(--bg-card); color: var(--text-primary);
  font-size: var(--fs-xs); font-weight: 700; font-family: inherit; font-variant-numeric: tabular-nums;
}
.ev-input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
.ev-btn {
  min-width: 28px; height: 26px; padding: 0 3px;
  border-radius: var(--radius-xs); border: 1px solid var(--border);
  background: var(--bg-glass); color: var(--text-secondary);
  font-size: var(--fs-2xs); font-weight: 600; font-family: inherit;
  cursor: pointer; transition: background 0.12s, color 0.12s, border-color 0.12s;
}
.ev-btn.active { background: var(--accent-soft); color: var(--accent-text); border-color: rgba(98,188,90,0.4); }

.stat-val {
  min-width: 34px; text-align: right; font-weight: 700;
  font-variant-numeric: tabular-nums; color: var(--text-primary); font-size: var(--fs-sm);
}

/* ── Rank ── */
.rank-row { display: flex; align-items: center; gap: 4px; }
.rank-edge { font-size: var(--fs-2xs); font-weight: 700; color: var(--text-muted); flex-shrink: 0; }
.rank-chips { display: flex; flex-wrap: wrap; gap: 3px; flex: 1; }
.rank-chip {
  min-width: 26px; height: 24px; padding: 0 2px;
  border-radius: var(--radius-xs); border: 1px solid var(--border);
  background: var(--bg-glass); color: var(--text-muted);
  font-size: var(--fs-2xs); font-weight: 600; font-family: inherit;
  cursor: pointer; transition: background 0.12s;
}
.rank-chip.active.negative { background: rgba(74,144,217,0.2); color: var(--stat-down); border-color: rgba(74,144,217,0.4); }
.rank-chip.active.positive { background: rgba(229,83,79,0.2); color: var(--stat-up); border-color: rgba(229,83,79,0.4); }
.rank-chip.active:not(.negative):not(.positive) { background: var(--accent-soft); color: var(--accent-text); border-color: rgba(98,188,90,0.4); }

/* ── Toggle chips (weather/terrain/screen/status) ── */
.toggle-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.toggle-chips.sub { margin-top: 6px; }
.toggle-chip {
  display: inline-flex; align-items: center; padding: 4px 9px;
  border-radius: var(--radius-pill); border: 1px solid var(--border);
  background: var(--bg-glass); color: var(--text-secondary);
  font-size: var(--fs-xs); font-weight: 600; font-family: inherit;
  cursor: pointer; transition: background 0.12s, color 0.12s, border-color 0.12s;
}
.toggle-chip:hover { border-color: var(--accent); }
.toggle-chip.active { background: var(--accent-soft); color: var(--accent-text); border-color: rgba(98,188,90,0.5); }
.toggle-chip.small { font-size: var(--fs-2xs); padding: 3px 7px; }

/* ── Move chips ── */
.move-chips { display: flex; flex-wrap: wrap; gap: 5px; max-height: 180px; overflow-y: auto; padding: 2px 0; }
.move-chip {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 4px 8px; border-radius: var(--radius-pill);
  border: 1px solid var(--border); background: var(--bg-card);
  color: var(--text-secondary); font-size: var(--fs-xs);
  cursor: pointer; font-family: inherit;
}
.move-chip.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-text); }
.move-pw { font-weight: 700; opacity: 0.85; }

/* ── Defender EV hint ── */
.def-ev-hint { margin: 0 0 6px; font-size: var(--fs-xs); }

/* ── Result (sticky bottom) ── */
.result-sticky {
  position: fixed; bottom: var(--tabbar-h); left: 0; right: 0; z-index: 300;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
  box-shadow: 0 -4px 24px rgba(0,0,0,0.25);
  padding: 12px 24px;
  max-height: 45vh; overflow-y: auto;
}
.result-card {
  max-width: 1100px; margin: 0 auto;
}
.result-top {
  display: flex; align-items: center; gap: 20px; flex-wrap: wrap; margin-bottom: 8px;
}
.result-left h2 { margin: 0; font-size: var(--fs-md); }
.result-move { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); }
.result-center { display: flex; align-items: baseline; gap: 8px; }
.dmg-range { font-size: var(--fs-2xl); font-weight: 800; color: var(--accent-text); font-variant-numeric: tabular-nums; }
.dmg-label { font-size: var(--fs-xs); color: var(--text-muted); }
.result-right { margin-left: auto; }
.result-hp { margin: 0; font-size: var(--fs-sm); color: var(--text-secondary); white-space: nowrap; }
.damage-bar-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: min(300px, 40vw);
}
.damage-bar-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.damage-bar-track {
  position: relative;
  height: 10px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--border);
  overflow: hidden;
}
/* 0% → pctMin：保證最小傷害，實心藍 */
.damage-bar-base {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  background: var(--side-ally-solid);
  min-width: 0;
}
/* pctMin → pctMax：浮動範圍，橘紅半透明 */
.damage-bar-range {
  position: absolute;
  top: 0;
  height: 100%;
  background: rgba(229, 115, 83, 0.7);
  min-width: 3px;
}
.damage-bar-overflow {
  font-size: var(--fs-2xs);
  font-weight: 700;
  color: var(--danger);
  white-space: nowrap;
}

.sr-result {
  display: inline-flex; align-items: center; gap: 6px;
  margin-bottom: 8px; padding: 5px 10px;
  border-radius: var(--radius-sm); background: rgba(193,125,56,0.12);
  font-size: var(--fs-xs); color: var(--text-secondary);
}
.sr-icon { font-size: var(--fs-md); color: #b87a3d; }

.result-meta {
  margin: 0; display: flex; flex-wrap: wrap;
  gap: 4px 18px; font-size: var(--fs-xs);
}
.result-meta div { display: flex; gap: 4px; }
.result-meta dt { color: var(--text-muted); margin: 0; }
.result-meta dd { margin: 0; font-weight: 600; }

.result-hint {
  max-width: 1100px; margin: 0 auto;
  color: var(--text-muted); font-size: var(--fs-sm);
  text-align: center; padding: 4px 0;
}

.hint-muted { color: var(--text-muted); font-size: var(--fs-sm); }
.hint-muted.small { font-size: var(--fs-xs); }

@media (max-width: 1024px) {
  .result-sticky { padding: 10px 14px; }
  .result-top { gap: 10px; }
  .dmg-range { font-size: var(--fs-xl); white-space: nowrap; }
  .result-center { flex-wrap: wrap; row-gap: 2px; }
  .ko-text { flex-basis: 100%; margin-top: 0; }
  .result-right {
    width: 100%;
    margin-left: 0;
  }
  .damage-bar-wrap {
    width: 100%;
  }
  .damage-bar-top {
    flex-wrap: wrap;
  }
}

/* ── Picker ── */
.picker-overlay {
  position: fixed; inset: 0; z-index: 400;
  background: rgba(0,0,0,0.55);
  display: flex; align-items: flex-start; justify-content: center;
  padding: 48px 16px; overflow-y: auto;
}
.picker-modal {
  width: 100%; max-width: 400px; max-height: min(80vh,520px);
  display: flex; flex-direction: column;
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-md);
}
.picker-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 14px; border-bottom: 1px solid var(--border);
}
.picker-header h3 { margin: 0; font-size: var(--fs-md); }
.picker-close { border: none; background: transparent; color: var(--text-muted); cursor: pointer; }
.picker-search {
  margin: 10px 14px; padding: 8px 10px; border-radius: var(--radius-sm);
  border: 1px solid var(--border); background: var(--bg-card); color: var(--text-primary);
}
.picker-list { overflow-y: auto; padding: 0 8px 12px; max-height: 360px; }
.picker-row {
  display: flex; align-items: center; gap: 10px;
  width: 100%; padding: 8px; border: none; border-radius: var(--radius-sm);
  background: transparent; cursor: pointer; text-align: left;
  font-family: inherit; color: var(--text-primary);
}
.picker-row:hover { background: var(--bg-glass); }
.picker-sprite { width: 40px; height: 40px; image-rendering: pixelated; }
.picker-name { flex: 1; min-width: 0; font-weight: 600; font-size: var(--fs-sm); }
.picker-empty { text-align: center; color: var(--text-muted); padding: 20px; }

@media (max-width: 640px) {
  .team-import-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* 第一行：能力名稱、性格、能力值；第二行：快捷按鈕與輸入框 */
  .stat-row { flex-wrap: wrap; row-gap: 6px; }
  .stat-label { width: auto; }
  .stat-row .stat-val { order: 2; margin-left: auto; }
  .stat-row .ev-controls { order: 3; flex-basis: 100%; }
  .rank-chips { gap: 2px; }
}

/* ── 新增：特性、招式條件、進階、比較、分享 ── */
.sub-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
.sub-row.column { flex-direction: column; align-items: stretch; }
.ability-desc { margin: 6px 0 0; line-height: 1.5; }
.ev-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
.ev-head .field-label { margin: 0; }
.nature-select {
  font-size: var(--fs-xs); padding: 3px 6px; border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--border); background: var(--bg-input, var(--bg-card)); color: var(--text-primary);
}
.type-normal { --move-type: var(--type-normal); }
.type-fire { --move-type: var(--type-fire); }
.type-water { --move-type: var(--type-water); }
.type-electric { --move-type: var(--type-electric); }
.type-grass { --move-type: var(--type-grass); }
.type-ice { --move-type: var(--type-ice); }
.type-fighting { --move-type: var(--type-fighting); }
.type-poison { --move-type: var(--type-poison); }
.type-ground { --move-type: var(--type-ground); }
.type-flying { --move-type: var(--type-flying); }
.type-psychic { --move-type: var(--type-psychic); }
.type-bug { --move-type: var(--type-bug); }
.type-rock { --move-type: var(--type-rock); }
.type-ghost { --move-type: var(--type-ghost); }
.type-dragon { --move-type: var(--type-dragon); }
.type-dark { --move-type: var(--type-dark); }
.type-steel { --move-type: var(--type-steel); }
.type-fairy { --move-type: var(--type-fairy); }
.move-chip { border-left: 3px solid var(--move-type, var(--border)); display: inline-flex; align-items: center; gap: 4px; }
.move-type-dot { display: none; }
.compare-move .move-type-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--move-type, var(--border)); margin-right: 6px; }
.move-cat { font-size: 14px; color: var(--move-type, var(--text-muted)); }
.move-pin { font-size: 13px; color: var(--accent-text); }
.weight-input { width: 84px; padding: 4px 6px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-input, var(--bg-card)); color: var(--text-primary); font-size: var(--fs-sm); }
.move-options { border: 1px dashed var(--border); border-radius: var(--radius); padding: 10px; }
.adv-block { border-top: 1px solid var(--border); padding-top: 10px; margin-top: 4px; }
.adv-block > summary { cursor: pointer; font-size: var(--fs-xs); font-weight: 700; color: var(--text-secondary); margin-bottom: 10px; }
.hp-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.recommend-box { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; background: var(--surface-2, transparent); }
.recommend-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.recommend-title { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-size: var(--fs-sm); }
.recommend-title .material-symbols-rounded { font-size: 18px; color: var(--accent); }
.recommend-hint { margin: 2px 0 8px; }
.recommend-team-toggle { display: inline-flex; align-items: center; gap: 6px; margin: 0 0 8px; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
.recommend-team-toggle input { accent-color: var(--accent); width: 16px; height: 16px; }
.recommend-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.recommend-item {
  width: 100%; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 2px 8px;
  padding: 6px 10px; border: 1px solid var(--border); border-left: 3px solid var(--move-type, var(--border));
  border-radius: 8px; background: var(--surface, transparent); color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.recommend-item:hover { border-color: var(--accent); }
.recommend-item.active { border-color: var(--accent); background: var(--accent-soft); }
.recommend-rank { grid-row: span 2; font-weight: 800; color: var(--text-muted); min-width: 1.2em; text-align: center; }
.recommend-name { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; }
.recommend-pct { font-variant-numeric: tabular-nums; font-weight: 700; }
.recommend-ko { grid-column: 2 / span 2; font-size: var(--fs-xs, 12px); font-weight: 600; }
.recommend-ko.ko-sure { color: var(--side-enemy); }
.recommend-ko.ko-chance { color: #d97706; }
.recommend-ko.ko-none { color: var(--text-muted); }
.recommend-tags { grid-column: 2 / span 2; display: flex; flex-wrap: wrap; gap: 4px; }
.recommend-tag { font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-muted); }
.recommend-tag.major { border-color: #d97706; color: #b45309; }
.compare-card { margin-bottom: 16px; }
.compare-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.compare-head .side-title { margin: 0; border: none; padding: 0; }
.compare-scroll { overflow-x: auto; margin-top: 8px; }
.compare-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
.compare-table th, .compare-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); white-space: nowrap; }
.compare-table thead th { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 600; }
.compare-table tr.selected { background: var(--accent-soft); }
.compare-table td.ko-sure { color: var(--side-enemy); font-weight: 700; }
.compare-table td.ko-chance { color: #d97706; font-weight: 700; }
.compare-table td.ko-none { color: var(--text-muted); }
.compare-move { display: inline-flex; align-items: center; font-weight: 600; }
.icon-btn { border: none; background: none; color: var(--text-muted); cursor: pointer; padding: 2px; display: inline-flex; }
.icon-btn:hover { color: var(--text-primary); }
.icon-btn .material-symbols-rounded { font-size: 18px; }
.result-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.result-actions .toggle-chip { display: inline-flex; align-items: center; gap: 4px; }
.result-actions .material-symbols-rounded { font-size: 14px; }
.result-actions .toggle-chip:disabled { opacity: 0.5; cursor: not-allowed; }
.result-type { font-weight: 700; color: var(--accent-text); }
.cond-chips { list-style: none; display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0 0; padding: 0; }
.cond-chips li { font-size: var(--fs-2xs, 11px); padding: 2px 8px; border-radius: 999px; background: var(--bg-secondary, var(--accent-soft)); border: 1px solid var(--border); color: var(--text-secondary); }
.damage-bar-lost { position: absolute; top: 0; bottom: 0; background: repeating-linear-gradient(45deg, transparent 0 4px, rgba(127,127,127,0.25) 4px 8px); }
.per-hit { margin: 6px 0 0; }

#calc-atk { border-top: 3px solid var(--side-enemy-solid); }
#calc-def { border-top: 3px solid var(--side-ally-solid); }
.calc-jumps { display: none; }
.team-collapse-btn, .field-select, .field-search { min-height: var(--control-h); }
.result-sticky .dmg-range { font: italic 900 32px/1.2 var(--arena-numbers); }
@media(max-width: 1024px) {
  .calc-jumps {
    display: flex; position: sticky; top: 64px; z-index: 15;
    background: var(--bg-primary); padding-block: 6px; margin-bottom: 8px;
  }
  .calc-jumps :deep(button) { flex: 1; padding-inline: 4px; }
  .damage-calc-page .side-card[id] { scroll-margin-top: 136px; }
  .field-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 238px), 1fr)); }
  .toggle-chips .toggle-chip, .move-chip, .field-card-head .toggle-chip { min-height: 40px; }
  .side-card .toggle-chips { gap: 6px; }
}
@media(max-width: 768px) {
  .calc-jumps { top: 56px; }
  .team-import-card .team-import-hint { overflow-wrap: anywhere; }
  .result-sticky .dmg-range { font-size: 26px; }
}
@media(max-width: 560px) {
  .calc-jumps :deep(.material-symbols-rounded) { display: none; }
}
</style>
