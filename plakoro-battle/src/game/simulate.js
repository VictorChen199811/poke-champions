// 勝率模擬：讓兩隻寶可夢由電腦操作對打很多場，統計勝率。
// 由 scripts/simulate-matchups.mjs 離線執行，結果存在 src/data/matchups.json，網頁只讀結果。
import { createBattle, applyAction, createRoller, deciderOf } from '../engine/index.js'
import { chooseAiAction, randomSetupFor } from './ai.js'

/** 一場最多走幾個動作，超過就當平手不計（正常一場不到 100 個） */
const MAX_ACTIONS = 1000

/** 可重現的亂數（mulberry32），同一個種子每次結果都一樣 */
export function seededRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 兩份配置打一場。回傳勝方（0／1，平手為 null）與回合數。
 * level 可以是一個難度（雙方相同），或 [玩家 0 的難度, 玩家 1 的難度]
 */
export function simulateGame(setups, firstPlayer, level, rng) {
  let state = createBattle({ players: setups, firstPlayer })
  const roller = createRoller(rng)
  const levels = Array.isArray(level) ? level : [level, level]
  for (let i = 0; i < MAX_ACTIONS && state.phase !== 'finished'; i++) {
    state = applyAction(state, chooseAiAction(state, levels[deciderOf(state)], rng), roller).state
  }
  return { winner: state.phase === 'finished' ? state.winner : null, turns: state.turn }
}

/**
 * a 對 b 打 games 場，先後攻各半；每場雙方都重新隨機挑 4 招、自動配骰子。
 * @returns {{ games: number, aWins: number, firstGames: number, firstWins: number, turns: number, moves: Record<string, Record<string, [number, number]>> }}
 *   firstWins 是先攻方贏的場數；moves[pokemonId][moveId] = [帶這招的場數, 其中贏的場數]
 */
export function simulatePair(a, b, { games, level = 'normal', seed = 1 }) {
  const rng = seededRng(seed)
  const out = { games: 0, aWins: 0, firstGames: 0, firstWins: 0, turns: 0, moves: { [a.id]: {}, [b.id]: {} } }
  const tally = (pokemonId, moves, won) => {
    for (const m of moves) {
      const row = (out.moves[pokemonId][m] ??= [0, 0])
      row[0]++
      if (won) row[1]++
    }
  }
  for (let i = 0; i < games; i++) {
    const setups = [randomSetupFor(a, rng), randomSetupFor(b, rng)]
    const first = i % 2
    const { winner, turns } = simulateGame(setups, first, level, rng)
    if (winner === null) continue
    out.games++
    out.turns += turns
    if (winner === 0) out.aWins++
    out.firstGames++
    if (winner === first) out.firstWins++
    tally(a.id, setups[0].moves, winner === 0)
    tally(b.id, setups[1].moves, winner === 1)
  }
  return out
}
