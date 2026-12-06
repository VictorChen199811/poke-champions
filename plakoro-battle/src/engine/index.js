// 綁定站內卡片資料的引擎入口。伺服器端可改用 buildDb 自行注入資料。
import cards from '../data/cards.json'
import * as engine from './engine.js'

export * from './engine.js'

export const db = engine.buildDb(cards)

export const createBattle = (setup) => engine.createBattle(db, setup)
export const applyAction = (state, action, roller) => engine.applyAction(db, state, action, roller)
export const defaultDiceSelection = (state, moveId, player) => engine.defaultDiceSelection(db, state, moveId, player)

/** 第一批開放、且引擎已能結算的寶可夢與招式 */
export function playablePokemon() {
  return cards.pokemon
    .filter((p) => p.firstBatch)
    .map((p) => ({
      ...p,
      moves: cards.moves.filter((m) => m.firstBatch && m.pokemon === p.id && engine.isMoveSupported(m)),
    }))
}
