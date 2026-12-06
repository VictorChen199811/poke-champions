// PLAKORO 規則引擎。
//
// 純函式、不依賴 Vue 或瀏覽器 API：輸入「狀態 + 動作 + 擲骰器」，輸出「新狀態 + 事件」。
// 同一份程式碼會在瀏覽器（PVE）與伺服器（PVP，由伺服器擲骰）執行。
// 規則依據官方「あそびかた」與 FAQ；對應的 FAQ 案例見 __tests__/faq.test.js。

export const ENERGY_TYPES = ['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying']
export const FACES = ['stand', 'handstand', 'back', 'front', 'left', 'right']

export const BASE_ENERGY_DICE = 3
export const MOVES_PER_BATTLE = 4
export const WEAKNESS_BONUS = 20

/** 引擎目前能結算的效果。其餘（進化、重擲、指定對手招式、換晶片）需要額外的玩家決定，尚未支援。 */
export const SUPPORTED_EFFECTS = new Set([
  'damage', 'damageFixed', 'damagePerSuccess', 'damagePerEnergy', 'damageMultiplier',
  'damagePerOpponentDice', 'damageByOpponentEnergy', 'copyOpponentLastMoveDamage',
  'selfDamage', 'cancelSelfDamage', 'noWeakness',
  'heal', 'healPerEnergy',
  'damageReduction', 'damageReductionPerEnergy', 'immunity',
  'energyDice', 'diceRolls', 'rerollDiceUntilFail',
  'lockMove', 'blockOpponentDice', 'forceOpponentDiceFace', 'opponentMoveFailsOnDice',
  'fail', 'repeatMove', 'lockOwnDiceFace',
])

// 「失敗為止」類效果在角色骰方向被固定時不會自然結束，擲到足以擊倒對手就停（FAQ：サンダーチェイン × ころばす）
const MAX_CHAIN = 60

export class RuleError extends Error {}

// ── 資料索引 ──────────────────────────────────────────────

export function buildDb(cards) {
  const pokemon = new Map(cards.pokemon.map((p) => [p.id, p]))
  const moves = new Map(cards.moves.map((m) => [m.id, m]))
  return { pokemon, moves }
}

export const moveEffects = (move) => [...move.baseEffects, ...move.dice.flatMap((g) => g.effects)]

export const isMoveSupported = (move) =>
  move.cost.length > 0 && moveEffects(move).every((e) => SUPPORTED_EFFECTS.has(e.kind))

// ── 能量骰 ────────────────────────────────────────────────

/**
 * 一顆能量骰：2 個固定面 + 2 個單能量晶片 + 2 個雙能量晶片。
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
  // 兩個固定面來自公、母兩個半顆，類型不會相同
  if (die.fixed[0] === die.fixed[1]) throw new RuleError('兩個固定面的類型不能相同')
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
})

/** 在對手的下一個回合保護自己的效果 */
const freshShield = () => ({ reduction: 0, immunity: [] })

/**
 * @param {ReturnType<typeof buildDb>} db
 * @param {{ players: { pokemonId: string, moves: string[], dice: object[] }[], firstPlayer?: 0 | 1 }} setup
 */
export function createBattle(db, setup) {
  if (!setup || !Array.isArray(setup.players) || setup.players.length !== 2) throw new RuleError('需要兩位玩家')
  const firstPlayer = setup.firstPlayer === 1 ? 1 : 0

  const players = setup.players.map((p) => {
    const pokemon = db.pokemon.get(p.pokemonId)
    if (!pokemon) throw new RuleError(`找不到寶可夢：${p.pokemonId}`)
    if (!Array.isArray(p.moves) || p.moves.length !== MOVES_PER_BATTLE || new Set(p.moves).size !== MOVES_PER_BATTLE) {
      throw new RuleError(`必須選 ${MOVES_PER_BATTLE} 張不重複的招式卡`)
    }
    for (const id of p.moves) {
      const move = db.moves.get(id)
      if (!move) throw new RuleError(`找不到招式：${id}`)
      if (move.pokemon !== pokemon.id) throw new RuleError(`${move.nameJa} 不是 ${pokemon.nameJa} 的招式`)
      if (!isMoveSupported(move)) throw new RuleError(`尚未支援的招式：${move.nameJa}`)
    }
    if (!Array.isArray(p.dice) || p.dice.length !== BASE_ENERGY_DICE) throw new RuleError(`必須準備 ${BASE_ENERGY_DICE} 顆能量骰`)
    p.dice.forEach(validateDie)

    return {
      pokemonId: pokemon.id,
      type: pokemon.type,
      weakness: pokemon.weakness,
      hp: pokemon.hp,
      maxHp: pokemon.hp,
      moves: [...p.moves],
      dice: structuredClone(p.dice),
      current: freshTurnMods(),
      next: freshTurnMods(),
      shield: freshShield(),
      lastTurn: null,
      moveDamageTakenLastOpponentTurn: 0,
    }
  })

  const state = { phase: 'chooseMove', turn: 1, active: firstPlayer, firstPlayer, players, pending: null, winner: null }
  beginTurn(state)
  return state
}

function beginTurn(state) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  me.current = me.next
  me.next = freshTurnMods()
  me.shield = freshShield() // 上一回合設下的防禦只保護到對手的回合結束
  opp.moveDamageTakenLastOpponentTurn = 0
  state.phase = 'chooseMove'
  state.pending = null
}

function endTurn(state) {
  state.active = 1 - state.active
  state.turn += 1
  beginTurn(state)
}

/** 這個回合可擲的能量骰數量。先攻的第一回合少 1 顆，最少 0 顆。 */
export function energyDiceCount(state, player = state.active) {
  const delta = state.players[player].current.energyDelta
  return Math.max(0, BASE_ENERGY_DICE + delta - (state.turn === 1 ? 1 : 0))
}

/** 可選的招式：不能和自己上一回合用的相同，也不能是被對手封住的那張 */
export function legalMoves(state, player = state.active) {
  const p = state.players[player]
  return p.moves.filter((id) => id !== p.lastTurn?.moveId && id !== p.current.lockedMoveId)
}

/**
 * 預設的擲骰選擇：骰數少於 3 時留下對這個招式最有利的骰子，多於 3 時把最有利的再擲一次。
 * 要擲哪幾顆由擲骰的人決定（FAQ），這裡只是沒指定時的合理預設。
 */
export function defaultDiceSelection(db, state, moveId, player = state.active) {
  const n = energyDiceCount(state, player)
  const move = db.moves.get(moveId)
  const wanted = new Set(move.cost.filter((c) => c !== 'normal'))
  const score = (die) =>
    dieFaces(die).reduce((s, face) => s + face.filter((e) => wanted.has(e)).length * 10 + face.length, 0)
  const ranked = state.players[player].dice
    .map((die, i) => ({ i, s: score(die) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.i)
  if (n <= BASE_ENERGY_DICE) return ranked.slice(0, n).sort((a, b) => a - b)
  const picks = [0, 1, 2]
  for (let k = 0; k < n - BASE_ENERGY_DICE; k++) picks.push(ranked[k % BASE_ENERGY_DICE])
  return picks
}

function validateDiceSelection(selection, n) {
  if (!Array.isArray(selection) || selection.length !== n) throw new RuleError(`這個回合要擲 ${n} 顆能量骰`)
  if (!selection.every((i) => Number.isInteger(i) && i >= 0 && i < BASE_ENERGY_DICE)) throw new RuleError('能量骰編號錯誤')
  const counts = [0, 0, 0]
  for (const i of selection) counts[i]++
  if (n <= BASE_ENERGY_DICE) {
    if (counts.some((c) => c > 1)) throw new RuleError('同一顆能量骰不能重複擲')
  } else {
    // 多擲的部分是「擲完 3 顆後，從中選幾顆再擲一次」
    const maxRepeat = 1 + Math.ceil((n - BASE_ENERGY_DICE) / BASE_ENERGY_DICE)
    if (counts.some((c) => c < 1 || c > maxRepeat)) throw new RuleError('多擲時必須先擲完 3 顆，再從中選擇追加')
  }
}

// ── 動作 ──────────────────────────────────────────────────

/**
 * @param {ReturnType<typeof buildDb>} db
 * @param {object} state createBattle 或上一次 applyAction 回傳的狀態（不會被修改）
 * @param {{ type: 'useMove', player: 0|1, moveId: string, dice?: number[] } | { type: 'lockMove', player: 0|1, moveId: string }} action
 * @param {{ energy: (die: object) => string[], char: () => string }} roller
 * @returns {{ state: object, events: object[] }}
 */
export function applyAction(db, state, action, roller) {
  if (state.phase === 'finished') throw new RuleError('對戰已結束')
  if (action.player !== state.active) throw new RuleError('現在不是你的回合')
  const next = structuredClone(state)
  const events = []

  if (action.type === 'useMove') {
    if (next.phase !== 'chooseMove') throw new RuleError('現在不能選招式')
    useMove(db, next, action, roller, events)
  } else if (action.type === 'lockMove') {
    if (next.phase !== 'chooseLock') throw new RuleError('現在不能封鎖招式')
    const opp = next.players[1 - next.active]
    if (!opp.moves.includes(action.moveId)) throw new RuleError('只能選對手的招式')
    opp.next.lockedMoveId = action.moveId
    events.push({ type: 'moveLocked', player: 1 - next.active, moveId: action.moveId })
    endTurn(next)
  } else {
    throw new RuleError(`未知的動作：${action.type}`)
  }
  return { state: next, events }
}

function useMove(db, state, action, roller, events) {
  const me = state.players[state.active]
  if (!legalMoves(state).includes(action.moveId)) throw new RuleError('這個回合不能使用這個招式')
  const move = db.moves.get(action.moveId)
  const n = energyDiceCount(state)
  const selection = action.dice ?? defaultDiceSelection(db, state, action.moveId)
  validateDiceSelection(selection, n)

  events.push({ type: 'moveChosen', player: state.active, moveId: move.id, diceCount: n })

  const turn = { moveId: move.id, energySucceeded: false, lastEnergyCheckSucceeded: false }
  let wantsLock = false
  // 「再使用一次」會重跑整個流程，骰數維持不變（FAQ：エレキラッシュ）
  for (let attempt = 0; attempt < MAX_CHAIN; attempt++) {
    const r = resolveAttempt(db, state, move, selection, roller, events)
    turn.lastEnergyCheckSucceeded = r.energyOk
    if (r.energyOk) turn.energySucceeded = true
    wantsLock ||= r.wantsLock
    if (decideWinner(state, events)) break
    if (!r.repeat) break
  }
  me.lastTurn = turn

  if (state.phase === 'finished') return
  if (wantsLock) {
    state.phase = 'chooseLock'
    state.pending = { kind: 'lockMove', player: state.active }
    return
  }
  endTurn(state)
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

function resolveAttempt(db, state, move, selection, roller, events) {
  const me = state.players[state.active]
  const opp = state.players[1 - state.active]
  const mods = me.current
  const result = { energyOk: false, repeat: false, wantsLock: false }

  // 1. 能量檢定
  const rolls = selection.map((i) => ({ die: i, energies: roller.energy(me.dice[i]) }))
  const energies = rolls.flatMap((r) => r.energies)
  result.energyOk = checkCost(move.cost, energies)
  events.push({ type: 'energyRoll', player: state.active, rolls, success: result.energyOk })
  if (!result.energyOk) {
    // 失敗時不做角色骰檢定，回合直接結束（FAQ）
    events.push({ type: 'moveFailed', player: state.active, moveId: move.id, reason: 'energy' })
    return result
  }

  // 2. 角色骰檢定
  const groupFor = (face) => move.dice.find((g) => g.faces.includes(face))
  const rollChar = () => {
    // 被對手固定方向優先於自己鎖定的方向（FAQ：しそくえんざん × まっさかさま）
    const face = mods.forcedFace ?? mods.ownLockedFace ?? roller.char()
    const group = groupFor(face)
    events.push({ type: 'charRoll', player: state.active, face, hit: !!group, forced: !!(mods.forcedFace ?? mods.ownLockedFace) })
    return { face, group }
  }

  const charRolls = []
  if (mods.blockDice) {
    events.push({ type: 'charRollBlocked', player: state.active })
  } else {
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
  }
  const faces = charRolls.map((r) => r.face)
  const applied = [...move.baseEffects, ...charRolls.flatMap((r) => r.group?.effects ?? [])]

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
