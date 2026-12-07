// PLAKORO 規則引擎。
//
// 純函式、不依賴 Vue 或瀏覽器 API：輸入「狀態 + 動作 + 擲骰器」，輸出「新狀態 + 事件」。
// 同一份程式碼會在瀏覽器（PVE）與伺服器（PVP，由伺服器擲骰）執行。
// 規則依據官方「あそびかた」與 FAQ；對應的 FAQ 案例見 __tests__/faq.test.js。

export const ENERGY_TYPES = ['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying']
// 能量骰由凸、凹兩個半顆組成，各自帶一個固定面；兩種半顆能有的類型不同
export const CONVEX_TYPES = ['grass', 'fire', 'water', 'electric', 'steel']
export const CONCAVE_TYPES = ['dark', 'fighting', 'psychic', 'flying']
export const FACES = ['stand', 'handstand', 'back', 'front', 'left', 'right']

export const BASE_ENERGY_DICE = 3
export const MOVES_PER_BATTLE = 4
export const WEAKNESS_BONUS = 20
// 進化骰 6 面中有 4 面是進化圖案
export const EVOLUTION_SUCCESS_RATE = 4 / 6
/** 進化的下一個階段 */
export const EVOLVES_TO = {
  bulbasaur: 'ivysaur', ivysaur: 'venusaur',
  charmander: 'charmeleon', charmeleon: 'charizard',
  squirtle: 'wartortle', wartortle: 'blastoise',
}

/** 引擎能結算的效果 */
export const SUPPORTED_EFFECTS = new Set([
  'damage', 'damageFixed', 'damagePerSuccess', 'damagePerEnergy', 'damageMultiplier',
  'damagePerOpponentDice', 'damageByOpponentEnergy', 'copyOpponentLastMoveDamage',
  'selfDamage', 'cancelSelfDamage', 'noWeakness',
  'heal', 'healPerEnergy',
  'damageReduction', 'damageReductionPerEnergy', 'immunity',
  'energyDice', 'diceRolls', 'rerollDiceUntilFail', 'rerollDice', 'rerollOpponentEnergy',
  'lockMove', 'chooseOpponentMove', 'blockOpponentDice', 'forceOpponentDiceFace', 'opponentMoveFailsOnDice',
  'fail', 'repeatMove', 'lockOwnDiceFace', 'swapChips', 'evolve', 'extraTurn',
])

// 「失敗為止」類效果在角色骰方向被固定時不會自然結束，擲到足以擊倒對手就停（FAQ：サンダーチェイン × ころばす）
const MAX_CHAIN = 60

export class RuleError extends Error {}

// ── 資料索引 ──────────────────────────────────────────────

// 招式 id → 日文名稱；legalMoves 不拿 db，所以在 buildDb 時順便建好
const MOVE_NAMES = new Map()

export function buildDb(cards) {
  for (const m of cards.moves) MOVE_NAMES.set(m.id, m.nameJa)
  const pokemon = new Map(cards.pokemon.map((p) => [p.id, p]))
  const moves = new Map(cards.moves.map((m) => [m.id, m]))
  return { pokemon, moves }
}

export const moveEffects = (move) => [...move.baseEffects, ...move.dice.flatMap((g) => g.effects)]

/** 「進化機會！」這類招式：不擲能量骰，改擲進化骰 */
export const isEvolutionMove = (move) => move.baseEffects.some((e) => e.kind === 'evolve')
export const isMoveSupported = (move) =>
  (move.cost.length > 0 || isEvolutionMove(move)) && moveEffects(move).every((e) => SUPPORTED_EFFECTS.has(e.kind))

// ── 能量骰 ────────────────────────────────────────────────

/**
 * 一顆能量骰：2 個固定面（fixed[0] 凸面、fixed[1] 凹面）+ 2 個單能量晶片 + 2 個雙能量晶片。
 * @param {{ fixed: string[], single: string[], double: string[][] }} die
 * @returns {string[][]} 六個面，每面是 1～2 個能量
 */
export function dieFaces(die) {
  return [[die.fixed[0]], [die.fixed[1]], [die.single[0]], [die.single[1]], die.double[0], die.double[1]]
}

export function validateDie(die) {
  const ok = (t) => ENERGY_TYPES.includes(t)
  if (!die || !Array.isArray(die.fixed) || !Array.isArray(die.single) || !Array.isArray(die.double)) {
    throw new RuleError('能量骰格式錯誤')
  }
  if (die.fixed.length !== 2 || die.single.length !== 2 || die.double.length !== 2) {
    throw new RuleError('能量骰必須是 2 個固定面、2 個單能量晶片、2 個雙能量晶片')
  }
  if (![...die.fixed, ...die.single].every(ok)) throw new RuleError('能量骰含有不存在的能量類型')
  for (const chip of die.double) {
    if (!Array.isArray(chip) || chip.length !== 2 || !chip.every(ok)) throw new RuleError('雙能量晶片必須是 2 個能量')
  }
  // 固定面跟著半顆走：凸面只有草火水雷鋼，凹面只有惡鬥超空，所以同一類型一顆骰最多 5 面
  if (!CONVEX_TYPES.includes(die.fixed[0])) throw new RuleError('凸面的固定面只能是草、火、水、雷、鋼')
  if (!CONCAVE_TYPES.includes(die.fixed[1])) throw new RuleError('凹面的固定面只能是惡、鬥、超、空')
}

/** 能量檢定：指定類型各自要夠，無色（normal）可用任何類型補，所以總數也要夠 */
export function checkCost(cost, energies) {
  const have = {}
  for (const e of energies) have[e] = (have[e] || 0) + 1
  const need = {}
  for (const c of cost) if (c !== 'normal') need[c] = (need[c] || 0) + 1
  return Object.entries(need).every(([t, n]) => (have[t] || 0) >= n) && energies.length >= cost.length
}

// ── 擲骰器 ────────────────────────────────────────────────

/**
 * @param {() => number} rng 回傳 [0,1) 的亂數
 * @param {Record<string, number>} [charWeights] 角色骰各方向的權重；官方未公布，預設六面平均
 */
export function createRoller(rng = Math.random, charWeights) {
  const weights = FACES.map((f) => (charWeights ? charWeights[f] ?? 0 : 1))
  const total = weights.reduce((a, b) => a + b, 0)
  if (!(total > 0)) throw new RuleError('角色骰權重總和必須大於 0')
  return {
    energy: (die) => dieFaces(die)[Math.floor(rng() * 6)],
    /** 進化骰：true 表示擲出進化圖案 */
    evolution: () => rng() < EVOLUTION_SUCCESS_RATE,
    char: () => {
      let r = rng() * total
      for (let i = 0; i < FACES.length; i++) {
        r -= weights[i]
        if (r < 0) return FACES[i]
      }
      return FACES[FACES.length - 1]
    },
  }
}

// ── 對戰狀態 ──────────────────────────────────────────────

/** 只在「某一方的一個回合」內有效的修正 */
const freshTurnMods = () => ({
  energyDelta: 0,
  lockedMoveId: null,
  blockDice: false,
  forcedFace: null,
  ownLockedFace: null,
  failOnFaces: [],
  /** 這個回合可以重擲角色骰的次數 */
  rerolls: 0,
  /** 這個回合擲出的能量骰，對手可以指定幾顆重擲 */
  rerollEnergy: 0,
  /** 這個回合要用的招式由對手選 */
  moveChosenByOpponent: false,
})

/** 在對手的下一個回合保護自己的效果 */
const freshShield = () => ({ reduction: 0, immunity: [] })

/**
 * @param {ReturnType<typeof buildDb>} db
 * @param {{ players: { pokemonId: string, moves: string[], dice: object[], stages?: { pokemonId: string, moves: string[] }[], extraDice?: object[] }[], firstPlayer?: 0 | 1 }} setup
 *   stages：進化後各階段要用的招式卡（依進化順序）；extraDice：每進化一次追加的一顆能量骰。
 *   帶了「進化機會！」就必須準備好下一個階段。
 */
export function createBattle(db, setup) {
  if (!setup || !Array.isArray(setup.players) || setup.players.length !== 2) throw new RuleError('需要兩位玩家')
  const firstPlayer = setup.firstPlayer === 1 ? 1 : 0

  /** 檢查一個階段的招式卡：4 張、不重複、屬於這隻寶可夢（FAQ），而且引擎能結算 */
  const checkMoves = (pokemon, moves) => {
    if (!Array.isArray(moves) || moves.length !== MOVES_PER_BATTLE || new Set(moves).size !== MOVES_PER_BATTLE) {
      throw new RuleError(`必須選 ${MOVES_PER_BATTLE} 張不重複的招式卡`)
    }
    for (const id of moves) {
      const move = db.moves.get(id)
      if (!move) throw new RuleError(`找不到招式：${id}`)
      if (move.pokemon !== pokemon.id) throw new RuleError(`${move.nameJa} 不是 ${pokemon.nameJa} 的招式`)
      if (!isMoveSupported(move)) throw new RuleError(`尚未支援的招式：${move.nameJa}`)
    }
    return moves.some((id) => isEvolutionMove(db.moves.get(id)))
  }

  const players = setup.players.map((p) => {
    const pokemon = db.pokemon.get(p.pokemonId)
    if (!pokemon) throw new RuleError(`找不到寶可夢：${p.pokemonId}`)
    // 進化後的寶可夢不能直接上場（FAQ）
    if (Object.values(EVOLVES_TO).includes(pokemon.id)) throw new RuleError(`${pokemon.nameJa} 是進化後的寶可夢，不能用來開始對戰`)
    let canEvolve = checkMoves(pokemon, p.moves)
    if (!Array.isArray(p.dice) || p.dice.length !== BASE_ENERGY_DICE) throw new RuleError(`必須準備 ${BASE_ENERGY_DICE} 顆能量骰`)
    p.dice.forEach(validateDie)

    // 帶了「進化機會！」就要把下一個階段的招式卡與追加的能量骰準備好
    const stages = []
    let current = pokemon
    for (const stage of p.stages ?? []) {
      const next = db.pokemon.get(EVOLVES_TO[current.id])
      if (!next || stage.pokemonId !== next.id) throw new RuleError(`${current.nameJa} 的下一個進化階段不正確`)
      if (!canEvolve) throw new RuleError(`${current.nameJa} 沒有帶「進化チャンス！」，不需要準備進化後的招式`)
      canEvolve = checkMoves(next, stage.moves)
      stages.push({ pokemonId: next.id, moves: [...stage.moves] })
      current = next
    }
    if (canEvolve) throw new RuleError(`帶了「進化チャンス！」，必須準備 ${current.nameJa} 進化後的招式卡`)
    const extraDice = p.extraDice ?? []
    if (!Array.isArray(extraDice) || extraDice.length !== stages.length) throw new RuleError(`每進化一次要追加 1 顆能量骰，需要準備 ${stages.length} 顆`)
    extraDice.forEach(validateDie)

    return {
      pokemonId: pokemon.id,
      type: pokemon.type,
      weakness: pokemon.weakness,
      hp: pokemon.hp,
      maxHp: pokemon.hp,
      moves: [...p.moves],
      dice: structuredClone(p.dice),
      // 還沒用到的進化階段與追加能量骰；進化時各取出第一個
      stages,
      extraDice: structuredClone(extraDice),
      current: freshTurnMods(),
      next: freshTurnMods(),
      shield: freshShield(),
      lastTurn: null,
      moveDamageTakenLastOpponentTurn: 0,
    }
  })

  const state = { phase: 'chooseMove', turn: 1, active: firstPlayer, firstPlayer, players, pending: null, turnCtx: null, winner: null }
  beginTurn(state)
  return state
}

function beginTurn(state, { extra = false } = {}) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  me.current = me.next
  me.next = freshTurnMods()
  if (extra) {
    // 「再進行一次自己的回合」：對手的防禦只保護一個回合，已經用掉了（FAQ：シェルアタック × 進化チャンス！）；
    // 自己先前設下的防禦還沒輪到對手，要留著
    opp.shield = freshShield()
  } else {
    me.shield = freshShield() // 上一回合設下的防禦只保護到對手的回合結束
    opp.moveDamageTakenLastOpponentTurn = 0
  }
  state.phase = 'chooseMove'
  state.pending = null
  state.turnCtx = null
  // 對手上一回合用了「指定對手招式」：這個回合的招式由對手來選
  if (me.current.moveChosenByOpponent) {
    state.phase = 'decide'
    state.pending = { kind: 'pickOpponentMove', player: 1 - state.active }
  }
}

/** 現在該由哪一位玩家做決定。回合中途的選擇（例如要對手重擲）可能輪到非行動方。 */
export function deciderOf(state) {
  return state.pending?.player ?? state.active
}

function endTurn(state, { extra = false } = {}) {
  if (!extra) state.active = 1 - state.active
  state.turn += 1
  beginTurn(state, { extra })
}

/** 這個回合可擲的能量骰數量。先攻的第一回合少 1 顆，最少 0 顆。 */
export function energyDiceCount(state, player = state.active) {
  const p = state.players[player]
  // 基本顆數就是手上的能量骰：一般 3 顆，進化後 4 顆、5 顆
  return Math.max(0, p.dice.length + p.current.energyDelta - (state.turn === 1 ? 1 : 0))
}

/**
 * 可選的招式：不能和自己上一回合用的同名，也不能是被對手封住的那張。
 * 比的是招式名稱：進化後換了一組卡，但上一回合用過「進化チャンス！」就不能接著再用（FAQ）。
 */
export function legalMoves(state, player = state.active) {
  const p = state.players[player]
  return p.moves.filter((id) => id !== p.current.lockedMoveId && MOVE_NAMES.get(id) !== p.lastTurn?.moveName)
}

/**
 * 多擲的顆數：這個回合可擲的骰數超過手上的能量骰時，多出來的部分。
 * 做法是先把手上的骰子全部擲一次，看過結果後再由擲骰者從中選這麼多顆重擲，擲出的能量全部都算（FAQ）。
 */
export function extraDiceCount(state, player = state.active) {
  return Math.max(0, energyDiceCount(state, player) - state.players[player].dice.length)
}

/** 骰子對這個招式的用處：帶有還缺的指定能量的面越多越好，其次是能量總數（無色用得到） */
function rankDice(dice, wanted) {
  const score = (die) =>
    dieFaces(die).reduce((s, face) => s + face.filter((e) => wanted.has(e)).length * 10 + face.length, 0)
  return dice.map((die, i) => ({ i, s: score(die) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.i)
}

/**
 * 預設的擲骰選擇（第一次擲的那幾顆）：骰數比手上的少時留下對這個招式最有利的骰子；
 * 一樣多或更多時就是手上的每一顆各擲一次，多出來的顆數等擲完再選（見 defaultExtraSelection）。
 * 要擲哪幾顆由擲骰的人決定（FAQ），這裡只是沒指定時的合理預設。
 */
export function defaultDiceSelection(db, state, moveId, player = state.active) {
  const dice = state.players[player].dice
  const n = Math.min(energyDiceCount(state, player), dice.length)
  const wanted = new Set(db.moves.get(moveId).cost.filter((c) => c !== 'normal'))
  return rankDice(dice, wanted).slice(0, n).sort((a, b) => a - b)
}

/**
 * 多擲時預設要重擲哪幾顆：看已經擲出的能量還缺哪些指定類型，挑最容易補上的骰子。
 * 電腦對手用它；玩家沒有特別想法時也可以直接照這個選。
 */
export function defaultExtraSelection(db, state) {
  const ctx = state.turnCtx
  const dice = state.players[state.active].dice
  const have = ctx.stage.rolls.flatMap((r) => r.energies)
  const missing = new Set()
  for (const c of db.moves.get(ctx.moveId).cost) {
    if (c === 'normal') continue
    const i = have.indexOf(c)
    if (i >= 0) have.splice(i, 1)
    else missing.add(c)
  }
  const ranked = rankDice(dice, missing)
  return Array.from({ length: state.pending.count }, (_, k) => ranked[k % ranked.length])
}

/** 這一招有沒有依「擲出的能量數量」計算的效果（追加傷害、回復、減傷）；有的話多擲的骰子就算能量夠了也有用 */
const countsRolledEnergy = (move) => /"kind":"\w*PerEnergy"/.test(JSON.stringify(move))

/** @param {number} base 手上的能量骰顆數 */
function validateDiceSelection(selection, n, base) {
  if (!Array.isArray(selection) || selection.length !== n) throw new RuleError(`這個回合要擲 ${n} 顆能量骰`)
  if (!selection.every((i) => Number.isInteger(i) && i >= 0 && i < base)) throw new RuleError('能量骰編號錯誤')
  if (new Set(selection).size !== selection.length) throw new RuleError('同一顆能量骰不能重複擲')
}

/** 多擲時選的骰子：顆數要對；多擲的顆數不超過手上的骰數時，同一顆只能選一次 */
function validateExtraSelection(picks, count, base) {
  if (!Array.isArray(picks) || picks.length !== count || !picks.every((i) => Number.isInteger(i) && i >= 0 && i < base)) {
    throw new RuleError(`必須選 ${count} 顆要多擲的能量骰`)
  }
  const maxRepeat = Math.ceil(count / base)
  const counts = Array(base).fill(0)
  for (const i of picks) counts[i]++
  if (counts.some((c) => c > maxRepeat)) throw new RuleError('多擲時同一顆能量骰不能重複選')
}

// ── 動作 ──────────────────────────────────────────────────

/**
 * 動作一覽（player 必須是 deciderOf(state)）：
 *   useMove          { moveId, dice? }        選招式並擲骰（dice：骰數比手上少時要擲哪幾顆）
 *   extraEnergy      { dice: number[] }       多擲：看過第一次的結果後，選哪幾顆能量骰再擲一次（骰子的編號）
 *   pickOpponentMove { moveId }               替對手選這個回合的招式
 *   rerollEnergy     { dice: number[] }       指定對手擲出的哪幾顆能量骰要重擲（依擲出的順序編號）
 *   reroll / keepRoll                         重擲角色骰／保留目前結果
 *   lockMove         { moveId }               封鎖對手一個招式
 *   swapChips        { changes: [{ die, single, double }] }  更換晶片；空陣列表示不換
 *
 * @param {ReturnType<typeof buildDb>} db
 * @param {object} state createBattle 或上一次 applyAction 回傳的狀態（不會被修改）
 * @param {{ type: string, player: 0|1 }} action
 * @param {{ energy: (die: object) => string[], char: () => string }} roller
 * @returns {{ state: object, events: object[] }}
 */
export function applyAction(db, state, action, roller) {
  if (state.phase === 'finished') throw new RuleError('對戰已結束')
  if (action.player !== deciderOf(state)) throw new RuleError('現在不是你做決定的時候')
  const next = structuredClone(state)
  const events = []
  const kind = next.pending?.kind ?? null
  const me = next.players[next.active]
  const opp = next.players[1 - next.active]

  switch (action.type) {
    case 'useMove':
      if (next.phase !== 'chooseMove') throw new RuleError('現在不能選招式')
      startMove(db, next, action.moveId, action.dice, roller, events, null)
      break

    case 'pickOpponentMove':
      if (kind !== 'pickOpponentMove') throw new RuleError('現在不能替對手選招式')
      next.pending = null
      startMove(db, next, action.moveId, undefined, roller, events, action.player)
      break

    case 'extraEnergy': {
      if (kind !== 'extraEnergy') throw new RuleError('現在不能選多擲的能量骰')
      const stage = next.turnCtx.stage
      validateExtraSelection(action.dice, next.pending.count, me.dice.length)
      stage.added = action.dice.map((_, k) => stage.rolls.length + k)
      for (const i of action.dice) stage.rolls.push({ die: i, energies: roller.energy(me.dice[i]) })
      stage.extraLeft = 0
      next.pending = null
      advance(db, next, roller, events)
      break
    }

    case 'rerollEnergy': {
      if (kind !== 'rerollEnergy') throw new RuleError('現在不能指定重擲能量骰')
      const rolls = next.turnCtx.stage.rolls
      const picks = action.dice
      if (!Array.isArray(picks) || picks.length !== next.pending.count || new Set(picks).size !== picks.length
        || !picks.every((i) => Number.isInteger(i) && i >= 0 && i < rolls.length)) {
        throw new RuleError(`必須選 ${next.pending.count} 顆要重擲的能量骰`)
      }
      for (const i of picks) rolls[i].energies = roller.energy(me.dice[rolls[i].die])
      next.turnCtx.stage.rerolled = [...picks].sort((a, b) => a - b)
      next.pending = null
      advance(db, next, roller, events)
      break
    }

    case 'reroll':
    case 'keepRoll': {
      if (kind !== 'rerollChar') throw new RuleError('現在不能重擲角色骰')
      const ctx = next.turnCtx
      if (action.type === 'reroll') {
        // 重擲會取代原本的結果（FAQ：チャンスタックル）
        const face = roller.char()
        ctx.stage.faces[ctx.stage.faces.length - 1] = face
        ctx.rerollsLeft -= 1
        const move = db.moves.get(ctx.moveId)
        events.push({ type: 'charRoll', player: next.active, face, hit: move.dice.some((g) => g.faces.includes(face)), forced: false, reroll: true })
      } else {
        ctx.rerollsLeft = 0 // 可以不重擲，或重擲一次後就不再重擲（FAQ）
      }
      if (ctx.rerollsLeft > 0) {
        next.pending.left = ctx.rerollsLeft // 還有次數：看過新結果後再決定
      } else {
        next.pending = null
        advance(db, next, roller, events)
      }
      break
    }

    case 'lockMove':
      if (next.phase !== 'chooseLock') throw new RuleError('現在不能封鎖招式')
      if (!opp.moves.includes(action.moveId)) throw new RuleError('只能選對手的招式')
      opp.next.lockedMoveId = action.moveId
      events.push({ type: 'moveLocked', player: 1 - next.active, moveId: action.moveId })
      endTurn(next)
      break

    case 'swapChips': {
      if (kind !== 'swapChips') throw new RuleError('現在不能更換晶片')
      const changes = action.changes ?? []
      if (!Array.isArray(changes) || changes.length > next.pending.count || new Set(changes.map((c) => c.die)).size !== changes.length) {
        throw new RuleError(`最多更換 ${next.pending.count} 顆能量骰的晶片`)
      }
      for (const c of changes) {
        const die = me.dice[c.die]
        if (!die) throw new RuleError('能量骰編號錯誤')
        // 只能換晶片，固定面不能動（FAQ）
        const changed = { fixed: die.fixed, single: c.single, double: c.double }
        validateDie(changed)
        me.dice[c.die] = structuredClone(changed)
        events.push({ type: 'chipsSwapped', player: next.active, die: c.die })
      }
      endTurn(next)
      break
    }

    default:
      throw new RuleError(`未知的動作：${action.type}`)
  }
  return { state: next, events }
}

function startMove(db, state, moveId, dice, roller, events, chosenBy) {
  if (!legalMoves(state).includes(moveId)) throw new RuleError('這個回合不能使用這個招式')
  const me = state.players[state.active]
  // 「進化チャンス！」不擲能量骰
  const evolution = isEvolutionMove(db.moves.get(moveId))
  const n = evolution ? 0 : energyDiceCount(state)
  // 第一次擲的顆數最多就是手上的骰數；多出來的等擲完再選（extraEnergy）
  const first = Math.min(n, me.dice.length)
  const selection = evolution ? [] : (n < me.dice.length ? dice : null) ?? defaultDiceSelection(db, state, moveId)
  validateDiceSelection(selection, first, me.dice.length)

  state.phase = 'resolving'
  state.turnCtx = {
    moveId,
    selection,
    extra: evolution ? 0 : n - first,
    attempt: 0,
    stage: null,
    energySucceeded: false,
    lastEnergyCheckSucceeded: false,
    wantsLock: false,
    wantsSwap: 0,
    rerollsLeft: me.current.rerolls,
    energyRerollsLeft: me.current.rerollEnergy,
    extraTurn: false,
  }
  events.push({ type: 'moveChosen', player: state.active, moveId, diceCount: n, chosenBy, evolution })
  advance(db, state, roller, events)
}

/**
 * 推進一個回合的結算，直到回合結束或需要玩家做決定為止。
 * 進度記在 state.turnCtx.stage：null（還沒擲能量骰）→ energy（已擲，等檢定）→ char（已擲角色骰，等結算）。
 */
function advance(db, state, roller, events) {
  const ctx = state.turnCtx
  const move = db.moves.get(ctx.moveId)
  const me = state.players[state.active]
  const mods = me.current
  const pause = (pending) => {
    state.phase = 'decide'
    state.pending = pending
  }
  state.phase = 'resolving'

  if (isEvolutionMove(move)) resolveEvolution(db, state, move, roller, events)

  // 「再使用一次」會重跑整個流程，骰數維持不變（FAQ：エレキラッシュ）
  for (; !isEvolutionMove(move);) {
    if (!ctx.stage) {
      const rolls = ctx.selection.map((i) => ({ die: i, energies: roller.energy(me.dice[i]) }))
      // extraLeft：還沒選的多擲顆數；added：剛多擲出來的是 rolls 裡的哪幾筆（下一個事件帶出去後清掉）
      ctx.stage = { step: 'energy', rolls, rerolled: null, extraLeft: ctx.extra ?? 0, extraSkipped: 0, added: null, rerollAsked: false }
    }
    /** 把目前擲出的能量骰送給畫面；success 為 null 表示還沒檢定 */
    const emitRoll = (success) => {
      const stage = ctx.stage
      events.push({ type: 'energyRoll', player: state.active, rolls: structuredClone(stage.rolls), success, rerolled: stage.rerolled, added: stage.added, extraSkipped: stage.extraSkipped })
      stage.added = null
    }

    if (ctx.stage.step === 'energy' && ctx.stage.extraLeft > 0) {
      // 第一次擲出的能量已經夠了，而且這一招沒有「每擲出 1 個能量…」這種看能量數量的效果：
      // 再擲也不會改變結果，就不擲了，省一次選擇
      const enough = checkCost(move.cost, ctx.stage.rolls.flatMap((r) => r.energies))
      if (enough && !countsRolledEnergy(move)) {
        ctx.stage.extraSkipped = ctx.stage.extraLeft
        ctx.stage.extraLeft = 0
      } else {
        // 多擲：先讓擲骰者看過第一次的結果，再選哪幾顆重擲（FAQ：ヒートアップ、かえんチャージ）
        emitRoll(null)
        return pause({ kind: 'extraEnergy', player: state.active, count: ctx.stage.extraLeft })
      }
    }

    if (ctx.stage.step === 'energy' && !ctx.stage.rerollAsked) {
      ctx.stage.rerollAsked = true
      // 對手可以指定重擲的能量骰：不論這招成不成功都要重擲（FAQ：ジュエルフラッシュ），骰數不夠就能擲幾顆算幾顆
      const count = Math.min(ctx.energyRerollsLeft, ctx.stage.rolls.length)
      if (count > 0) {
        ctx.energyRerollsLeft = 0
        emitRoll(null)
        return pause({ kind: 'rerollEnergy', player: 1 - state.active, count })
      }
    }

    if (ctx.stage.step === 'energy') {
      const energies = ctx.stage.rolls.flatMap((r) => r.energies)
      const ok = checkCost(move.cost, energies)
      ctx.lastEnergyCheckSucceeded = ok
      if (ok) ctx.energySucceeded = true
      emitRoll(ok)
      if (!ok) {
        // 失敗時不做角色骰檢定，回合直接結束（FAQ）
        events.push({ type: 'moveFailed', player: state.active, moveId: move.id, reason: 'energy' })
        break
      }
      ctx.stage.faces = rollCharDice(state, move, roller, events)
      ctx.stage.step = 'char'
      // 可以重擲時先停下來問；方向被固定或不能擲骰時重擲沒有意義（FAQ：チャンスタックル × まっさかさま）
      const free = !mods.blockDice && !mods.forcedFace && !mods.ownLockedFace
      if (ctx.rerollsLeft > 0 && free && ctx.stage.faces.length > 0) {
        return pause({ kind: 'rerollChar', player: state.active, left: ctx.rerollsLeft })
      }
    }

    if (ctx.stage.step === 'char') {
      const r = resolveEffects(db, state, move, ctx.stage, roller, events)
      ctx.wantsLock ||= r.wantsLock
      ctx.wantsSwap = Math.max(ctx.wantsSwap, r.wantsSwap)
      if (decideWinner(state, events)) break
      if (!r.repeat || ctx.attempt >= MAX_CHAIN) break
      ctx.attempt += 1
      ctx.stage = null
    }
  }

  me.lastTurn = { moveId: ctx.moveId, moveName: move.nameJa, energySucceeded: ctx.energySucceeded, lastEnergyCheckSucceeded: ctx.lastEnergyCheckSucceeded }
  const { wantsLock, wantsSwap, extraTurn } = ctx
  state.turnCtx = null
  if (state.phase === 'finished') return
  if (wantsLock) {
    state.phase = 'chooseLock'
    state.pending = { kind: 'lockMove', player: state.active }
  } else if (wantsSwap > 0) {
    state.phase = 'decide'
    state.pending = { kind: 'swapChips', player: state.active, count: wantsSwap }
  } else {
    endTurn(state, { extra: !!extraTurn })
  }
}

/**
 * 「進化チャンス！」：不擲能量骰，進化骰與角色骰同時擲。
 * 進化骰擲出進化圖案就進化並 HP +30；角色骰命中時再進行一次自己的回合，進化失敗也算（卡面原文）。
 */
function resolveEvolution(db, state, move, roller, events) {
  const ctx = state.turnCtx
  const me = state.players[state.active]
  const mods = me.current
  // 進化失敗不算能量檢定失敗（FAQ：いやがらせベノム）
  ctx.lastEnergyCheckSucceeded = true

  const rolled = roller.evolution()
  events.push({ type: 'evolutionRoll', player: state.active, success: rolled })
  const faces = rollCharDice(state, move, roller, events)

  // 對手的效果讓這個招式失敗時，進化骰成功也不能進化（FAQ：あついえんまく、ねむりごな）
  if (mods.failOnFaces.some((f) => faces.includes(f))) {
    events.push({ type: 'moveFailed', player: state.active, moveId: move.id, reason: 'charDice' })
    return
  }

  const next = me.stages[0]
  if (rolled && next) {
    const from = me.pokemonId
    const to = db.pokemon.get(next.pokemonId)
    const bonus = move.baseEffects.find((e) => e.kind === 'evolve').hpBonus
    me.stages.shift()
    me.pokemonId = to.id
    me.type = to.type
    me.weakness = to.weakness
    me.maxHp = to.hp
    me.hp = Math.min(me.maxHp, me.hp + bonus)
    me.moves = [...next.moves]
    // 追加的能量骰加進來之後不能再換（FAQ）
    me.dice.push(me.extraDice.shift())
    events.push({ type: 'evolved', player: state.active, from, to: to.id, hp: me.hp, maxHp: me.maxHp, dice: me.dice.length })
  } else {
    events.push({ type: 'evolutionFailed', player: state.active })
  }

  const hit = faces.flatMap((face) => move.dice.find((g) => g.faces.includes(face))?.effects ?? [])
  if (hit.some((e) => e.kind === 'extraTurn')) {
    ctx.extraTurn = true
    events.push({ type: 'extraTurn', player: state.active })
  }
}

/** 雙方同時歸零時，使用招式的一方落敗（FAQ） */
function decideWinner(state, events) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  if (me.hp > 0 && opp.hp > 0) return false
  state.winner = me.hp <= 0 ? 1 - state.active : state.active
  state.phase = 'finished'
  state.pending = null
  events.push({ type: 'battleEnded', winner: state.winner })
  return true
}

function conditionMet(db, state, condition, roller, events) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  switch (condition.kind) {
    case 'selfHpAtMost':
      return me.hp <= condition.hp
    case 'opponentType':
      return opp.type === condition.type
    case 'opponentDice': {
      const face = roller.char()
      events.push({ type: 'opponentCharRoll', player: 1 - state.active, face, hit: condition.faces.includes(face) })
      return condition.faces.includes(face)
    }
    case 'prevOwnMoveEnergySucceeded':
      return !!me.lastTurn?.energySucceeded && db.moves.get(me.lastTurn.moveId).nameJa === condition.moveNameJa
    case 'prevOwnEnergyFailed':
      return !!me.lastTurn && !me.lastTurn.lastEnergyCheckSucceeded
    case 'prevOpponentEnergyFailed':
      return !!opp.lastTurn && !opp.lastTurn.lastEnergyCheckSucceeded
    case 'tookNoDamageLastOpponentTurn':
      // 對手還沒進行過回合時不成立（FAQ：先攻第一回合的パワフルスチール）
      return !!opp.lastTurn && me.moveDamageTakenLastOpponentTurn === 0
    default:
      throw new RuleError(`未知的條件：${condition.kind}`)
  }
}

/** 角色骰檢定：回傳擲出的方向（不能擲骰時是空陣列） */
function rollCharDice(state, move, roller, events) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  const mods = me.current
  const groupFor = (face) => move.dice.find((g) => g.faces.includes(face))
  const rollChar = () => {
    // 被對手固定方向優先於自己鎖定的方向（FAQ：しそくえんざん × まっさかさま）
    const face = mods.forcedFace ?? mods.ownLockedFace ?? roller.char()
    const group = groupFor(face)
    events.push({ type: 'charRoll', player: state.active, face, hit: !!group, forced: !!(mods.forcedFace ?? mods.ownLockedFace) })
    return { face, group }
  }

  if (mods.blockDice) {
    events.push({ type: 'charRollBlocked', player: state.active })
    return []
  }
  const charRolls = []
  const count = move.baseEffects.find((e) => e.kind === 'diceRolls')?.count ?? 1
  for (let i = 0; i < count; i++) charRolls.push(rollChar())
  // 「再擲一次，直到失敗」
  let last = charRolls[charRolls.length - 1]
  let chained = 0
  while (last.group?.effects.some((e) => e.kind === 'rerollDiceUntilFail') && chained < MAX_CHAIN) {
    const bonus = charRolls.reduce((s, r) => s + (r.group?.effects.find((e) => e.kind === 'damage')?.amount ?? 0), 0)
    if ((move.damage ?? 0) + bonus >= opp.hp + opp.shield.reduction) break
    last = rollChar()
    charRolls.push(last)
    chained++
  }
  return charRolls.map((r) => r.face)
}

/** 能量檢定成功、角色骰也擲完之後，結算招式的全部效果 */
function resolveEffects(db, state, move, stage, roller, events) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  const mods = me.current
  const result = { repeat: false, wantsLock: false, wantsSwap: 0 }
  const energies = stage.rolls.flatMap((r) => r.energies)
  const faces = stage.faces
  const applied = [
    ...move.baseEffects,
    ...faces.flatMap((face) => move.dice.find((g) => g.faces.includes(face))?.effects ?? []),
  ]

  if (applied.some((e) => e.kind === 'fail') || mods.failOnFaces.some((f) => faces.includes(f))) {
    events.push({ type: 'moveFailed', player: state.active, moveId: move.id, reason: 'charDice' })
    return result
  }

  // 3. 結算效果
  const count = (type) => energies.filter((e) => e === type).length
  let damage = move.damage ?? 0
  let multiplier = 1
  let useWeakness = true
  let selfDamage = 0
  let cancelSelfDamage = false
  let heal = 0

  for (const e of applied) {
    if (e.condition && !conditionMet(db, state, e.condition, roller, events)) continue
    switch (e.kind) {
      case 'damage':
      case 'damageFixed':
      case 'damagePerSuccess':
        damage += e.amount
        break
      case 'damagePerEnergy':
        damage += e.amount * count(e.energy)
        break
      case 'damageMultiplier':
        multiplier *= e.factor
        break
      case 'damagePerOpponentDice':
        for (let i = 0; i < e.rolls; i++) {
          const face = roller.char()
          const hit = e.faces.includes(face)
          events.push({ type: 'opponentCharRoll', player: 1 - state.active, face, hit })
          if (hit) damage += e.amount
        }
        break
      case 'damageByOpponentEnergy': {
        const oppRolls = opp.dice.slice(0, e.dice).map((die, i) => ({ die: i, energies: roller.energy(die) }))
        events.push({ type: 'opponentEnergyRoll', player: 1 - state.active, rolls: oppRolls })
        const tally = {}
        for (const en of oppRolls.flatMap((r) => r.energies)) tally[en] = (tally[en] || 0) + 1
        damage += e.amount * Math.max(0, ...Object.values(tally))
        break
      }
      case 'copyOpponentLastMoveDamage':
        // 複製的是卡面寫的傷害，不含角色骰效果
        damage += (opp.lastTurn && db.moves.get(opp.lastTurn.moveId).damage) || 0
        break
      case 'selfDamage':
        selfDamage += e.amount
        break
      case 'cancelSelfDamage':
        cancelSelfDamage = true
        break
      case 'noWeakness':
        useWeakness = false
        break
      case 'heal':
        heal += e.amount === 'full' ? me.maxHp : e.amount
        break
      case 'healPerEnergy':
        heal += e.amount * count(e.energy)
        break
      case 'damageReduction':
        me.shield.reduction += e.amount
        break
      case 'damageReductionPerEnergy':
        me.shield.reduction += e.amount * count(e.energy)
        break
      case 'immunity':
        me.shield.immunity.push({ threshold: e.threshold ?? null, faces: e.whenOpponentDice ?? null })
        break
      case 'energyDice':
        ;(e.target === 'self' ? me : opp).next.energyDelta += e.delta
        break
      case 'lockMove':
        result.wantsLock = true
        break
      case 'blockOpponentDice':
        opp.next.blockDice = true
        break
      case 'forceOpponentDiceFace':
        opp.next.forcedFace = e.face
        break
      case 'opponentMoveFailsOnDice':
        opp.next.failOnFaces.push(...e.faces)
        break
      case 'lockOwnDiceFace':
        me.next.ownLockedFace = faces[faces.length - 1]
        break
      case 'rerollDice':
        // 卡面的「1 次」會被角色骰效果的「改為 2 次」取代
        me.next.rerolls = e.replacesBase ? e.count : Math.max(me.next.rerolls, e.count)
        break
      case 'rerollOpponentEnergy':
        opp.next.rerollEnergy += e.count
        break
      case 'chooseOpponentMove':
        opp.next.moveChosenByOpponent = true
        break
      case 'swapChips':
        result.wantsSwap = Math.max(result.wantsSwap, e.count)
        break
      case 'repeatMove':
        result.repeat = true
        break
      case 'diceRolls':
      case 'rerollDiceUntilFail':
        break // 已在角色骰檢定處理
      default:
        throw new RuleError(`尚未支援的效果：${e.kind}`)
    }
  }

  // 4. 傷害：招式傷害與角色骰追加合計後才算弱點（FAQ），再扣對手的減傷
  let dealt = damage * multiplier
  const weakness = dealt > 0 && useWeakness && move.type === opp.weakness
  if (weakness) dealt += WEAKNESS_BONUS
  const beforeShield = dealt
  dealt = Math.max(0, dealt - opp.shield.reduction)
  for (const imm of opp.shield.immunity) {
    if (imm.faces) {
      // 擲了多次時，只要有一次出現指定方向就免傷（FAQ：ふわふわひこう × ハリケーンテール）
      if (imm.faces.some((f) => faces.includes(f))) dealt = 0
    } else if (imm.threshold != null) {
      if (dealt <= imm.threshold) dealt = 0
    } else {
      dealt = 0
    }
  }

  if (beforeShield > 0 || dealt > 0) {
    opp.hp -= dealt
    opp.moveDamageTakenLastOpponentTurn += dealt
    events.push({ type: 'damage', target: 1 - state.active, amount: dealt, weakness, blocked: beforeShield - dealt })
  }
  if (heal > 0) {
    const before = me.hp
    me.hp = Math.min(me.maxHp, me.hp + heal) // 不能超過角色卡的最大 HP（FAQ）
    events.push({ type: 'heal', target: state.active, amount: me.hp - before })
  }
  if (selfDamage > 0 && !cancelSelfDamage) {
    me.hp -= selfDamage
    events.push({ type: 'selfDamage', target: state.active, amount: selfDamage })
  }
  return result
}
