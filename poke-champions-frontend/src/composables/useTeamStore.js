import { reactive, ref, toRaw, watch } from 'vue'
import { getNatureMultiplier, NATURE_DEFS } from '../constants/pokemonNatures'
import { localizedName } from '../utils/localizedName'
import { trackEvent } from '../utils/analytics'

// ═══════════════════════════════════════════════════
//  常數
// ═══════════════════════════════════════════════════
const STORAGE_KEY = 'poke-champions-team'

export const ALL_TYPES = [
  'normal','fire','water','electric','grass','ice',
  'fighting','poison','ground','flying','psychic','bug',
  'rock','ghost','dragon','dark','steel','fairy',
]

export const TYPE_ZH = {
  normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',
  fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',
  rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精',
}

export const STAT_KEYS = ['hp','attack','defense','specialAttack','specialDefense','speed']
export const STAT_LABELS = { hp:'HP', attack:'攻擊', defense:'防禦', specialAttack:'特攻', specialDefense:'特防', speed:'速度' }
// 值是 CSS 變數（定義在 style.css，淺色主題有較深的版本），只能用在 style 綁定
export const STAT_COLORS = { hp:'var(--stat-hp)', attack:'var(--stat-attack)', defense:'var(--stat-defense)', specialAttack:'var(--stat-special-attack)', specialDefense:'var(--stat-special-defense)', speed:'var(--stat-speed)' }
export const TOTAL_EV = 66
export const MAX_PER = 32
export const CATEGORY_LABELS = { PHYSICAL: '物理', SPECIAL: '特殊', STATUS: '變化' }

// ═══════════════════════════════════════════════════
//  屬性相剋表
// ═══════════════════════════════════════════════════
const EFF = buildEffectivenessTable()

function buildEffectivenessTable() {
  const t = {}
  ALL_TYPES.forEach(a => { t[a] = {}; ALL_TYPES.forEach(d => { t[a][d] = 1 }) })
  const data = {
    normal:   { rock:0.5, ghost:0, steel:0.5 },
    fire:     { fire:0.5, water:0.5, grass:2, ice:2, bug:2, rock:0.5, dragon:0.5, steel:2 },
    water:    { fire:2, water:0.5, grass:0.5, ground:2, rock:2, dragon:0.5 },
    electric: { water:2, electric:0.5, grass:0.5, ground:0, flying:2, dragon:0.5 },
    grass:    { fire:0.5, water:2, grass:0.5, poison:0.5, ground:2, flying:0.5, bug:0.5, rock:2, dragon:0.5, steel:0.5 },
    ice:      { fire:0.5, water:0.5, grass:2, ice:0.5, ground:2, flying:2, dragon:2, steel:0.5 },
    fighting: { normal:2, ice:2, poison:0.5, flying:0.5, psychic:0.5, bug:0.5, rock:2, ghost:0, dark:2, steel:2, fairy:0.5 },
    poison:   { grass:2, poison:0.5, ground:0.5, rock:0.5, ghost:0.5, steel:0, fairy:2 },
    ground:   { fire:2, electric:2, grass:0.5, poison:2, flying:0, bug:0.5, rock:2, steel:2 },
    flying:   { electric:0.5, grass:2, fighting:2, bug:2, rock:0.5, steel:0.5 },
    psychic:  { fighting:2, poison:2, psychic:0.5, dark:0, steel:0.5 },
    bug:      { fire:0.5, grass:2, fighting:0.5, poison:0.5, flying:0.5, psychic:2, ghost:0.5, dark:2, steel:0.5, fairy:0.5 },
    rock:     { fire:2, ice:2, fighting:0.5, ground:0.5, flying:2, bug:2, steel:0.5 },
    ghost:    { normal:0, psychic:2, ghost:2, dark:0.5 },
    dragon:   { dragon:2, steel:0.5, fairy:0 },
    dark:     { fighting:0.5, psychic:2, ghost:2, dark:0.5, fairy:0.5 },
    steel:    { fire:0.5, water:0.5, electric:0.5, ice:2, rock:2, steel:0.5, fairy:2 },
    fairy:    { fire:0.5, poison:0.5, fighting:2, dragon:2, dark:2, steel:0.5 },
  }
  for (const [atk, map] of Object.entries(data)) {
    for (const [def, mult] of Object.entries(map)) {
      t[atk][def] = mult
    }
  }
  return t
}

/** 攻擊屬性 atkType 對防禦屬性 defType 的倍率 */
export function getAttackEffectiveness(atkType, defType) {
  return EFF[atkType]?.[defType] ?? 1
}

export function getDefenseMultipliers(types) {
  const result = {}
  ALL_TYPES.forEach(atk => {
    let mult = 1
    types.forEach(def => { mult *= (EFF[atk]?.[def] ?? 1) })
    result[atk] = mult
  })
  return result
}

/**
 * 依防守屬性組合（1～2 個英文名）分類各攻擊屬性的防禦倍率結果，與後端 TypeMatchupService 分桶規則一致。
 * @param {string[]} defTypes 例如 ['fire'] 或 ['fire','flying']
 * @returns {Record<string, { type: string }[]> | null}
 */
export function getDefenseMatchupByTypes(defTypes) {
  const normalized = (defTypes || []).map((x) => String(x).toLowerCase()).filter(Boolean)
  if (!normalized.length) return null
  const multMap = getDefenseMultipliers(normalized)
  const immunities = []
  const quadWeaknesses = []
  const weaknesses = []
  const neutral = []
  const resistances = []
  const quadResistances = []
  for (const atk of ALL_TYPES) {
    const mult = multMap[atk]
    const item = { type: atk }
    if (mult === 0) immunities.push(item)
    else if (mult >= 4) quadWeaknesses.push(item)
    else if (mult >= 2) weaknesses.push(item)
    else if (mult <= 0.25) quadResistances.push(item)
    else if (mult < 1) resistances.push(item)
    else neutral.push(item)
  }
  return { immunities, quadWeaknesses, weaknesses, neutral, resistances, quadResistances }
}

/**
 * 攻擊方視角：所選招式屬性（1 個以上）對每個單一防禦屬性的最佳倍率，依倍率分桶。
 * @param {string[]} atkTypes 例如 ['fire'] 或 ['fire','ground']
 * @returns {{ superEffective: {type:string}[], neutral: {type:string}[], resisted: {type:string}[], noEffect: {type:string}[] } | null}
 */
export function getAttackCoverageByTypes(atkTypes) {
  const normalized = (atkTypes || []).map((x) => String(x).toLowerCase()).filter((x) => EFF[x])
  if (!normalized.length) return null
  const out = { superEffective: [], neutral: [], resisted: [], noEffect: [] }
  for (const def of ALL_TYPES) {
    const best = Math.max(...normalized.map((atk) => EFF[atk][def]))
    const item = { type: def }
    if (best >= 2) out.superEffective.push(item)
    else if (best === 0) out.noEffect.push(item)
    else if (best < 1) out.resisted.push(item)
    else out.neutral.push(item)
  }
  return out
}

// ═══════════════════════════════════════════════════
//  能力值計算
// ═══════════════════════════════════════════════════
export function calcStat(pokemon, key, pts, nature) {
  if (!pokemon) return 0
  const base = Number(pokemon[key] ?? 0)
  if (key === 'hp') return base + 75 + (pts.hp || 0)
  return Math.floor((base + 20 + (pts[key] || 0)) * getNatureMultiplier(nature, key))
}

// ═══════════════════════════════════════════════════
//  單例隊伍狀態（含 localStorage 持久化）
// ═══════════════════════════════════════════════════
function emptyMember() {
  return {
    pokemon: null,
    types: [],
    ability: null,
    baseAbility: null,
    _availableAbilities: [],
    statPoints: { hp:0, attack:0, defense:0, specialAttack:0, specialDefense:0, speed:0 },
    nature: 'serious',
    moves: [null, null, null, null],
    heldItem: null,
    _learnableMoves: [],
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length !== 6) return null
    return parsed.map(m => ({
      ...emptyMember(),
      ...m,
      moves: Array.isArray(m.moves) ? m.moves.slice(0, 4) : [null, null, null, null],
      _learnableMoves: [],
      _availableAbilities: [],
    }))
  } catch {
    return null
  }
}

function serializeForStorage(members) {
  return members.map(m => ({
    pokemon: m.pokemon,
    types: m.types,
    ability: m.ability,
    baseAbility: m.baseAbility,
    statPoints: { ...m.statPoints },
    nature: m.nature,
    moves: [...m.moves],
    heldItem: m.heldItem,
  }))
}

const saved = loadFromStorage()
const teamMembers = reactive(saved || Array.from({ length: 6 }, emptyMember))

// 存檔狀態：'saved' | 'saving' | 'error'，讓畫面能顯示「已自動儲存」
const saveStatus = ref('saved')

let saveTimer = null
watch(teamMembers, () => {
  clearTimeout(saveTimer)
  saveStatus.value = 'saving'
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeForStorage(teamMembers)))
      saveStatus.value = 'saved'
    } catch (e) {
      // 無痕模式或儲存空間已滿
      saveStatus.value = 'error'
      console.error('隊伍儲存失敗', e)
    }
  }, 300)
}, { deep: true })

// GA4 team_create：組隊建構器從空隊變成有成員時算開始一支新隊伍。
// 進站時從 localStorage 還原的隊伍不算（那不是變動）。來源預設 manual，匯入前用 markTeamSource 標記。
let nextTeamSource = 'manual'
export function markTeamSource(method) {
  nextTeamSource = method
}
watch(
  () => teamMembers.filter((m) => m.pokemon).length,
  (count, previous) => {
    if (previous === 0 && count > 0) trackEvent('team_create', { method: nextTeamSource })
    nextTeamSource = 'manual'
  },
)

function deepClone(value) {
  try {
    return structuredClone(toRaw(value))
  } catch {
    // 若巢狀資料裡混入 Proxy，structuredClone 會失敗；資料皆來自 JSON，可安全退回 JSON 複製
    return JSON.parse(JSON.stringify(value))
  }
}

/** 深拷貝單一成員（含未序列化的招式／特性清單），供「復原」使用 */
function snapshotMember(member) {
  return deepClone(member)
}

export function useTeamStore() {
  function clearSlot(idx) {
    Object.assign(teamMembers[idx], emptyMember())
  }

  function pokemonDisplayName(p) {
    if (!p) return ''
    return localizedName(p) || p.apiName
  }

  async function refreshMemberData(allPokemon) {
    if (!allPokemon?.length) return
    const byApi = Object.fromEntries(allPokemon.map(p => [p.apiName, p]))
    for (const member of teamMembers) {
      if (!member.pokemon) continue
      const fresh = byApi[member.pokemon.apiName]
      if (fresh) Object.assign(member.pokemon, fresh)
    }
  }

  function restoreSlot(idx, snapshot) {
    Object.assign(teamMembers[idx], emptyMember(), deepClone(snapshot))
  }

  return {
    teamMembers,
    clearSlot,
    restoreSlot,
    snapshotMember,
    saveStatus,
    pokemonDisplayName,
    emptyMember,
    refreshMemberData,
  }
}
