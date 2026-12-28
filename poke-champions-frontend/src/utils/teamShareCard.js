/**
 * 隊伍分享卡片的資料整理。兩種版型的繪圖在 drawTeamShareCard.js。
 */
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { defenseMultipliers, isMegaPokemon, matchingMegaStone } from './battleRules'

export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 675
export const CARD_SLOTS = 6
export const CARD_STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']

/**
 * 匯出的圖片使用固定配色，不跟隨網站深淺主題。
 * 底色取自 style.css 的屬性徽章，文字色維持 4.5:1 以上。
 */
export const TYPE_COLORS = Object.freeze({
  normal: { bg: '#9da0aa', fg: '#1a1a1a' },
  fire: { bg: '#ff9741', fg: '#1a1a1a' },
  water: { bg: '#2f6fb5', fg: '#ffffff' },
  electric: { bg: '#fcd000', fg: '#1a1a1a' },
  grass: { bg: '#62bc5a', fg: '#1a1a1a' },
  ice: { bg: '#74cec0', fg: '#1a1a1a' },
  fighting: { bg: '#cf406b', fg: '#ffffff' },
  poison: { bg: '#8a4aa8', fg: '#ffffff' },
  ground: { bg: '#a8531f', fg: '#ffffff' },
  flying: { bg: '#8fa8de', fg: '#1a1a1a' },
  psychic: { bg: '#fa7179', fg: '#1a1a1a' },
  bug: { bg: '#91c12f', fg: '#1a1a1a' },
  rock: { bg: '#c5b78c', fg: '#1a1a1a' },
  ghost: { bg: '#5269ad', fg: '#ffffff' },
  dragon: { bg: '#0b6dc3', fg: '#ffffff' },
  dark: { bg: '#5a5465', fg: '#ffffff' },
  steel: { bg: '#3d7184', fg: '#ffffff' },
  fairy: { bg: '#ec8fe6', fg: '#1a1a1a' },
})

const TYPE_ORDER = Object.keys(TYPE_COLORS)
const UNKNOWN_TYPE_COLOR = { bg: '#3a3e78', fg: '#ffffff' }

export function typeColor(type) {
  return TYPE_COLORS[String(type || '').toLowerCase()] || UNKNOWN_TYPE_COLOR
}

/** 性格對某項能力的影響：'up' | 'down' | ''（HP 不受性格影響） */
export function natureTrend(natureId, statKey) {
  if (statKey === 'hp') return ''
  const mult = NATURE_DEFS[natureId]?.mult?.[statKey]
  if (mult > 1) return 'up'
  if (mult < 1) return 'down'
  return ''
}

/** 招式的屬性（小寫英文）；資料裡 type 可能是字串或物件 */
export function moveTypeOf(move) {
  const tp = move?.type ?? move?.typeName
  const name = tp && typeof tp === 'object' ? tp.name : tp
  return String(name || '').toLowerCase()
}

function normalizeTypes(types) {
  return (types || []).map((x) => String(x?.name || x || '').toLowerCase()).filter(Boolean)
}

/**
 * 把隊伍成員整理成卡片的六個格子：有寶可夢的成員依序排在前面，不足六隻補 null。
 * member.displayPokemon（Mega 後的寶可夢）有給就用它顯示名稱與圖片。
 */
export function buildCardMembers(members) {
  const filled = (members || [])
    .filter((m) => m?.pokemon)
    .slice(0, CARD_SLOTS)
    .map((m) => {
      const pokemon = m.displayPokemon || m.pokemon
      const points = m.statPoints || {}
      const moves = Array.isArray(m.moves) ? m.moves.slice(0, 4) : []
      while (moves.length < 4) moves.push(null)
      const stats = CARD_STAT_KEYS.map((key) => ({
        key,
        points: Math.max(0, Number(points[key]) || 0),
        trend: natureTrend(m.nature, key),
      }))
      // 沒分配努力值、性格也沒有補正（例如從賽事匯入、只有招式的隊伍）：卡片不顯示努力值列與性格
      const hasSpread = stats.some((s) => s.points > 0 || s.trend)
      return {
        pokemon,
        // 名冊尚未載入時仍標示相符的進化石，圖片與名稱則依實際取得的型態。
        isMega: isMegaPokemon(pokemon) || Boolean(matchingMegaStone(m)),
        types: normalizeTypes(m.types),
        ability: m.ability || null,
        nature: hasSpread && NATURE_DEFS[m.nature] ? m.nature : null,
        hasSpread,
        heldItem: m.heldItem || null,
        moves: moves.map((mv) => mv || null),
        stats,
      }
    })
  while (filled.length < CARD_SLOTS) filled.push(null)
  return filled
}

/** 競技卡列出六項，海報只列投入的項目，每列最多三項。 */
export function cardStatRows(member, layout) {
  if (!member.hasSpread) return []
  if (layout !== 'poster') return [member.stats]
  const invested = member.stats.filter(s => s.points > 0)
  if (!invested.length) return []
  if (invested.length <= 3) return [invested]
  const split = Math.ceil(invested.length / 2)
  return [invested.slice(0, split), invested.slice(split)]
}

/**
 * 隊伍裡兩隻以上弱的屬性，依弱的隻數多到少排序（同數依屬性表順序），最多 limit 個。
 * 倍率已計入特性（例如浮游對地面無效）。
 */
export function teamWeaknesses(cardMembers, limit = 4) {
  const members = (cardMembers || []).filter(Boolean)
  return TYPE_ORDER
    .map((type) => ({
      type,
      count: members.filter((m) => defenseMultipliers(m.types, m.ability)[type] > 1).length,
    }))
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type))
    .slice(0, limit)
}

/**
 * 卡片上的寶可夢名稱。名冊裡 Mega 的日文名沒有「メガ」與 X／Y／Z（例如 charizard-mega-y 是「リザードン」），
 * 日文卡片在這裡補上，變成「メガリザードンY」。其他語言的名稱本身已含 Mega，只把結尾的 x／y／z 改大寫。
 */
export function cardPokemonName(pokemon, localized, locale) {
  const name = localized || pokemon?.displayName || pokemon?.apiName || ''
  if (!isMegaPokemon(pokemon) || !name) return name
  // 名冊的英文名是「Mega Charizard y」，結尾的型態字母改成大寫
  if (locale !== 'ja') return name.replace(/ ([xyz])$/, (_, v) => ` ${v.toUpperCase()}`)
  if (name.startsWith('メガ')) return name
  const variant = /-mega-([xyz])$/.exec(String(pokemon.apiName || '').toLowerCase())
  return `メガ${name}${variant ? variant[1].toUpperCase() : ''}`
}

/** 下載檔名：poke-champions-team-YYYYMMDDHHmmss.png */
export function shareCardFileName(now = new Date()) {
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 14)
  return `poke-champions-team-${stamp}.png`
}

/**
 * 圖源用的 PokeAPI 查詢方式。站上的官方圖鑑圖沒有 CORS 標頭，不能畫進 canvas，
 * 所以卡片改用 PokeAPI 的 official-artwork（raw.githubusercontent.com 允許跨域）。
 * 一般型態直接用圖鑑編號；Mega 與其他型態要先用 apiName 查出對應圖片。
 */
export function needsFormLookup(pokemon) {
  if (!pokemon) return false
  if (isMegaPokemon(pokemon)) return true
  const parts = String(pokemon.formId || '').split('-')
  return parts.length === 2 && /^\d+$/.test(parts[1]) && Number(parts[1]) > 0
}
