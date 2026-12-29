/**
 * 選出推薦的對位計算：我方每一隻 vs 對手每一隻，用傷害計算核心算出
 * 「我打他多少、他打我多少、誰先動」，再判斷這個對位是有利、五五還是不利。
 *
 * 對手的配置看不到，因此招式、道具、特性取自排位常見配置，能力點數與性格則用
 * estimateOpponentSpread() 的假設；速度另外給「最慢～最快」的範圍，不只給一個猜測值。
 */
import { calcStat } from './teamStats'
import { calcScenario, moveHitRange } from './damageScenario'
import { isStatusLikeMove } from './damageCalc'
import { FIXED_POWERLESS, moveDrawbacks } from './moveTraits'
import { isKnownStatusMove, isMegaPokemon, resolveTypesFromPayload } from './battleRules'
import { moveNameToSlug } from './moveSlug'
import { moveFlagsOf } from '../data/moveFlags'
import { speciesKey } from './teamCheckup'
import { speciesWeight } from '../data/speciesWeights'

const STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
const NO_POINTS = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]))

/** 打不倒時的回合數上限；超過就視為沒有威脅 */
export const MAX_TURNS = 5
/** 對手招式的採用率達到這個比例才列入威脅 */
const COMMON_MOVE_RATE = 0.2
/** 圍巾的採用率達到這個比例，才把它算進對手的最快速度 */
const COMMON_SCARF_RATE = 0.1
/** 種族值速度達到這個數字，假設對手把能力點數投在速度 */
const FAST_BASE_SPEED = 80

export const WEATHER_SETTERS = { drought: 'sun', 'orichalcum-pulse': 'sun', drizzle: 'rain', 'sand-stream': 'sand', 'snow-warning': 'snow' }
export const TERRAIN_SETTERS = { 'grassy-surge': 'grassy', 'electric-surge': 'electric', 'hadron-engine': 'electric', 'psychic-surge': 'psychic', 'misty-surge': 'misty' }

/**
 * 雙打的支援招式。weight 是「隊友真的享受到這個效果」的估計比重：
 * 支援者要先花一回合，也可能先被打倒，所以不以 100% 計算。
 */
const SUPPORT_EFFECTS = {
  tailwind: { moves: ['tailwind'], weight: 0.45 },
  trickRoom: { moves: ['trick-room'], weight: 0.4 },
  reflect: { moves: ['reflect'], weight: 0.35 },
  lightScreen: { moves: ['light-screen'], weight: 0.35 },
  auroraVeil: { moves: ['aurora-veil'], weight: 0.35 },
  cover: { moves: ['fake-out', 'follow-me', 'rage-powder'], weight: 0.3 },
  intimidate: { ability: 'intimidate', weight: 0.5 },
}
const SCREEN_IDS = { reflect: 'reflect', lightScreen: 'lightScreen', auroraVeil: 'auroraVeil' }
/** 對位計算已經反映的變化招式，不必再標示「未計入」 */
const SCORED_STATUS_MOVES = new Set(Object.values(SUPPORT_EFFECTS).flatMap((e) => e.moves || []))
/** 惡作劇之心讓變化招式先制，更容易發動成功 */
const PRANKSTER_BONUS = 0.15

/** 遇到威嚇時的物攻、特攻等級變化；沒列到的特性一律物攻 -1 */
const INTIMIDATE_RESPONSE = {
  defiant: { physical: 1, special: 0 },
  competitive: { physical: -1, special: 2 },
  contrary: { physical: 1, special: 0 },
  'guard-dog': { physical: 1, special: 0 },
}
const INTIMIDATE_IMMUNE = new Set(['inner-focus', 'oblivious', 'own-tempo', 'scrappy', 'clear-body', 'white-smoke',
  'full-metal-body', 'hyper-cutter', 'mirror-armor'])

/** 擋下擊掌奇襲畏縮或先制招式的特性 */
export const FAKE_OUT_IMMUNE = new Set(['inner-focus', 'shield-dust', 'queenly-majesty', 'armor-tail', 'dazzling'])

/** 招式、道具、特性可能是字串或圖鑑物件 → slug */
export function slugOf(value) {
  if (!value) return null
  const raw = typeof value === 'string' ? value : value.name || value.apiName || value.displayName || ''
  return moveNameToSlug(raw) || null
}

function moveType(move) {
  return String(move?.type?.name || move?.type || '').toLowerCase()
}

function isPhysical(move) {
  return String(move?.category || 'PHYSICAL').toUpperCase() === 'PHYSICAL'
}

export function moveRate(move) {
  const n = Number(move?.presenceRate ?? move?.rate)
  if (!Number.isFinite(n) || n < 0) return null
  return n > 1 ? n / 100 : n
}

/** 算得出傷害的招式（含威力不固定的招式） */
function isAttack(move) {
  if (!move || !moveType(move)) return false
  const slug = slugOf(move)
  return !isStatusLikeMove(move) || FIXED_POWERLESS.includes(slug) ||
    (!isKnownStatusMove(move) && Boolean(moveHitRange(slug)))
}

/* ═══ 對手配置假設 ═══ */

/**
 * 依常用招式與種族值假設對手的能力點數與性格：
 * 主攻一項投滿；速度種族值 80 以上再投滿速度，否則投滿 HP。
 */
export function estimateOpponentSpread(pokemon, moves = []) {
  let physical = 0
  let special = 0
  for (const m of moves) {
    if (!isAttack(m)) continue
    const weight = (Number(m.power) || 60) * (moveRate(m) ?? 1)
    if (isPhysical(m)) physical += weight
    else special += weight
  }
  const usesPhysical = physical === special
    ? Number(pokemon?.attack) >= Number(pokemon?.specialAttack)
    : physical > special
  const fast = Number(pokemon?.speed) >= FAST_BASE_SPEED
  const attackKey = usesPhysical ? 'attack' : 'specialAttack'
  return {
    statPoints: { ...NO_POINTS, [attackKey]: 32, ...(fast ? { speed: 32, hp: 2 } : { hp: 32, defense: 2 }) },
    nature: fast ? (usesPhysical ? 'jolly' : 'timid') : (usesPhysical ? 'adamant' : 'modest'),
    attackKey,
    fast,
  }
}

/** 沒有招式資料時，用本身屬性、威力 80 的招式估算 */
function fallbackMoves(pokemon, types) {
  const category = Number(pokemon?.attack) >= Number(pokemon?.specialAttack) ? 'PHYSICAL' : 'SPECIAL'
  return types.map((type) => ({ name: `typed-${type}`, type, category, power: 80, _typeFallback: true }))
}

function commonAttacks(moves) {
  const attacks = moves.filter(isAttack)
  const common = attacks.filter((m) => (moveRate(m) ?? 1) >= COMMON_MOVE_RATE)
  return common.length ? common : attacks.slice(0, 4)
}

/* ═══ 建立參戰者 ═══ */

/** 這隻寶可夢能提供的支援效果 */
function supportsOf(ability, slugs) {
  return Object.keys(SUPPORT_EFFECTS).filter((key) => {
    const effect = SUPPORT_EFFECTS[key]
    return effect.ability ? effect.ability === ability : effect.moves.some((m) => slugs.has(m))
  })
}

function buildFighter({ pokemon, types, ability, item, statPoints, nature, moves, allMoves }) {
  const mega = isMegaPokemon(pokemon)
  const stat = (key) => calcStat(pokemon, key, statPoints, nature)
  const heldItem = mega ? null : slugOf(item)
  const slugs = new Set((allMoves || moves).map(slugOf))
  return {
    pokemon,
    types,
    ability: slugOf(ability),
    item: heldItem,
    isMega: mega,
    stats: {
      hp: stat('hp'), atk: stat('attack'), def: stat('defense'),
      spa: stat('specialAttack'), spd: stat('specialDefense'), spe: stat('speed'),
    },
    speed: heldItem === 'choice-scarf' ? Math.floor(stat('speed') * 1.5) : stat('speed'),
    weightKg: speciesWeight(pokemon?.apiName) ?? 0,
    moves,
    slugs,
    supports: supportsOf(slugOf(ability), slugs),
  }
}

// Only our own items are known. Inferred opponent items can coincide.
export function legalLineup(fighters, enforceItems = true) {
  const items = fighters.map(f => f.item).filter(item => item && item !== 'none' && item !== 'no-item')
  return fighters.filter(f => f.isMega).length <= 1 &&
    new Set(fighters.map(f => speciesKey(f.pokemon))).size === fighters.length &&
    (!enforceItems || new Set(items).size === items.length)
}

export function buildMyFighter(member) {
  const moves = (member.moves || []).filter(Boolean)
  return buildFighter({
    pokemon: member.pokemon,
    types: resolveTypesFromPayload(member.types?.length ? member.types : member.pokemon),
    ability: member.ability,
    item: member.heldItem,
    statPoints: { ...NO_POINTS, ...(member.statPoints || {}) },
    nature: member.nature || 'serious',
    moves: moves.filter(isAttack),
    allMoves: moves,
  })
}

/**
 * @param {object} member { pokemon, types, moves, ability, heldItem, itemRates: [{ slug, rate }] }
 */
export function buildOpponentFighter(member) {
  const { pokemon } = member
  const types = resolveTypesFromPayload(member.types?.length ? member.types : pokemon)
  const known = (member.moves || []).filter(Boolean)
  const spread = estimateOpponentSpread(pokemon, known)
  const moves = known.length ? commonAttacks(known) : fallbackMoves(pokemon, types)
  const fighter = buildFighter({
    pokemon, types, ability: member.ability, item: member.heldItem,
    statPoints: spread.statPoints, nature: spread.nature, moves,
  })
  const scarf = !fighter.isMega && (member.itemRates || [])
    .some((x) => x.slug === 'choice-scarf' && x.rate >= COMMON_SCARF_RATE)
  const fastest = calcStat(pokemon, 'speed', { ...NO_POINTS, speed: 32 }, 'jolly')
  return {
    ...fighter,
    spread,
    estimated: !known.length,
    speedMin: calcStat(pokemon, 'speed', NO_POINTS, 'serious'),
    speedMax: scarf || fighter.item === 'choice-scarf' ? Math.floor(fastest * 1.5) : fastest,
    scarfPossible: scarf,
  }
}

/* ═══ 單一對位 ═══ */

/** 雙方特性帶來的天候與場地；兩邊都會設置時，速度慢的一方後發動、蓋過前者 */
export function duelField(...fighters) {
  const order = fighters.sort((a,b) => b.speed - a.speed)
  const field = { weather: null, terrain: null }
  for (const f of order) {
    if (WEATHER_SETTERS[f.ability]) field.weather = WEATHER_SETTERS[f.ability]
    if (TERRAIN_SETTERS[f.ability]) field.terrain = TERRAIN_SETTERS[f.ability]
  }
  return field
}

function hasPriority(slug, attacker, field) {
  if (slug === 'grassy-glide') {
    return field.terrain === 'grassy' && !attacker.types.includes('flying') && attacker.ability !== 'levitate'
  }
  return moveFlagsOf(slug).includes('q')
}

export function intimidateRanks(fighter) {
  if (INTIMIDATE_IMMUNE.has(fighter.ability) || fighter.item === 'clear-amulet') return { physical: 0, special: 0 }
  return INTIMIDATE_RESPONSE[fighter.ability] || { physical: -1, special: 0 }
}

function survivesOneHit(attacker, defender, hpPct) {
  if (hpPct < 100) return false
  return defender.item === 'focus-sash' ||
    (defender.ability === 'sturdy' && attacker.ability !== 'mold-breaker')
}

function attackResult(move, attacker, defender, { doubles, field, ranks = null, hpPct = 100, screen = null }) {
  const slug = slugOf(move)
  const physical = isPhysical(move)
  const result = calcScenario({
    level: 50,
    doubles,
    attacker: { ...attacker, apiName: attacker.pokemon.apiName, rank: ranks ? ranks[physical ? 'physical' : 'special'] : 0, hpPct: 100 },
    defender: { ...defender, apiName: defender.pokemon.apiName, rank: 0, hpPct },
    move: {
      slug,
      type: moveType(move),
      category: physical ? 'physical' : 'special',
      power: Number(move.power) || 0,
    },
    options: { atkSpeed: attacker.speed, defSpeed: defender.speed },
    field: { ...field, screen },
  })
  if (!result || result.immune || !(result.max > 0)) return null
  const pct = (v) => Math.round((v / result.hp) * 1000) / 10
  const avgPct = result.rolls.reduce((sum, v) => sum + v, 0) / result.rolls.length / result.hp * 100
  const endured = result.nHits === 1 && result.ko?.hits === 1 && survivesOneHit(attacker, defender, hpPct)
  const ko = endured ? { hits: 2, chance: 1 } : result.ko
  const drawbacks = moveDrawbacks(slug, { weather: field.weather, ability: attacker.ability, item: attacker.item })
  const major = drawbacks.some((d) => d.major)
  // 亂數擊倒依機率補上零頭：50% 兩擊 = 2.5 回合
  const hits = !ko || ko.beyond ? MAX_TURNS : ko.hits + (1 - ko.chance)
  return {
    move,
    slug,
    rate: moveRate(move),
    pctMin: pct(result.min),
    pctMax: pct(result.max),
    avgPct,
    ko,
    endured,
    typeMult: result.typeMult,
    priority: hasPriority(slug, attacker, field),
    drawbacks,
    major,
    turns: Math.min(MAX_TURNS, hits + (major ? 1 : 0)),
  }
}

/** 最快擊倒、代價最小、傷害最高的招式；沒有能造成傷害的招式時回傳 null */
export function bestAttack(attacker, defender, ctx) {
  return attacker.moves
    .map((m) => attackResult(m, attacker, defender, ctx))
    .filter(Boolean)
    .sort((a, b) => (a.turns - b.turns) || (a.major - b.major) || (b.priority - a.priority) || (b.avgPct - a.avgPct))[0] || null
}

/** 先手：sure / likely / tie / unlikely / never（以我方角度） */
export function speedVerdict(mySpeed, opponent) {
  if (mySpeed > opponent.speedMax) return 'sure'
  if (mySpeed < opponent.speedMin) return 'never'
  if (mySpeed > opponent.speed) return 'likely'
  if (mySpeed < opponent.speed) return 'unlikely'
  return 'tie'
}
const REVERSED_SPEED = { sure: 'never', likely: 'unlikely', tie: 'tie', unlikely: 'likely', never: 'sure' }
const FIRST_CHANCE = { sure: 1, likely: 0.75, tie: 0.5, unlikely: 0.25, never: 0 }

/** 擊掌奇襲能不能打中並讓對方畏縮；能的話回傳那一下的結果 */
function fakeOutHit(attacker, defender, ctx) {
  const move = attacker.moves.find((m) => slugOf(m) === 'fake-out')
  if (!move || FAKE_OUT_IMMUNE.has(defender.ability) || defender.item === 'covert-cloak') return null
  return attackResult(move, attacker, defender, ctx)
}

/** 確定先手而且幾乎一擊打倒，等於對方沒有出手機會 */
const SWEEP_TURNS = 1.1

function verdictOf({ margin, speed, myTurns, theirTurns }) {
  if (speed === 'sure' && myTurns <= SWEEP_TURNS) return 'great'
  if (speed === 'never' && theirTurns <= SWEEP_TURNS) return 'awful'
  if (margin >= 0.5) return margin >= 1.5 ? 'great' : 'good'
  if (margin <= -0.5) return margin <= -1.5 ? 'awful' : 'bad'
  return 'even'
}
const VERDICT_LEVEL = { awful: -2, bad: -1, even: 0, good: 1, great: 2 }
export const isWinning = (duel) => VERDICT_LEVEL[duel.verdict] > 0
export const isLosing = (duel) => VERDICT_LEVEL[duel.verdict] < 0

/**
 * @param {object} mine buildMyFighter() 的結果
 * @param {object} opponent buildOpponentFighter() 的結果
 * @param {{ doubles?: boolean, support?: string|null }} [options] support：隊友提供的支援效果（SUPPORT_EFFECTS 的 key）
 */
export function evaluateDuel(mine, opponent, { doubles = false, support = null } = {}) {
  const field = duelField(mine, opponent)
  const intimidated = mine.ability === 'intimidate' || support === 'intimidate'
  const myCtx = { doubles, field, ranks: opponent.ability === 'intimidate' ? intimidateRanks(mine) : null }
  const screen = SCREEN_IDS[support] || null
  const theirCtx = { doubles, field, screen, ranks: intimidated ? intimidateRanks(opponent) : null }
  // 雙方都有擊掌奇襲時互相抵銷
  let myFakeOut = fakeOutHit(mine, opponent, myCtx)
  let theirFakeOut = fakeOutHit(opponent, mine, theirCtx)
  if (myFakeOut && theirFakeOut) myFakeOut = theirFakeOut = null

  const strike = (attacker, defender, ctx, opener) => {
    if (!opener) return bestAttack(attacker, defender, ctx)
    const rest = { ...attacker, moves: attacker.moves.filter((m) => slugOf(m) !== 'fake-out') }
    const hpPct = Math.max(1, 100 - opener.avgPct)
    const hit = bestAttack(rest, defender, { ...ctx, hpPct })
    return hit ? { ...hit, opener } : bestAttack(attacker, defender, ctx)
  }
  const attack = strike(mine, opponent, myCtx, myFakeOut)
  const threat = strike(opponent, mine, theirCtx, theirFakeOut)
  const mySpeed = support === 'tailwind' ? mine.speed * 2 : mine.speed
  let speed = speedVerdict(mySpeed, opponent)
  if (support === 'trickRoom') speed = REVERSED_SPEED[speed]
  const myPriority = Boolean(attack?.priority)
  const theirPriority = Boolean(threat?.priority)
  if (myPriority && !theirPriority) speed = 'sure'
  else if (theirPriority && !myPriority) speed = 'never'
  const myTurns = attack?.turns ?? MAX_TURNS
  // 擊掌奇襲、看我嘛等掩護：對方少一次有效攻擊
  const theirTurns = Math.min(MAX_TURNS, (threat?.turns ?? MAX_TURNS) + (support === 'cover' ? 1 : 0))
  // 正數 = 我方先把對手打倒；回合數相同時由先手決定
  const margin = theirTurns - myTurns + (FIRST_CHANCE[speed] - 0.5)
  return {
    attack,
    threat,
    speed,
    first: FIRST_CHANCE[speed],
    byPriority: myPriority !== theirPriority,
    myIntimidate: intimidated,
    theirIntimidate: opponent.ability === 'intimidate',
    margin,
    score: Math.max(-1, Math.min(1, margin / 2.5)),
    verdict: verdictOf({ margin, speed, myTurns, theirTurns }),
  }
}

/* ═══ 選出推薦 ═══ */

export function combinations(items, size) {
  const result = []
  const walk = (start, combo) => {
    if (combo.length === size) {
      result.push(combo)
      return
    }
    for (let i = start; i <= items.length - (size - combo.length); i += 1) walk(i + 1, [...combo, items[i]])
  }
  walk(0, [])
  return result
}

const average = (list) => (list.length ? list.reduce((sum, v) => sum + v, 0) / list.length : 0)

/** 只靠擊掌奇襲掩護時，對幽靈屬性、精神力等對手無效 */
function supportWorks(ally, key, i) {
  return key !== 'cover' || ally.covers[i]
}

/**
 * 隊友支援後的對位數值：同一隻同時只算效果最大的一種支援，避免重複加總。
 * @param {(duel: object) => number} valueOf 取對位的哪個數值（預設為整體分數）
 */
function supportedValue(row, i, team, valueOf = (d) => d.score) {
  const own = valueOf(row.duels[i])
  let gain = 0
  for (const ally of team) {
    if (ally === row) continue
    for (const key of ally.fighter.supports) {
      const boosted = row.supported[key]?.[i]
      if (!boosted || !supportWorks(ally, key, i)) continue
      const weight = SUPPORT_EFFECTS[key].weight +
        (ally.fighter.ability === 'prankster' && key !== 'cover' && key !== 'intimidate' ? PRANKSTER_BONUS : 0)
      gain = Math.max(gain, weight * (valueOf(boosted) - own))
    }
  }
  return own + gain
}

/** 每個對手各看隊中最好與第二好（備案）的數值 */
function bestTwo(rows, valueOf) {
  return rows[0].duels.map((_, i) => {
    const values = rows.map((r) => supportedValue(r, i, rows, valueOf)).sort((a, b) => b - a)
    return { best: values[0], backup: values[1] ?? values[0], mean: average(values) }
  })
}

/** 撐得住的程度：1 = 幾乎打不倒 */
const durability = (d) => ((d.threat?.turns ?? MAX_TURNS) - 1) / (MAX_TURNS - 1)
/** 壓制力：越快打倒、越可能先手越高 */
const pressure = (d) => (d.attack ? (0.4 + 0.6 * d.first) / d.attack.turns : 0)

/** 三種選出思路的評分方式 */
const PLAN_STYLES = {
  // 每個對手都要有人能處理
  balanced: (rows) => average(bestTwo(rows).map((x) => x.best + 0.4 * x.backup + 0.3 * x.mean)),
  // 不留下沒人能應付的對手，而且整體耐打
  safe: (rows) => {
    const list = bestTwo(rows)
    return average(list.map((x) => x.best + 0.6 * x.backup)) + 0.8 * Math.min(...list.map((x) => x.best)) +
      0.8 * average(bestTwo(rows, durability).map((x) => x.mean))
  },
  // 搶先手、快速打倒對手
  aggressive: (rows) => average(bestTwo(rows, pressure).map((x) => x.best + 0.5 * x.backup + 0.3 * x.mean)),
}
/** 和該思路的最佳解差距在這個範圍內，才值得當成另一組方案列出來 */
const PLAN_TOLERANCE = 0.25

/** 會打到隊友的全體招式 */
export const HITS_ALLY = new Set(['earthquake', 'surf', 'discharge', 'explosion', 'self-destruct', 'misty-explosion', 'lava-plume',
  'sludge-wave', 'bulldoze', 'petal-blizzard', 'boomburst', 'brutal-swing', 'searing-shot', 'parabolic-charge', 'mind-blown'])
const ALLY_DAMAGE_MIN = 15

/** 首發兩隻互相誤傷的招式 */
function friendlyFire(leads) {
  const list = []
  for (const user of leads) {
    for (const ally of leads) {
      if (ally === user || ally.fighter.ability === 'telepathy') continue
      for (const move of user.fighter.moves) {
        if (!HITS_ALLY.has(slugOf(move))) continue
        const hit = attackResult(move, user.fighter, ally.fighter, { doubles: true, field: duelField(user.fighter, ally.fighter) })
        if (hit && hit.avgPct >= ALLY_DAMAGE_MIN) list.push({ user, ally, move, pct: Math.round(hit.avgPct) })
      }
    }
  }
  return list
}

/** 每種支援效果讓幾個隊友對位升級（只列有幫助的） */
function supportNotes(row, team) {
  return row.fighter.supports
    .map((key) => ({
      key,
      improved: team.filter((r) => r !== row).reduce((n, r) => n + r.duels
        .filter((d, i) => r.supported[key] && supportWorks(row, key, i) && VERDICT_LEVEL[r.supported[key][i].verdict] > VERDICT_LEVEL[d.verdict]).length, 0),
    }))
    .filter((x) => x.improved > 0)
}

function pickLeads(picks, leadCount, score) {
  const value = (rows) => {
    // 單打首發不知道會遇到誰，不能有太糟的對位；雙打首發避免互相誤傷
    if (rows.length === 1) return score(rows) + 0.3 * Math.min(...rows[0].duels.map((d) => d.score))
    return score(rows) - 0.15 * friendlyFire(rows).reduce((sum, x) => sum + Math.min(1, x.pct / 100), 0)
  }
  return combinations(picks, leadCount)
    .map((rows) => ({ rows, score: value(rows) }))
    .sort((a, b) => b.score - a.score)[0].rows
}

/** 沒選上的原因 */
function benchReason(row, picks) {
  if (!row.fighter.moves.length) return 'noAttack'
  if (row.bad > row.duels.length / 2) return 'losing'
  if (row.fighter.isMega && picks.some((p) => p.fighter.isMega)) return 'mega'
  const covered = row.duels.every((d, i) => !isWinning(d) || picks.some((p) => p.duels[i].score >= d.score))
  return covered ? 'covered' : 'overall'
}

function buildPlan(key, chosen, { rows, opponents, leadCount, doubles, fixedLeads }) {
  const leads = fixedLeads?.length ? fixedLeads : pickLeads(chosen, leadCount, PLAN_STYLES[key])
  const back = chosen.filter((r) => !leads.includes(r)).sort((a, b) => b.average - a.average)
  const picks = [...leads, ...back]
  return {
    key,
    picks,
    leads,
    back,
    supportNotes: new Map(doubles ? rows.map((r) => [r.index, supportNotes(r, picks)]) : []),
    friendlyFire: doubles ? friendlyFire(leads) : [],
    bench: rows.filter((r) => !picks.includes(r)).sort((a, b) => b.average - a.average)
      .map((row) => ({ row, reason: benchReason(row, picks) })),
    // 最難應付的對手排前面，並指出最適合應對的成員
    answers: opponents.map((opponent, i) => {
      const best = picks.map((row) => ({ row, score: supportedValue(row, i, picks) })).sort((a, b) => b.score - a.score)[0]
      return { opponent, row: best.row, duel: best.row.duels[i], score: best.score }
    }).sort((a, b) => a.score - b.score),
  }
}

/** 均衡、穩健、搶攻各一組；成員和前面的方案相同時換次佳解，差太多就不列 */
export function buildPlans(combos, ctx) {
  const plans = []
  const used = new Set()
  const idOf = (combo) => combo.map((r) => r.index).sort().join(',')
  for (const [key, score] of Object.entries(PLAN_STYLES)) {
    const ranked = combos.map((combo) => ({ combo, score: score(combo) })).sort((a, b) => b.score - a.score)
    const option = ranked.find((x) => !used.has(idOf(x.combo)))
    if (!option || ranked[0].score - option.score > PLAN_TOLERANCE) continue
    used.add(idOf(option.combo))
    plans.push(buildPlan(key, option.combo, ctx))
  }
  return plans
}

/**
 * @param {{ format: 'singles'|'doubles', myTeam: object[], opponentTeam: object[], pinned?: number[] }} input
 */
export function analyzeMatchups({ format = 'singles', myTeam = [], opponentTeam = [], pinned = [], knownOpponents = false }) {
  const doubles = format === 'doubles'
  const pickCount = doubles ? 4 : 3
  const leadCount = doubles ? 2 : 1
  const members = myTeam.map((member, index) => ({ member, index })).filter((x) => x.member?.pokemon)
  const opponents = opponentTeam
    .filter((m) => m?.pokemon)
    .map(member => {
      if (!knownOpponents) return { member, fighter: buildOpponentFighter(member) }
      // Practice sheets specify all four moves, nature, item and points.
      const fighter = buildMyFighter(member)
      return { member, fighter: { ...fighter, speedMin: fighter.speed, speedMax: fighter.speed } }
    })

  const base = { pickCount, leadCount, opponents, rows: [], plans: [], ready: false }
  if (!members.length || !opponents.length) return base

  const fighters = members.map((x) => ({ ...x, fighter: buildMyFighter(x.member) }))
  const teamSupports = [...new Set(fighters.flatMap((x) => x.fighter.supports))]
  const rows = fighters.map(({ member, index, fighter }) => {
    const redirects = fighter.slugs.has('follow-me') || fighter.slugs.has('rage-powder')
    const duels = opponents.map((o) => evaluateDuel(fighter, o.fighter, { doubles }))
    // 支援招式要有隊友同時在場才有意義，只在雙打計算
    const supported = Object.fromEntries((doubles ? teamSupports : []).map((key) =>
      [key, opponents.map((o) => evaluateDuel(fighter, o.fighter, { doubles, support: key }))]))
    return {
      member,
      index,
      fighter,
      duels,
      average: average(duels.map((d) => d.score)),
      supported,
      covers: opponents.map((o) => redirects || Boolean(fakeOutHit(fighter, o.fighter, { doubles, field: duelField(fighter, o.fighter) }))),
      good: duels.filter(isWinning).length,
      bad: duels.filter(isLosing).length,
      even: duels.filter((d) => d.verdict === 'even').length,
      uncountedMoves: (member.moves || []).filter((m) =>
        m && isKnownStatusMove(m) && !(doubles && SCORED_STATUS_MOVES.has(slugOf(m)))),
    }
  })
  if (rows.length < pickCount) return { ...base, rows }

  const combos = combinations(rows, pickCount)
  // 一場只能超級進化一次，優先選最多 1 隻 Mega 的組合
  const legal = combos.filter((c) => c.filter((r) => r.fighter.isMega).length <= 1)
  const valid = legal.filter(combo => legalLineup(combo.map(row => row.fighter)))
  // Retain the advisor's estimates for incomplete/invalid teams, but never
  // promise legal reserves for a locked pair if none are available.
  const eligible = valid.length ? valid : legal.length ? legal : combos
  const contains = (combo, ids) => ids.every(i => combo.some(row => row.index === i))
  const canLead = ids => doubles && [2,4].includes(ids.length) && new Set(ids).size===ids.length && valid.some(c => contains(c, ids))
  function plansWith(ids) {
    const fixedLeads = canLead(ids) ? ids.slice(0,2).map(i => rows.find(r => r.index === i)) : []
    const choices = fixedLeads.length ? eligible.filter(c => contains(c, ids)) : eligible
    return buildPlans(choices, { rows, opponents, leadCount, doubles, fixedLeads })
  }
  return { ...base, ready: true, rows, plans:plansWith(pinned), canLead, plansWith }
}
