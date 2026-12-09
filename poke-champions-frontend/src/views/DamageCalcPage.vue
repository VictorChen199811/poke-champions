<script setup>
import AsyncState from '../components/ui/AsyncState.vue'
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { findPokemonByApiName, queryString } from '../utils/pokemonHandoff'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { sortMoves } from '../utils/moveSort'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { getDefenseMultipliers, useTeamStore } from '../composables/useTeamStore'
import { useAuth } from '../composables/useAuth'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { normalizeSearchKeyword, includesNormalized } from '../utils/searchNormalize'
import {
  calculateDamage, koChance, formatKoPercent, isStatusLikeMove, applyTypeChangeAbility, findAtkAbility,
  stealthRockDamage, SPECIAL_VS_DEFENSE_MOVES,
  ATK_ABILITIES, DEF_ABILITIES, TERRAINS, WEATHERS, SCREENS,
  ATK_ITEMS, DEF_ITEMS, STATUS_CONDITIONS, ATTACKER_STATUS_CONDITIONS,
} from '../utils/damageCalc'
import { getDamageCalcItemSpriteSlug } from '../utils/itemImage'
import { getItemCatalog } from '../utils/itemCatalog'
import { hasMoveFlags, isContactMove, hasSecondaryEffect, isSpreadMove } from '../data/moveFlags'
import ItemIcon from '../components/ItemIcon.vue'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'
import PokemonPicker from '../components/ui/PokemonPicker.vue'

const EV_PRESETS = [0, 4, 12, 20, 32]
const ATTACKER_EV_KEYS = ['attack', 'specialAttack']

const RANK_OPTIONS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]
const LAST_RESPECTS_BOOST_OPTIONS = [0, 1, 2]
const LAST_RESPECTS_MAX_POWER = 150
const WEATHER_BALL_TYPES = {
  sun: 'fire',
  rain: 'water',
  sand: 'rock',
  snow: 'ice',
}
const DEFENDER_STATUS_MOVE_POWER_MULTIPLIER = {
  hex: 2,
}
const TOTAL_EV = 66
const MAX_PER = 32

const { t, tm, rt } = useI18n()
const route = useRoute()
const { teamMembers } = useTeamStore()
const { isLoggedIn, waitForInit } = useAuth()
const BUILDER_SOURCE_KEY = '__builder__'

const loading = ref(true)
const allPokemon = ref([])
const learnableMoves = ref([])
const myTeams = ref([])
const myTeamsLoading = ref(false)
const myTeamsError = ref('')
const selectedImportSource = ref(BUILDER_SOURCE_KEY)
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
/** 攻守兩邊都保存四項性格加減，交換攻守時才能完整帶過去 */
function freshNatureBoost() {
  return { attack: 0, defense: 0, specialAttack: 0, specialDefense: 0 }
}

const attacker = reactive({
  pokemon: null, types: [],
  natureBoost: freshNatureBoost(),
  statPoints: freshStatPoints(),
  ability: null, item: null, rank: 0,
  /** 招式不在旗標表內時，硬爪（接觸類）、強行（追加效果）的套用條件由使用者確認 */
  abilityCondition: true,
  crit: false, status: null,
})

const defender = reactive({
  pokemon: null, types: [],
  natureBoost: freshNatureBoost(),
  statPoints: freshStatPoints(),
  ability: null, item: null, rank: 0,
  status: null,
})

/** 道具圖鑑（slug → 道具），用來顯示半減果的在地化名稱 */
const itemCatalogBySlug = ref(new Map())

/** 場地：對戰形式、天候、場地、雙方場上的狀態。冠軍賽以雙打為主，預設雙打。 */
function freshField() {
  return {
    format: 'doubles',
    weather: null,
    terrain: null,
    /** 攻擊方場上 */
    helpingHand: false,
    /** 防禦方場上 */
    screen: null,
    friendGuard: false,
    stealthRock: false,
    /** 全體技是否命中 2 個以上目標；選招時依招式自動設定 */
    spreadHitsMultiple: true,
  }
}
const field = reactive(freshField())
const isDoubles = computed(() => field.format === 'doubles')
function resetField() {
  Object.assign(field, freshField(), { format: field.format })
}

const selectedMove = ref(null)
const moveSearch = ref('')
const moveSortKey = ref('type')
const lastRespectsBoostCount = ref(0)
const pokePickerOpen = ref(false)
const pokePickerTarget = ref('attacker')

const baseForms = computed(() =>
  allPokemon.value.filter((p) => !p.mega && !p.isMega).sort(comparePokemonByFormId),
)

const selectedMoveIsPhysical = computed(() => {
  const m = selectedMove.value
  if (!m) return null
  return String(m.category || 'PHYSICAL').toUpperCase() === 'PHYSICAL'
})
const selectedMoveIsLastRespects = computed(() => isMove(selectedMove.value, 'last-respects'))
/** 物理招式，或精神衝擊這類「特殊招式打物防」 */
const selectedMoveUsesDefense = computed(() => {
  const m = selectedMove.value
  if (!m) return null
  return selectedMoveIsPhysical.value || SPECIAL_VS_DEFENSE_MOVES.includes(moveSlug(m))
})
/** 目前招式是否為全體技（只在雙打有意義） */
const selectedMoveIsSpread = computed(() => !!selectedMove.value && isSpreadMove(moveSlug(selectedMove.value)))
const spreadApplies = computed(() => isDoubles.value && selectedMoveIsSpread.value && field.spreadHitsMultiple)
const attackerAbilityCondition = computed(() => findAtkAbility(attacker.ability)?.condition || null)
/**
 * 硬爪、強行的套用條件：招式在旗標表內時自動判斷（auto），否則由使用者切換。
 * @returns {null | { auto: boolean, met: boolean }}
 */
const abilityConditionState = computed(() => {
  const cond = attackerAbilityCondition.value
  const m = selectedMove.value
  if (!cond || !m) return null
  const slug = moveSlug(m)
  if (!hasMoveFlags(slug)) return { auto: false, met: attacker.abilityCondition }
  return { auto: true, met: cond === 'contact' ? isContactMove(slug) : hasSecondaryEffect(slug) }
})

const activeDefKey = computed(() => {
  if (selectedMoveUsesDefense.value === null) return 'defense'
  return selectedMoveUsesDefense.value ? 'defense' : 'specialDefense'
})

const defenderEvKeys = computed(() => ['hp', activeDefKey.value])
const importSourceOptions = computed(() => [
  { value: BUILDER_SOURCE_KEY, label: t('damageCalc.sourceBuilder') },
  ...myTeams.value.map((team) => ({
    value: team.shareCode,
    label: team.title || team.shareCode,
  })),
])
const selectedImportSourceLabel = computed(
  () => importSourceOptions.value.find((x) => x.value === selectedImportSource.value)?.label || '',
)
const activeImportMembers = computed(() =>
  selectedImportSource.value === BUILDER_SOURCE_KEY ? teamMembers : selectedSavedTeamMembers.value,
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
  list = list.filter((m) => !isStatusLikeMove(m))
  const dir = moveSortKey.value === 'power' ? 'desc' : 'asc'
  return sortMoves(list, moveSortKey.value, dir)
})

watch(
  () => attacker.pokemon?.apiName,
  async (apiName) => {
    learnableMoves.value = []
    selectedMove.value = null
    moveSearch.value = ''
    if (!apiName) return
    try {
      const { data } = await pokemonRosterApi.getPokemonMoves(apiName)
      learnableMoves.value = Array.isArray(data) ? data : []
    } catch { learnableMoves.value = [] }
  },
  { immediate: true },
)

watch(selectedMove, (move) => {
  if (!isMove(move, 'last-respects')) lastRespectsBoostCount.value = 0
  attacker.abilityCondition = true
  field.spreadHitsMultiple = true
})

function normalizeTypesFromPokemon(p) {
  if (!p) return []
  if (Array.isArray(p.types) && p.types.length && typeof p.types[0] === 'string')
    return p.types.map((x) => String(x).toLowerCase()).filter(Boolean)
  const info = p.typesInfo
  if (Array.isArray(info))
    return info.map((x) => (typeof x === 'string' ? x : x?.type?.name || x?.name || ''))
      .map((x) => String(x).toLowerCase()).filter(Boolean)
  return []
}

async function applyPokemon(side, p) {
  const box = side === 'attacker' ? attacker : defender
  box.pokemon = p
  box.types = normalizeTypesFromPokemon(p)
  if (!box.types.length && p?.apiName) {
    try {
      const { data } = await pokemonRosterApi.getPokemonTypes(p.apiName)
      const info = data?.typesInfo || data?.types || (Array.isArray(data) ? data : null)
      if (Array.isArray(info) && info.length)
        box.types = info.map((x) => (typeof x === 'string' ? x : x?.type?.name || x?.name || ''))
          .map((x) => String(x).toLowerCase()).filter(Boolean)
    } catch { /* ignore */ }
  }
  if (side === 'attacker') selectedMove.value = null
}

function openPokePicker(target) {
  pokePickerTarget.value = target
  pokePickerOpen.value = true
}
function closePokePicker() { pokePickerOpen.value = false }

async function pickPokemon(p) {
  await applyPokemon(pokePickerTarget.value, p)
  closePokePicker()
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
  box.pokemon = null
  box.types = []
  box.statPoints = freshStatPoints()
  box.ability = null
  box.item = null
  box.rank = 0
  box.natureBoost = freshNatureBoost()
  if (side === 'attacker') {
    box.abilityCondition = true
    box.crit = false; box.status = null
    selectedMove.value = null
  } else {
    box.status = null
  }
}

/** 交換攻守：寶可夢連同能力點數、性格、能力等級、狀態一起交換；
 *  特性與道具兩邊的選項不同，只有另一邊也有的才保留。
 *  場地類設定（天候、場地、壁）不動；招式因可學招式不同而清空。 */
function swapSides() {
  const keep = (list, id) => (id && list.some((x) => x.id === id) ? id : null)
  const a = {
    pokemon: attacker.pokemon, types: [...attacker.types],
    statPoints: { ...attacker.statPoints }, natureBoost: { ...attacker.natureBoost },
    ability: attacker.ability, item: attacker.item, rank: attacker.rank, status: attacker.status,
  }
  const d = {
    pokemon: defender.pokemon, types: [...defender.types],
    statPoints: { ...defender.statPoints }, natureBoost: { ...defender.natureBoost },
    ability: defender.ability, item: defender.item, rank: defender.rank, status: defender.status,
  }
  Object.assign(attacker, {
    pokemon: d.pokemon, types: d.types, statPoints: d.statPoints, natureBoost: d.natureBoost,
    ability: keep(ATK_ABILITIES, d.ability), item: keep(ATK_ITEMS, d.item), rank: d.rank,
    status: keep(ATTACKER_STATUS_CONDITIONS, d.status),
  })
  Object.assign(defender, {
    pokemon: a.pokemon, types: a.types, statPoints: a.statPoints, natureBoost: a.natureBoost,
    ability: keep(DEF_ABILITIES, a.ability), item: keep(DEF_ITEMS, a.item), rank: a.rank,
    status: a.status,
  })
  selectedMove.value = null
}

function cycleNatureBoost(side, key) {
  const box = side === 'attacker' ? attacker : defender
  const cur = box.natureBoost[key] || 0
  if (cur === 0) box.natureBoost[key] = 1
  else if (cur === 1) box.natureBoost[key] = -1
  else box.natureBoost[key] = 0
}

function natureMultiplier(side, key) {
  const box = side === 'attacker' ? attacker : defender
  const v = box.natureBoost[key] || 0
  if (v === 1) return 1.1
  if (v === -1) return 0.9
  return 1
}

function natureMulText(natureVal) {
  const v = natureVal || 0
  if (v === 1) return t('damageCalc.natureMultUp')
  if (v === -1) return t('damageCalc.natureMultDown')
  return t('damageCalc.natureMultNeutral')
}

function computeStat(pokemon, key, statPoints, side) {
  if (!pokemon) return 0
  const base = Number(pokemon[key] ?? 0)
  if (key === 'hp') return base + 75 + (statPoints.hp || 0)
  return Math.floor((base + 20 + (statPoints[key] || 0)) * natureMultiplier(side, key))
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

function slugFallbackName(slug) {
  return slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}
/** 道具選單文字：固定道具用 i18n；半減果、屬性強化道具用道具圖鑑的在地化名稱 */
function itemLabel(item) {
  if (item.label) return t('damageCalc.' + item.label)
  const hit = itemCatalogBySlug.value.get(item.id)
  const name = (hit && localizedName(hit)) || slugFallbackName(item.id)
  if (item.boostType) return t('damageCalc.typeBoostItem', { name, type: t('pokemon.types.' + item.boostType) })
  const type = t('pokemon.types.' + item.berryType)
  return item.berryType === 'normal'
    ? t('damageCalc.berryResistNormal', { name, type })
    : t('damageCalc.berryResist', { name, type })
}
async function loadItemCatalog() {
  try {
    const list = await getItemCatalog()
    itemCatalogBySlug.value = new Map(
      (Array.isArray(list) ? list : []).filter((x) => x?.name).map((x) => [String(x.name).toLowerCase(), x]),
    )
  } catch { /* 取不到圖鑑時用英文名稱 */ }
}

function toggleRadio(obj, field, value) { obj[field] = obj[field] === value ? null : value }

function pokeLabel(p) { return localizedName(p) || p.displayName || p.apiName }
function moveLabel(m) { return localizedName(m) || m.displayName || m.name || m.apiName }
function natureBoostValue(natureId, statKey) {
  const def = NATURE_DEFS[natureId]
  if (!def) return 0
  if (def.up === statKey) return 1
  if (def.down === statKey) return -1
  return 0
}
function cloneStatPoints(points) {
  return {
    hp: Number(points?.hp) || 0,
    attack: Number(points?.attack) || 0,
    defense: Number(points?.defense) || 0,
    specialAttack: Number(points?.specialAttack) || 0,
    specialDefense: Number(points?.specialDefense) || 0,
    speed: Number(points?.speed) || 0,
  }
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
    }
  })
}
async function loadSavedTeamSnapshot(shareCode) {
  if (!shareCode || shareCode === BUILDER_SOURCE_KEY) return
  selectedSavedTeamLoading.value = true
  selectedSavedTeamError.value = ''
  try {
    const cached = savedTeamSnapshotCache.get(shareCode)
    if (cached) {
      selectedSavedTeamMembers.value = cached
      return
    }
    const { data } = await teamShareApi.getByShareCode(shareCode)
    const members = normalizeImportedTeamMembers(data?.teamSnapshot)
    savedTeamSnapshotCache.set(shareCode, members)
    selectedSavedTeamMembers.value = members
  } catch (e) {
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
async function importFromTeamMember(side, member) {
  const pokemon = resolvePokemonFromTeamMember(member)
  if (!pokemon) return
  await applyPokemon(side, pokemon)

  const box = side === 'attacker' ? attacker : defender
  box.statPoints = cloneStatPoints(member?.statPoints)
  box.natureBoost = {
    attack: natureBoostValue(member?.nature, 'attack'),
    defense: natureBoostValue(member?.nature, 'defense'),
    specialAttack: natureBoostValue(member?.nature, 'specialAttack'),
    specialDefense: natureBoostValue(member?.nature, 'specialDefense'),
  }
}
function moveTypeName(m) {
  const tp = m.type
  if (!tp) return ''
  return typeof tp === 'string' ? tp.toLowerCase() : String(tp.name || '').toLowerCase()
}
function moveSlug(m) {
  return String(m?.name || m?.apiName || '').toLowerCase()
}
function isMove(m, slug) {
  return moveSlug(m) === slug
}
function effectiveMoveType(m, weather) {
  if (isMove(m, 'weather-ball') && WEATHER_BALL_TYPES[weather]) {
    return WEATHER_BALL_TYPES[weather]
  }
  return moveTypeName(m)
}
function effectiveMovePower(m, defenderStatus) {
  const basePower = Number(m?.power)
  if (!Number.isFinite(basePower) || basePower < 1) return basePower
  const slug = moveSlug(m)
  if (defenderStatus && DEFENDER_STATUS_MOVE_POWER_MULTIPLIER[slug]) {
    return basePower * DEFENDER_STATUS_MOVE_POWER_MULTIPLIER[slug]
  }
  if (isMove(m, 'last-respects')) {
    return Math.min(basePower * (1 + lastRespectsBoostCount.value), LAST_RESPECTS_MAX_POWER)
  }
  return basePower
}

const damagePreview = computed(() => {
  const m = selectedMove.value
  const ap = attacker.pokemon
  const dp = defender.pokemon
  if (!m || !ap || !dp || isStatusLikeMove(m)) return null
  const pw = effectiveMovePower(m, defender.status)
  if (!Number.isFinite(pw) || pw < 1) return null
  const cat = String(m.category || 'PHYSICAL').toUpperCase()
  const isPhysical = cat === 'PHYSICAL'
  const usesDefense = isPhysical || SPECIAL_VS_DEFENSE_MOVES.includes(moveSlug(m))
  const atkKey = isPhysical ? 'attack' : 'specialAttack'
  const defKey = usesDefense ? 'defense' : 'specialDefense'

  const rawA = computeStat(ap, atkKey, attacker.statPoints, 'attacker')
  const rawD = computeStat(dp, defKey, defender.statPoints, 'defender')
  const hp = computeStat(dp, 'hp', defender.statPoints, 'defender')
  const baseType = effectiveMoveType(m, field.weather)
  if (!baseType) return null
  const { type: moveType, ateBoost } = applyTypeChangeAbility(baseType, attacker.ability)

  const atkTypes = attacker.types.length ? attacker.types : normalizeTypesFromPokemon(ap)
  const defenderTypes = defender.types.length ? defender.types : normalizeTypesFromPokemon(dp)
  const multMap = getDefenseMultipliers(defenderTypes.length ? defenderTypes : ['normal'])
  const typeMult = multMap[moveType] ?? 1
  const isStab = attacker.ability === 'protean' || atkTypes.includes(moveType)

  const input = {
    level: 50,
    power: pw,
    attack: rawA,
    defense: rawD,
    moveType,
    moveSlug: moveSlug(m),
    typeMult,
    isStab,
    isPhysical,
    usesDefense,
    atkAbility: attacker.ability,
    abilityConditionMet: abilityConditionState.value ? abilityConditionState.value.met : true,
    ateBoost,
    defAbility: defender.ability,
    atkItem: attacker.item,
    defItem: defender.item,
    atkRank: attacker.rank,
    defRank: defender.rank,
    crit: attacker.crit,
    burned: attacker.status === 'burn',
    weather: field.weather,
    terrain: field.terrain,
    screen: field.screen,
    doubleScreen: isDoubles.value,
    spread: spreadApplies.value,
    helpingHand: isDoubles.value && field.helpingHand,
    friendGuard: isDoubles.value && field.friendGuard,
    // 隱形岩入場扣血後就不是滿 HP
    defenderFullHp: !field.stealthRock,
    // 飛行屬性或飄浮不在地面上，不受場地影響
    attackerGrounded: !atkTypes.includes('flying'),
    defenderGrounded: !defenderTypes.includes('flying') && defender.ability !== 'levitate',
    defenderTypes,
  }
  const result = calculateDamage(input)
  if (!result) return null

  const pctMin = hp > 0 ? Math.round((result.min / hp) * 1000) / 10 : 0
  const pctMax = hp > 0 ? Math.round((result.max / hp) * 1000) / 10 : 0

  let srDmg = null, srPct = null
  if (field.stealthRock && hp > 0) {
    srDmg = stealthRockDamage(hp, defenderTypes.length ? defenderTypes : ['normal'])
    srPct = Math.round((srDmg / hp) * 1000) / 10
  }

  // 擊倒判定：第二擊之後半減果已吃掉、多重鱗片已失效
  let ko = null
  if (!result.immune && hp > 0) {
    const laterChanges = result.berryActivated || (defender.ability === 'multiscale' && input.defenderFullHp)
    const later = laterChanges
      ? calculateDamage({
        ...input,
        defItem: result.berryActivated ? null : input.defItem,
        defAbility: defender.ability === 'multiscale' ? null : input.defAbility,
      })
      : result
    ko = koChance(result.rolls, later.rolls, hp - (srDmg || 0))
    if (ko) ko = { ...ko, afterStealthRock: !!srDmg, laterChanges }
  }

  return {
    ...result, hp, typeMult: result.immune ? 0 : typeMult, atkKey, defKey,
    pctMin, pctMax, srDmg, srPct, moveType, ko,
  }
})

const koText = computed(() => {
  const ko = damagePreview.value?.ko
  if (!ko) return null
  const sr = ko.afterStealthRock ? t('damageCalc.koAfterStealthRock') : ''
  if (ko.beyond) return { level: 'none', text: t('damageCalc.koBeyond', { n: ko.hits }) + sr }
  if (ko.chance >= 1) return { level: 'sure', text: t('damageCalc.koGuaranteed', { n: ko.hits }) + sr }
  return {
    level: 'chance',
    text: t('damageCalc.koChance', { n: ko.hits, pct: formatKoPercent(ko.chance) }) + sr,
  }
})

const damageBar = computed(() => {
  const preview = damagePreview.value
  if (!preview) return null

  const min = Math.max(0, Math.min(preview.pctMin, preview.pctMax))
  const max = Math.max(0, Math.max(preview.pctMin, preview.pctMax))
  const cappedMin = Math.min(100, min)
  const cappedMax = Math.min(100, max)

  return {
    min,
    max,
    left: cappedMin,
    width: Math.max(0, cappedMax - cappedMin),
    overflow: Math.max(0, Math.round((max - 100) * 10) / 10),
  }
})

watch(
  selectedImportSource,
  async (source) => {
    selectedSavedTeamError.value = ''
    if (source === BUILDER_SOURCE_KEY) return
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
    selectedImportSource.value = BUILDER_SOURCE_KEY
    selectedSavedTeamMembers.value = Array.from({ length: 6 }, () => null)
    selectedSavedTeamError.value = ''
  }
})

/** 工具互通：從圖鑑、環境統計或全站搜尋帶入攻擊方／防禦方（?attacker=、?defender=） */
async function applyHandoffFromQuery() {
  for (const side of ['attacker', 'defender']) {
    const p = findPokemonByApiName(allPokemon.value, queryString(route.query[side]))
    const box = side === 'attacker' ? attacker : defender
    if (p && box.pokemon?.apiName !== p.apiName) await applyPokemon(side, p)
  }
}

watch(
  () => [route.query.attacker, route.query.defender],
  () => { if (allPokemon.value.length) applyHandoffFromQuery() },
)

onMounted(async () => {
  loading.value = true
  try {
    loadItemCatalog()
    const pokRes = await pokemonRosterApi.getPokemonList()
    allPokemon.value = Array.isArray(pokRes.data) ? pokRes.data : []
    await applyHandoffFromQuery()
    await waitForInit()
    if (isLoggedIn.value) await fetchMyTeamsForImport()
  } catch (e) { console.error(e) }
  finally { loading.value = false }
})
</script>

<template>
  <div class="container damage-calc-page">
    <PageHeader icon="calculate" :title="t('damageCalc.title')" />

    <AsyncState v-if="loading" />

    <template v-else>
      <section class="team-import-card" :class="{ collapsed: teamImportCollapsed }">
        <div class="team-import-head">
          <h2 class="team-import-title">{{ t('damageCalc.importTeamTitle') }}</h2>
          <div class="team-import-tools">
            <div class="team-import-source">
              <label class="field-label">{{ t('damageCalc.importSourceLabel') }}</label>
              <div class="team-import-source-row">
                <select v-model="selectedImportSource" class="field-select team-source-select">
                  <option v-for="opt in importSourceOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <button
                  type="button"
                  class="team-collapse-btn"
                  :class="{ active: teamImportCollapsed }"
                  @click="teamImportCollapsed = !teamImportCollapsed"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">{{ teamImportCollapsed ? 'expand_more' : 'expand_less' }}</span>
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
        <p v-if="selectedImportSource !== BUILDER_SOURCE_KEY && selectedSavedTeamLoading" class="team-import-hint">
          {{ t('common.loading') }}
        </p>
        <p v-if="selectedImportSource !== BUILDER_SOURCE_KEY && selectedSavedTeamError" class="team-import-hint error">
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
      <section class="side-card field-card" :aria-label="t('damageCalc.fieldTitle')">
        <div class="field-card-head">
          <h2 class="side-title field">{{ t('damageCalc.fieldTitle') }}</h2>
          <div class="format-switch" role="group" :aria-label="t('damageCalc.formatTitle')">
            <button
              v-for="f in ['doubles', 'singles']"
              :key="f"
              type="button"
              class="toggle-chip"
              :class="{ active: field.format === f }"
              :aria-pressed="field.format === f"
              @click="field.format = f"
            >{{ t(f === 'doubles' ? 'damageCalc.formatDoubles' : 'damageCalc.formatSingles') }}</button>
          </div>
          <button type="button" class="linkish" @click="resetField">{{ t('damageCalc.resetField') }}</button>
        </div>
        <div class="field-grid">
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
              <button v-if="isDoubles" type="button" class="toggle-chip" :class="{ active: field.helpingHand }" :aria-pressed="field.helpingHand" @click="field.helpingHand = !field.helpingHand">{{ t('damageCalc.helpingHand') }}</button>
              <button
                v-if="isDoubles && selectedMoveIsSpread"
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
              <button v-for="sc in SCREENS" :key="sc.id" type="button" class="toggle-chip" :class="{ active: field.screen === sc.id }" :aria-pressed="field.screen === sc.id" @click="toggleRadio(field, 'screen', sc.id)">{{ t('damageCalc.' + sc.label) }}</button>
              <button v-if="isDoubles" type="button" class="toggle-chip" :class="{ active: field.friendGuard }" :aria-pressed="field.friendGuard" @click="field.friendGuard = !field.friendGuard">{{ t('damageCalc.friendGuard') }}</button>
              <button type="button" class="toggle-chip" :class="{ active: field.stealthRock }" :aria-pressed="field.stealthRock" @click="field.stealthRock = !field.stealthRock">{{ t('damageCalc.stealthRock') }}</button>
            </div>
            <p v-if="field.screen" class="hint-muted small">{{ t(isDoubles ? 'damageCalc.screenDoublesHint' : 'damageCalc.screenSinglesHint') }}</p>
          </div>
        </div>
      </section>

      <div class="calc-grid">
        <!-- ═══════════ 攻擊方 ═══════════ -->
        <section class="side-card">
          <h2 class="side-title atk">{{ t('damageCalc.attacker') }}</h2>

          <!-- 寶可夢 -->
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.selectPokemon') }}</label>
            <button v-if="!attacker.pokemon" type="button" class="btn-pick full" @click="openPokePicker('attacker')">
              <span class="material-symbols-rounded" aria-hidden="true">add_circle</span>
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
                  {{ pokeLabel(opt) }}{{ (opt.mega || opt.isMega) ? t('damageCalc.megaSuffix') : '' }}
                </option>
              </select>
            </div>

            <!-- 特性 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.atkAbilityTitle') }}</label>
              <select class="field-select" v-model="attacker.ability">
                <option :value="null">--</option>
                <option v-for="a in ATK_ABILITIES" :key="a.id" :value="a.id">{{ t('damageCalc.' + a.label) }}</option>
              </select>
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
            </div>

            <!-- 道具 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.itemTitle') }}</label>
              <div class="item-select-row">
                <ItemIcon v-if="attacker.item" :slug="getDamageCalcItemSpriteSlug(attacker.item)" :size="24" />
                <select class="field-select" v-model="attacker.item">
                  <option :value="null">--</option>
                  <option v-for="i in ATK_ITEMS" :key="i.id" :value="i.id">{{ itemLabel(i) }}</option>
                </select>
              </div>
            </div>

            <!-- EV -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.evPoints', { used: usedEV(attacker), total: TOTAL_EV }) }}</label>
              <p v-if="hiddenEV(attacker, ATTACKER_EV_KEYS) > 0" class="hint-muted small">{{ t('damageCalc.hiddenEvNote', { n: hiddenEV(attacker, ATTACKER_EV_KEYS) }) }}</p>
              <div class="stat-rows">
                <div v-for="key in ATTACKER_EV_KEYS" :key="'a-' + key" class="stat-row">
                  <span class="stat-label">{{ t('pokemon.stats.' + key) }}</span>
                  <button
                    type="button"
                    class="nature-arrow"
                    :class="{ up: attacker.natureBoost[key] === 1, down: attacker.natureBoost[key] === -1 }"
                    :title="t('damageCalc.natureBoostTitle')"
                    :aria-label="t('damageCalc.natureBoostAria', { stat: t('pokemon.stats.' + key) })"
                    @click="cycleNatureBoost('attacker', key)"
                  >
                    <span class="nature-chip">{{ t('damageCalc.natureShort') }}</span>
                    <span class="nature-ctrl-mul">{{ natureMulText(attacker.natureBoost[key]) }}</span>
                    <span v-if="attacker.natureBoost[key] === 1" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_up</span>
                    <span v-else-if="attacker.natureBoost[key] === -1" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_down</span>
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
                      :aria-label="t('damageCalc.evInputAria', { stat: t('pokemon.stats.' + key) })"
                      @input="onEvInput(attacker, key, $event)"
                      @blur="$event.target.value = attacker.statPoints[key]"
                    />
                  </div>
                  <span class="stat-val">{{ computeStat(attacker.pokemon, key, attacker.statPoints, 'attacker') }}</span>
                </div>
              </div>
            </div>

            <!-- Rank -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.rank') }}</label>
              <div class="rank-row">
                <span class="rank-edge">-6</span>
                <div class="rank-chips">
                  <button v-for="r in RANK_OPTIONS" :key="r" type="button" class="rank-chip" :class="{ active: attacker.rank === r, negative: r < 0, positive: r > 0 }" @click="attacker.rank = attacker.rank === r ? 0 : r">{{ r > 0 ? '+' + r : r }}</button>
                </div>
                <span class="rank-edge">+6</span>
              </div>
            </div>

            <!-- 招式 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.selectMove') }}</label>
              <p v-if="!learnableMoves.length" class="hint-muted small">{{ t('damageCalc.noLearnableMoves') }}</p>
              <template v-else>
                <div class="move-search-row">
                  <input v-model="moveSearch" type="search" class="field-search" :placeholder="t('common.search')" />
                  <select v-model="moveSortKey" class="move-sort-select">
                    <option value="power">{{ t('damageCalc.sortByPower') }}</option>
                    <option value="name">{{ t('damageCalc.sortByName') }}</option>
                    <option value="type">{{ t('damageCalc.sortByType') }}</option>
                  </select>
                </div>
                <div class="move-chips">
                  <button v-for="m in filteredMoves" :key="m.name" type="button" class="move-chip" :class="{ active: selectedMove?.name === m.name }" @click="selectedMove = m">
                    {{ moveLabel(m) }} <span class="move-pw">{{ m.power }}</span>
                  </button>
                </div>
              </template>
            </div>

            <!-- 特殊招式 -->
            <div v-if="selectedMoveIsLastRespects" class="field-block">
              <label class="field-label">{{ t('damageCalc.specialMoveTitle') }}</label>
              <p class="hint-muted small">{{ t('damageCalc.lastRespectsHint') }}</p>
              <div class="toggle-chips">
                <button
                  v-for="count in LAST_RESPECTS_BOOST_OPTIONS"
                  :key="count"
                  type="button"
                  class="toggle-chip"
                  :class="{ active: lastRespectsBoostCount === count }"
                  @click="lastRespectsBoostCount = count"
                >
                  {{ t('damageCalc.lastRespectsBoostCount', { count }) }}
                </button>
              </div>
            </div>

            <!-- 擊中要害 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.critTitle') }}</label>
              <div class="toggle-chips">
                <button type="button" class="toggle-chip" :class="{ active: attacker.crit }" @click="attacker.crit = !attacker.crit">{{ t('damageCalc.crit') }}</button>
              </div>
            </div>

            <!-- 狀態異常 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.statusTitle') }}</label>
              <div class="toggle-chips">
                <button type="button" class="toggle-chip" :class="{ active: !attacker.status }" @click="attacker.status = null">{{ t('damageCalc.statusNone') }}</button>
                <button v-for="s in ATTACKER_STATUS_CONDITIONS" :key="s.id" type="button" class="toggle-chip" :class="{ active: attacker.status === s.id }" @click="toggleRadio(attacker, 'status', s.id)">{{ t('damageCalc.' + s.label) }}</button>
              </div>
            </div>
          </template>
        </section>

        <!-- ═══════════ ⇄ 交換按鈕 ═══════════ -->
        <div class="swap-col">
          <button type="button" class="btn-swap" :aria-label="t('damageCalc.swap')" @click="swapSides">⇄</button>
        </div>

        <!-- ═══════════ 防禦方 ═══════════ -->
        <section class="side-card">
          <h2 class="side-title def">{{ t('damageCalc.defender') }}</h2>

          <!-- 寶可夢 -->
          <div class="field-block">
            <label class="field-label">{{ t('damageCalc.selectPokemon') }}</label>
            <button v-if="!defender.pokemon" type="button" class="btn-pick full" @click="openPokePicker('defender')">
              <span class="material-symbols-rounded" aria-hidden="true">add_circle</span>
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
                  {{ pokeLabel(opt) }}{{ (opt.mega || opt.isMega) ? t('damageCalc.megaSuffix') : '' }}
                </option>
              </select>
            </div>

            <!-- 特性 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.defAbilityTitle') }}</label>
              <select class="field-select" v-model="defender.ability">
                <option :value="null">--</option>
                <option v-for="a in DEF_ABILITIES" :key="a.id" :value="a.id">{{ t('damageCalc.' + a.label) }}</option>
              </select>
            </div>

            <!-- 道具 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.itemTitle') }}</label>
              <div class="item-select-row">
                <ItemIcon v-if="defender.item" :slug="getDamageCalcItemSpriteSlug(defender.item)" :size="24" />
                <select class="field-select" v-model="defender.item">
                  <option :value="null">--</option>
                  <option v-for="i in DEF_ITEMS" :key="i.id" :value="i.id">{{ itemLabel(i) }}</option>
                </select>
              </div>
            </div>

            <!-- EV -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.evPoints', { used: usedEV(defender), total: TOTAL_EV }) }}</label>
              <p v-if="hiddenEV(defender, defenderEvKeys) > 0" class="hint-muted small">{{ t('damageCalc.hiddenEvNote', { n: hiddenEV(defender, defenderEvKeys) }) }}</p>
              <p class="hint-muted small def-ev-hint">{{ t('damageCalc.defEvHint', { stat: t('pokemon.stats.' + activeDefKey) }) }}</p>
              <div class="stat-rows">
                <div v-for="key in defenderEvKeys" :key="'d-' + key" class="stat-row">
                  <span class="stat-label">{{ t('pokemon.stats.' + key) }}</span>
                  <template v-if="key !== 'hp'">
                    <button
                      type="button"
                      class="nature-arrow"
                      :class="{ up: defender.natureBoost[key] === 1, down: defender.natureBoost[key] === -1 }"
                      :title="t('damageCalc.natureBoostTitle')"
                      :aria-label="t('damageCalc.natureBoostAria', { stat: t('pokemon.stats.' + key) })"
                      @click="cycleNatureBoost('defender', key)"
                    >
                      <span class="nature-chip">{{ t('damageCalc.natureShort') }}</span>
                      <span class="nature-ctrl-mul">{{ natureMulText(defender.natureBoost[key]) }}</span>
                      <span v-if="defender.natureBoost[key] === 1" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_up</span>
                      <span v-else-if="defender.natureBoost[key] === -1" class="material-symbols-rounded nature-ctrl-ico" aria-hidden="true">trending_down</span>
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
                      :aria-label="t('damageCalc.evInputAria', { stat: t('pokemon.stats.' + key) })"
                      @input="onEvInput(defender, key, $event)"
                      @blur="$event.target.value = defender.statPoints[key]"
                    />
                  </div>
                  <span class="stat-val">{{ computeStat(defender.pokemon, key, defender.statPoints, 'defender') }}</span>
                </div>
              </div>
            </div>

            <!-- Rank -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.rank') }}</label>
              <div class="rank-row">
                <span class="rank-edge">-6</span>
                <div class="rank-chips">
                  <button v-for="r in RANK_OPTIONS" :key="r" type="button" class="rank-chip" :class="{ active: defender.rank === r, negative: r < 0, positive: r > 0 }" @click="defender.rank = defender.rank === r ? 0 : r">{{ r > 0 ? '+' + r : r }}</button>
                </div>
                <span class="rank-edge">+6</span>
              </div>
            </div>

            <!-- 狀態異常 -->
            <div class="field-block">
              <label class="field-label">{{ t('damageCalc.statusTitle') }}</label>
              <div class="toggle-chips">
                <button type="button" class="toggle-chip" :class="{ active: !defender.status }" @click="defender.status = null">{{ t('damageCalc.statusNone') }}</button>
                <button v-for="s in STATUS_CONDITIONS" :key="'def-' + s.id" type="button" class="toggle-chip" :class="{ active: defender.status === s.id }" @click="toggleRadio(defender, 'status', s.id)">{{ t('damageCalc.' + s.label) }}</button>
              </div>
            </div>
          </template>
        </section>
      </div>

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
    <div class="result-sticky">
      <section v-if="damagePreview && damagePreview.immune" class="result-card result-immune" aria-live="polite">
        <div class="result-top">
          <div class="result-left">
            <h2>{{ t('damageCalc.resultTitle') }}</h2>
            <p class="result-move">{{ moveLabel(selectedMove) }} · {{ t('damageCalc.levelTag', { level: 50 }) }}</p>
          </div>
          <div class="result-center">
            <span class="dmg-range">0</span>
            <span class="dmg-label">{{ t('damageCalc.immuneResult', { type: t('pokemon.types.' + damagePreview.moveType) }) }}</span>
          </div>
        </div>
      </section>
      <section v-else-if="damagePreview" class="result-card">
        <div class="result-top">
          <div class="result-left">
            <h2>{{ t('damageCalc.resultTitle') }}</h2>
            <p class="result-move">{{ moveLabel(selectedMove) }} · {{ t('damageCalc.levelTag', { level: 50 }) }}</p>
          </div>
          <div class="result-center">
            <span class="dmg-range">{{ damagePreview.min }} — {{ damagePreview.max }}</span>
            <span class="dmg-label">{{ t('damageCalc.damageRange') }}</span>
            <span v-if="koText" class="ko-text" :class="'ko-' + koText.level">{{ koText.text }}</span>
          </div>
          <div class="result-right">
            <div v-if="damageBar" class="damage-bar-wrap">
              <div class="damage-bar-top">
                <span class="result-hp">{{ t('damageCalc.hpPercent', { min: damagePreview.pctMin, max: damagePreview.pctMax }) }}</span>
                <span v-if="damageBar.overflow > 0" class="damage-bar-overflow">{{ t('damageCalc.overflowPct', { pct: damageBar.overflow }) }}</span>
              </div>
              <div class="damage-bar-track" :aria-label="t('damageCalc.hpPercent', { min: damageBar.min, max: damageBar.max })">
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
            <span v-else class="result-hp">{{ t('damageCalc.hpPercent', { min: damagePreview.pctMin, max: damagePreview.pctMax }) }}</span>
          </div>
        </div>
        <div v-if="damagePreview.srDmg != null" class="sr-result">
          <span class="material-symbols-rounded sr-icon" aria-hidden="true">landscape</span>
          <span>{{ t('damageCalc.srResult', { dmg: damagePreview.srDmg, pct: damagePreview.srPct }) }}</span>
        </div>
        <dl class="result-meta">
          <div><dt>{{ t('damageCalc.metaStab') }}</dt><dd>×{{ damagePreview.stab }}</dd></div>
          <div><dt>{{ t('damageCalc.metaType') }}</dt><dd>×{{ damagePreview.typeMult }}</dd></div>
          <div v-if="damagePreview.screenApplied"><dt>{{ t('damageCalc.metaScreen') }}</dt><dd>×{{ isDoubles ? '2/3' : '0.5' }}</dd></div>
          <div v-if="spreadApplies"><dt>{{ t('damageCalc.metaSpread') }}</dt><dd>×0.75</dd></div>
          <div v-if="isDoubles && field.helpingHand"><dt>{{ t('damageCalc.metaHelpingHand') }}</dt><dd>×1.5</dd></div>
          <div v-if="isDoubles && field.friendGuard"><dt>{{ t('damageCalc.metaFriendGuard') }}</dt><dd>×0.75</dd></div>
          <div v-if="damagePreview.typeBoostActivated"><dt>{{ t('damageCalc.metaTypeBoost') }}</dt><dd>×1.2</dd></div>
          <div v-if="damagePreview.berryActivated"><dt>{{ t('damageCalc.metaBerry') }}</dt><dd>×{{ defender.ability === 'ripen' ? 0.25 : 0.5 }}</dd></div>
          <div><dt>{{ t('damageCalc.metaPower') }}</dt><dd>{{ damagePreview.power }}</dd></div>
          <div><dt>{{ t('damageCalc.metaAtk') }}</dt><dd>{{ damagePreview.A }}</dd></div>
          <div><dt>{{ t('damageCalc.metaDef') }}</dt><dd>{{ damagePreview.D }}</dd></div>
          <div><dt>{{ t('damageCalc.metaHp') }}</dt><dd>{{ damagePreview.hp }}</dd></div>
        </dl>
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
.damage-calc-page { padding-bottom: 200px; }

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
  grid-template-columns: 1fr auto 1fr;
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
  .calc-grid { grid-template-columns: 1fr; }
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
.format-switch { display: flex; gap: 5px; }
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

.item-select-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.move-search-row {
  display: flex; gap: 8px; margin-bottom: 8px; align-items: center;
}
.field-search {
  flex: 1; padding: 7px 10px; border-radius: var(--radius-sm);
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
</style>
