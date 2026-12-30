/**
 * 選出推薦的對位計算：我方每一隻 vs 對手每一隻，用傷害計算核心算出
 * 「我打他多少、他打我多少、誰先動」，再判斷這個對位是有利、五五還是不利。
 *
 * 對手的配置看不到，因此招式、道具、特性取自排位常見配置，能力點數與性格則用
 * estimateOpponentSpread() 的假設；速度另外給「最慢～最快」的範圍，不只給一個猜測值。
 */
import { isCommander, isHost } from './commander'
import { reserveOrder } from './advisorFinish'
import { projectReserve, supportLink, supportTiming, speedRoutes, scoreLineup } from './lineupScoring'
import { calcStat } from './teamStats'
import { calcScenario, moveHitRange } from './damageScenario'
import { isStatusLikeMove } from './damageCalc'
import { FIXED_POWERLESS, moveDrawbacks } from './moveTraits'
import { isKnownStatusMove, isMegaPokemon, matchingMegaStone, resolveTypesFromPayload } from './battleRules'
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
  paralysis: { moves: ['thunder-wave'], weight: 0.25 },
  speedDrop: { moves: ['icy-wind', 'electroweb'], weight: 0.35 },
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
  return slug === 'last-respects' || !isStatusLikeMove(move) || FIXED_POWERLESS.includes(slug) ||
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
      power: Number(move.power) || (slug === 'last-respects' ? 50 : 0),
    },
    options: { atkSpeed: attacker.speed, defSpeed: defender.speed, lastRespectsFainted: attacker.alliesFainted },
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

export function fieldSpeedMultiplier(ability, field) {
  const weather = { 'swift-swim': 'rain', chlorophyll: 'sun', 'sand-rush': 'sand', 'slush-rush': 'snow' }[ability]
  return (weather && field.weather === weather) || (ability === 'surge-surfer' && field.terrain === 'electric') ? 2 : 1
}

function adjustedSpeed(fighter, multiplier) {
  if (multiplier === 1) return fighter
  const scale = speed => speed == null ? speed : Math.floor(speed * multiplier)
  return { ...fighter, speed: scale(fighter.speed), speedMin: scale(fighter.speedMin), speedMax: scale(fighter.speedMax) }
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
 * @param {{ doubles?: boolean, support?: string|null, setter?: object, alliesFainted?: number }} [options]
 */
export function evaluateDuel(mine, opponent, { doubles = false, support = null, setter = null, alliesFainted = 0 } = {}) {
  const field = setter ? duelField(mine, opponent, setter) : duelField(mine, opponent)
  // Field order uses entry speeds. Apply the resulting speed changes to damage and move order.
  mine = adjustedSpeed(mine, fieldSpeedMultiplier(mine.ability, field) * (support === 'tailwind' ? 2 : 1))
  const slow = support === 'speedDrop' ? 2 / 3 : support === 'paralysis' ? 0.5 : 1
  opponent = adjustedSpeed(opponent, fieldSpeedMultiplier(opponent.ability, field) * slow)
  if (alliesFainted) mine = { ...mine, alliesFainted }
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
  let speed = speedVerdict(mine.speed, opponent)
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

function canParalyze(user, foe) {
  const field = duelField(user, foe)
  const grounded = !foe.types.includes('flying') && foe.ability !== 'levitate' && foe.item !== 'air-balloon'
  if (grounded && field.terrain === 'misty') return false
  if (user.ability === 'prankster' && (foe.types.includes('dark') ||
    ['queenly-majesty', 'armor-tail', 'dazzling'].includes(foe.ability) || (grounded && field.terrain === 'psychic'))) return false
  return !foe.types.some(t => t === 'electric' || t === 'ground') && foe.item !== 'lum-berry' &&
    !['limber', 'purifying-salt', 'comatose', 'good-as-gold', 'volt-absorb', 'motor-drive', 'lightning-rod',
      'quick-feet', 'magic-bounce'].includes(foe.ability) && !(foe.ability === 'leaf-guard' && field.weather === 'sun')
}

function supportWorks(ally, key, i) {
  if (key === 'cover') return ally.covers[i]
  if (key === 'speedDrop') return ally.slows[i]
  if (key === 'paralysis') return ally.paralyzes[i]
  return true
}

// Cache directed effects once per analysis, including the actual setter for
// weather wars. Support belongs to the recipient only when both are selected.
function preparePositions(rows, opponents, doubles, pickCount) {
  for (const row of rows) {
    const { fighter, duels } = row
    row.links = []
    // A KO-triggered stat boost only helps if the chosen attacks use that stat.
    const physical = ['moxie', 'chilling-neigh', 'as-one-glastrier'].includes(fighter.ability)
    const special = ['grim-neigh', 'as-one-spectrier'].includes(fighter.ability)
    if (physical || special) {
      row.cleanupBoost = duels.map(d => Boolean(d.attack && !d.attack.major && isPhysical(d.attack.move) === physical))
    }
    if (fighter.ability === 'supreme-overlord' || fighter.slugs.has('last-respects')) {
      row.reserve = projectReserve(duels, pickCount, alliesFainted =>
        opponents.map(o => evaluateDuel(fighter, o.fighter, { doubles, alliesFainted })))
    }
    if (!doubles) continue
    for (const ally of rows) {
      if (ally === row) continue
      for (const key of ally.fighter.supports) {
        const priority = ally.fighter.ability === 'prankster' && !['cover', 'intimidate', 'speedDrop'].includes(key)
        const weight = SUPPORT_EFFECTS[key].weight + (priority ? PRANKSTER_BONUS : 0)
        const boosted = row.supported[key].map((d, i) => supportWorks(ally, key, i) ? d : null)
        row.links.push(supportLink(ally, row, key, boosted, weight))
      }
      const setter = ally.fighter
      const field = WEATHER_SETTERS[setter.ability] || TERRAIN_SETTERS[setter.ability]
      if (field) {
        const boosted = opponents.map(o => evaluateDuel(fighter, o.fighter, { doubles, setter }))
        row.links.push(supportLink(ally, row, field, boosted, 0.85))
      }
    }
  }
}

/** 和該思路的最佳解差距在這個範圍內，才值得當成另一組方案列出來 */
const PLAN_TOLERANCE = 0.25

/** 會打到隊友的全體招式 */
export const HITS_ALLY = new Set(['earthquake', 'surf', 'discharge', 'explosion', 'self-destruct', 'misty-explosion', 'lava-plume',
  'sludge-wave', 'bulldoze', 'petal-blizzard', 'boomburst', 'brutal-swing', 'searing-shot', 'parabolic-charge', 'mind-blown'])
const ALLY_DAMAGE_MIN = 15

/** 首發兩隻互相誤傷的招式 */
function friendlyFire(leads) {
  if (leads.some(r => isHost(r.fighter)) && leads.some(r => isCommander(r.fighter))) return []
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
function supportNotes(row, team, leads, excluded) {
  const selected = team.includes(row)
  const front = new Set(leads.map(r => r.index))
  return row.fighter.supports.filter(key => !selected || !excluded.has(key)).map(key => {
    let improved = 0
    for (const target of team) {
      const link = target.links?.find(link => link.from === row.index && link.key === key)
      if (!link || (selected && !supportTiming(link, front))) continue
      improved += target.duels.filter((base, i) => supportWorks(row, key, i) &&
        VERDICT_LEVEL[target.supported[key][i].verdict] > VERDICT_LEVEL[base.verdict]).length
    }
    return { key, improved }
  }).filter(note => note.improved > 0)
}

function positionNotes({ leads, setup }, back, fixedLeads) {
  const notes = new Map()
  for (const row of leads) {
    const gives = setup.find(e => e.from === row.index)
    const receives = setup.find(e => e.from !== row.index && e.now > 0)
    const ranks = intimidateRanks(row.fighter)
    const target = row.duels.findIndex(d => d.theirIntimidate && d.attack && isWinning(d) &&
      ranks[isPhysical(d.attack.move) ? 'physical' : 'special'] > 0)
    if (gives) notes.set(row.index, { key: gives.now > 0 ? 'setup' : 'carry', effect: gives.key })
    else if (receives) notes.set(row.index, { key: 'benefit', effect: receives.key })
    else if (fixedLeads?.length) notes.set(row.index, { key: 'locked' })
    else if (target >= 0) {
      notes.set(row.index, { key: 'counter', target })
    } else notes.set(row.index, { key: 'lead' })
  }
  for (const row of back) {
    const target = row.duels.findIndex((d, i) => isWinning(d) && leads.every(r => !isWinning(r.duels[i])))
    if (row.reserve?.gain > 0) {
      notes.set(row.index, { key: row.fighter.ability === 'supreme-overlord' ? 'overlord' : 'respects' })
    } else if (row.cleanupBoost?.some(Boolean)) notes.set(row.index, { key: 'snowball' })
    else if (target >= 0) notes.set(row.index, { key: 'answer', target })
    else notes.set(row.index, { key: row.duels.some(d => d.attack?.priority) ? 'priority' : 'back' })
  }
  const host = [...leads, ...back].find(r => isHost(r.fighter))
  const commander = [...leads, ...back].find(r => isCommander(r.fighter))
  if (leads.length === 2 && host && commander) {
    notes.set(host.index, { key: 'commanded' })
    notes.set(commander.index, { key: 'commander' })
  }
  return notes
}

/** 沒選上的原因 */
function benchReason(row, picks) {
  if (!row.fighter.moves.length) return 'noAttack'
  if (row.bad > row.duels.length / 2) return 'losing'
  if (row.fighter.isMega && picks.some((p) => p.fighter.isMega)) return 'mega'
  const covered = row.duels.every((d, i) => !isWinning(d) || picks.some((p) => p.duels[i].score >= d.score))
  return covered ? 'covered' : 'overall'
}

function buildPlan(key, option, { rows, opponents, doubles, fixedLeads, fixedBack }) {
  const { leads, combo, cells } = option
  const back = fixedBack?.length ? fixedBack : reserveOrder(option)
  const picks = [...leads, ...back]
  return {
    key,
    picks,
    leads,
    back,
    positionNotes: positionNotes(option, back, fixedLeads),
    supportNotes: new Map(doubles ? rows.map((r) => [r.index, supportNotes(r, picks, leads, option.excluded)]) : []),
    friendlyFire: doubles ? friendlyFire(leads) : [],
    bench: rows.filter((r) => !picks.includes(r)).sort((a, b) => b.average - a.average)
      .map((row) => ({ row, reason: benchReason(row, picks) })),
    // 最難應付的對手排前面，並指出最適合應對的成員
    answers: opponents.map((opponent, i) => {
      const best = picks.map((row) => ({ row, score: cells.get(row.index)[i].score })).sort((a, b) => b.score - a.score)[0]
      return { opponent, row: best.row, duel: best.row.duels[i], score: best.score }
    }).sort((a, b) => a.score - b.score),
  }
}

// When a Mega stone is predicted or no item clears the display threshold,
// test a common regular item too. Keep the displayed matchup unchanged.
const SECONDARY_ITEM_RATE = 0.15
const GAP_WEIGHT = { balanced: 0.02, safe: 0.08, aggressive: 0.06 }

function alternateOpponent({ member, fighter }) {
  if (!fighter.isMega && member.heldItem) return null
  const pokemon = fighter.isMega ? member.basePokemon : member.pokemon
  const ability = fighter.isMega ? member.baseAbility : member.ability
  if (!pokemon || isMegaPokemon(pokemon) || !ability) return null
  const item = member.itemRates?.find(({ slug, rate }) => slug && rate >= SECONDARY_ITEM_RATE &&
    !matchingMegaStone({ pokemon, heldItem: { name: slug } }))
  if (!item) return null
  const variant = buildOpponentFighter({ pokemon, ability,
    heldItem: item.slug, moves: member.moves?.slice(0, 4) })
  return { ...variant, speedMin: variant.speed, speedMax: variant.speed }
}

// Check the unboosted matchups before any allies faint, so late-game
// damage cannot hide a gap. A plausible secondary item gets half weight.
function coverageCheck(rows, opponents, doubles) {
  const threats = []
  const losesDuel = duel => duel.margin <= -0.5
  function add(loses, weight) {
    const weak = new Set(rows.filter(loses))
    if (weak.size >= (doubles ? 4 : 3)) threats.push({ weak, weight })
  }
  opponents.forEach((opponent, i) => {
    add(r => losesDuel(r.duels[i]), 1)
    const variant = alternateOpponent(opponent)
    if (variant) add(r => losesDuel(evaluateDuel(r.fighter, variant, { doubles })), 0.5)

    const { member, fighter } = opponent
    // The speed interval can turn a losing speed check into a neutral one.
    const estimate = buildMyFighter({ ...member, ...fighter.spread, moves: member.moves?.slice(0, 4) })
    const target = { ...estimate, speedMin: estimate.speed, speedMax: estimate.speed }
    if (estimate.moves.length) add(r => losesDuel(evaluateDuel(r.fighter, target, { doubles })), 1)
  })
  return combo => threats.filter(({ weak }) => combo.every(r => weak.has(r)))
}

function chooseReserves(key, options, first, gaps) {
  const risk = combo => gaps(combo).reduce((sum, t) => sum + t.weight, 0)
  const initialRisk = risk(first.combo)
  if (!initialRisk) return first
  let best = first
  let value = first.scores[key]
  for (const option of options) {
    if (!first.leads.every(r => option.leads.includes(r))) continue
    if (first.leads.length === 2 && option.combo.some(r => !first.combo.includes(r) && r.fighter.slugs.has('tailwind'))) continue
    const saved = initialRisk - risk(option.combo)
    const score = option.scores[key] + GAP_WEIGHT[key] * saved
    if (saved > 0 && score > value) {
      best = option
      value = score
    }
  }
  return best
}

/** 均衡、穩健、搶攻各一組；成員和前面的方案相同時換次佳解，差太多就不列 */
export function buildPlans(combos, ctx) {
  const selected = []
  const compare = ctx.fixedLeads?.length ? null : ctx.compareOpenings
  const pairKey = leads => leads.map(r => r.index).join(',')
  const used = new Set()
  const penalties = new Map()
  const candidates = combos.flatMap(combo => {
    const splits = ctx.fixedLeads?.length ? [ctx.fixedLeads] : combinations(combo, ctx.leadCount)
    return splits.flatMap(leads => {
      const pair = pairKey(leads)
      if (!penalties.has(pair)) {
        const hits = ctx.doubles ? friendlyFire(leads) : []
        penalties.set(pair, 0.15 * hits.reduce((sum, x) => sum + Math.min(1, x.pct / 100), 0))
      }
      const routes = ctx.projectPositions ? speedRoutes(leads) : [undefined]
      return routes.map(excluded => scoreLineup(combo, leads, penalties.get(pair), !!ctx.projectPositions, excluded))
    })
  })
  for (const key of ['balanced', 'safe', 'aggressive']) {
    const ranked = [...candidates].sort((a, b) => b.scores[key] - a.scores[key] || b.leadScores[key] - a.leadScores[key])
    const options = ranked.filter(x => !used.has(x.combo) && ranked[0].scores[key] - x.scores[key] <= PLAN_TOLERANCE)
    if (!options.length) continue
    let option = compare?.choose ? compare.choose(key, options) : options[0]
    if (ctx.gaps && !ctx.fixedLeads?.length) option = chooseReserves(key, options, option, ctx.gaps)
    used.add(option.combo)
    selected.push({ key, option, ranked })
  }

  // Reserve all three rosters before considering substitutions. An improved
  // opening must not displace a later style through lineup deduplication.
  return selected.map(({ key, option, ranked }) => {
    if (compare?.refine) {
      const available = ranked.filter(candidate => {
        if (penalties.get(pairKey(candidate.leads))) return false
        // Reordering an already selected four cannot steal a roster.
        if (candidate.combo === option.combo) return true
        return !used.has(candidate.combo) && ranked[0].scores[key] - candidate.scores[key] <= PLAN_TOLERANCE
      })
      option = compare.refine(key, option, available, PLAN_TOLERANCE)
      used.add(option.combo)
    }
    if (compare?.finish && (ctx.doubles || key === 'aggressive')) {
      const available = ranked.filter(candidate =>
        !penalties.get(pairKey(candidate.leads)) &&
        (candidate.combo === option.combo || !used.has(candidate.combo)) &&
        ranked[0].scores[key] - candidate.scores[key] <= PLAN_TOLERANCE)
      option = compare.finish(key, option, available)
      used.add(option.combo)
    }
    return buildPlan(key, option, ctx)
  })
}

/**
 * @param {{ format: 'singles'|'doubles', myTeam: object[], opponentTeam: object[], pinned?: number[], knownOpponents?: boolean, openingCheck?: Function }} input
 */
export function analyzeMatchups({ format = 'singles', myTeam = [], opponentTeam = [], pinned = [], knownOpponents = false, openingCheck = null }) {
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
    const slows = fighter.moves.filter(m => SUPPORT_EFFECTS.speedDrop.moves.includes(slugOf(m)))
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
      paralyzes: opponents.map(o => fighter.slugs.has('thunder-wave') && canParalyze(fighter, o.fighter)),
      slows: opponents.map(({ fighter: foe }) =>
        !['clear-body', 'white-smoke', 'full-metal-body', 'mirror-armor', 'contrary', 'shield-dust'].includes(foe.ability) &&
        !['clear-amulet', 'covert-cloak'].includes(foe.item) &&
        slows.some(move => attackResult(move, fighter, foe, { doubles, field: duelField(fighter, foe) }))),
      covers: opponents.map((o) => redirects || Boolean(fakeOutHit(fighter, o.fighter, { doubles, field: duelField(fighter, o.fighter) }))),
      good: duels.filter(isWinning).length,
      bad: duels.filter(isLosing).length,
      even: duels.filter((d) => d.verdict === 'even').length,
      uncountedMoves: (member.moves || []).filter((m) =>
        m && isKnownStatusMove(m) && !(doubles && SCORED_STATUS_MOVES.has(slugOf(m)))),
    }
  })
  if (rows.length < pickCount) return { ...base, rows }

  preparePositions(rows, opponents, doubles, pickCount)
  const gaps = knownOpponents ? null : coverageCheck(rows, opponents, doubles)
  const compareOpenings = !knownOpponents ? openingCheck?.(rows, opponents, gaps, doubles) : null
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
    const fixedBack = fixedLeads.length ? ids.slice(2).map(i => rows.find(r => r.index === i)) : []
    const choices = fixedLeads.length ? eligible.filter(c => contains(c, ids)) : eligible
    return buildPlans(choices, { rows, opponents, leadCount, doubles, fixedLeads, fixedBack, projectPositions: true, gaps, compareOpenings })
  }
  return { ...base, ready: true, rows, plans:plansWith(pinned), canLead, plansWith }
}
