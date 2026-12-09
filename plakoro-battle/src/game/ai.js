// 電腦對手。不另外寫一套估算公式，而是直接拿引擎把每個選項試打很多次，挑平均結果最好的。
import { findDoubleChip } from './chips.js'
import { db, applyAction, legalMoves, createRoller, playablePokemon, deciderOf, isEvolutionMove, defaultExtraSelection, CONVEX_TYPES, CONCAVE_TYPES } from '../engine/index.js'
import { energySuccessRate } from './probability.js'

const pick = (list, rng) => list[Math.floor(rng() * list.length)]

/** 試打 trials 次後，這個動作對 player 的平均價值：打掉對手的 HP − 自己損失的 HP，分出勝負另外加減分 */
function evaluate(state, action, player, trials, rng, charWeights) {
  const roller = createRoller(rng, charWeights)
  const before = state.players.map((p) => p.hp)
  let total = 0
  for (let i = 0; i < trials; i++) {
    let { state: s } = applyAction(state, action, roller)
    // 試打到「多擲要選哪幾顆」時照預設的選法接著打完，才比得出這一招真正的價值
    while (s.pending?.kind === 'extraEnergy' && s.pending.player === player) {
      s = applyAction(s, { type: 'extraEnergy', player, dice: defaultExtraSelection(s) }, roller).state
    }
    let score = before[1 - player] - s.players[1 - player].hp - (before[player] - s.players[player].hp)
    if (s.phase === 'finished') score += s.winner === player ? 500 : -500
    // 下一回合的骰數優勢也值一點分
    score += (s.players[player].next.energyDelta - s.players[1 - player].next.energyDelta) * 8
    total += score
  }
  return total / trials
}

/**
 * @param {object} state
 * @param {'easy' | 'normal' | 'hard'} level easy 隨機出招；normal 與 hard 用試打挑招，hard 試打次數較多
 * @param {() => number} [rng]
 */
export function chooseAiAction(state, level = 'normal', rng = Math.random, charWeights) {
  const player = deciderOf(state)
  const opp = state.players[1 - player]
  const kind = state.pending?.kind

  if (kind === 'rerollChar') {
    // 沒命中任何一組效果才重擲
    const ctx = state.turnCtx
    const face = ctx.stage.faces[ctx.stage.faces.length - 1]
    const hit = db.moves.get(ctx.moveId).dice.some((g) => g.faces.includes(face) && !g.effects.some((e) => e.kind === 'fail'))
    // 簡單難度有一半機率忘了重擲
    const reroll = !hit && (level !== 'easy' || rng() < 0.5)
    return { type: reroll ? 'reroll' : 'keepRoll', player }
  }

  if (kind === 'extraEnergy') {
    // 多擲：看還缺什麼能量，挑最容易補上的骰子；簡單難度隨便選
    const count = state.pending.count
    const base = state.players[player].dice.length
    const start = Math.floor(rng() * base)
    const dice = level === 'easy' ? Array.from({ length: count }, (_, k) => (start + k) % base) : defaultExtraSelection(state)
    return { type: 'extraEnergy', player, dice }
  }

  if (kind === 'rerollEnergy') {
    // 挑對對手這一招最有用的骰子叫他重擲
    const ctx = state.turnCtx
    const wanted = new Set(db.moves.get(ctx.moveId).cost.filter((c) => c !== 'normal'))
    const ranked = ctx.stage.rolls
      .map((r, i) => ({ i, s: r.energies.filter((e) => wanted.has(e)).length * 10 + r.energies.length + (level === 'easy' ? rng() * 30 : 0) }))
      .sort((a, b) => b.s - a.s)
    return { type: 'rerollEnergy', player, dice: ranked.slice(0, state.pending.count).map((r) => r.i) }
  }

  if (kind === 'pickOpponentMove') {
    // 替對手選最不容易成功、成功了也不痛的招式
    const target = state.players[state.active]
    const options = legalMoves(state, state.active)
    if (level === 'easy') return { type: 'pickOpponentMove', player, moveId: pick(options, rng) }
    const worth = (id) => {
      const m = db.moves.get(id)
      return energySuccessRate(target.dice, m.cost) * ((m.damage ?? 0) + 20)
    }
    return { type: 'pickOpponentMove', player, moveId: options.reduce((a, b) => (worth(b) < worth(a) ? b : a)) }
  }

  if (kind === 'swapChips') return { type: 'swapChips', player, changes: [] }

  if (kind === 'lockMove') {
    // 封住對手下一回合能用、而且傷害最高的招式
    const usable = opp.moves.filter((id) => id !== opp.lastTurn?.moveId)
    const best = level === 'easy'
      ? pick(usable, rng)
      : usable.reduce((a, b) => ((db.moves.get(b).damage ?? 0) > (db.moves.get(a).damage ?? 0) ? b : a))
    return { type: 'lockMove', player, moveId: best }
  }

  const options = legalMoves(state, player)
  if (level === 'easy') return { type: 'useMove', player, moveId: pick(options, rng) }

  const trials = level === 'hard' ? 240 : 60
  let bestId = options[0]
  let bestScore = -Infinity
  for (const moveId of options) {
    const score = evaluate(state, { type: 'useMove', player, moveId }, player, trials, rng, charWeights)
    if (score > bestScore) {
      bestScore = score
      bestId = moveId
    }
  }
  return { type: 'useMove', player, moveId: bestId }
}

/** 招式消耗裡出現最多的能量類型，由多到少 */
export function energyPriority(moveIds) {
  const tally = {}
  for (const id of moveIds) {
    for (const c of db.moves.get(id).cost) if (c !== 'normal') tally[c] = (tally[c] || 0) + 1
  }
  return Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([t]) => t)
}

/**
 * 依選好的招式自動配三顆能量骰：晶片以最常用的能量為主，第二常用的放一片雙能量晶片。
 * 固定面受半顆限制（凸面：草火水雷鋼；凹面：惡鬥超空），各挑招式最用得到的那一種，
 * 所以同一類型一顆骰最多 5 面。
 */
export function autoDice(moveIds) {
  const priority = energyPriority(moveIds)
  const [main = 'fire'] = priority
  const convex = priority.find((t) => CONVEX_TYPES.includes(t)) ?? CONVEX_TYPES[0]
  const concave = priority.find((t) => CONCAVE_TYPES.includes(t)) ?? CONCAVE_TYPES[0]
  // 雙能量晶片只用實際出過的組合：第二常用的能量若和主要能量沒有出過同一片，就退到下一個，都沒有就放兩半相同的
  const mixed = priority.slice(1).map((t) => findDoubleChip(main, t)).find(Boolean)
  const die = () => ({ fixed: [convex, concave], single: [main, main], double: [[main, main], mixed ? [...mixed] : [main, main]] })
  return [die(), die(), die()]
}

/** 電腦對手的隨機配置 */
export function randomSetup(rng = Math.random, excludePokemonId = null) {
  const pool = playablePokemon().filter((p) => p.id !== excludePokemonId)
  return randomSetupFor(pick(pool, rng), rng)
}

/** 指定寶可夢的隨機配置：隨機 4 招，骰子自動配（勝率模擬也用這個） */
export function randomSetupFor(pokemon, rng = Math.random) {
  // 電腦對手不走進化路線：不帶「進化機會！」，就不用另外準備進化後的招式與能量骰
  const moves = pokemon.moves.filter((m) => !isEvolutionMove(m)).map((m) => m.id)
  while (moves.length > 4) moves.splice(Math.floor(rng() * moves.length), 1)
  return { pokemonId: pokemon.id, moves, dice: autoDice(moves) }
}
