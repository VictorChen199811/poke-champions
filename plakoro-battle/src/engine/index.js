// 綁定站內卡片資料的引擎入口。伺服器端可改用 buildDb 自行注入資料。
import cards from '../data/cards.json'
import * as engine from './engine.js'

export * from './engine.js'

export const db = engine.buildDb(cards)

export const createBattle = (setup) => engine.createBattle(db, setup)
export const applyAction = (state, action, roller) => engine.applyAction(db, state, action, roller)
export const defaultDiceSelection = (state, moveId, player) => engine.defaultDiceSelection(db, state, moveId, player)
export const defaultExtraSelection = (state) => engine.defaultExtraSelection(db, state)

/**
 * 可以拿來對戰的寶可夢與招式：
 * - 進化後的寶可夢（角色卡 HP 高於 120）不能直接上場（FAQ），進化規則也還沒支援；
 * - 只列引擎已能結算的招式，至少要有 4 張才能組成一套。
 */
export function playablePokemon() {
  return cards.pokemon
    .filter((p) => p.hp === 120)
    .map((p) => ({ ...p, moves: cards.moves.filter((m) => m.pokemon === p.id && engine.isMoveSupported(m)) }))
    .filter((p) => p.moves.length >= engine.MOVES_PER_BATTLE)
}
