// 圖鑑用的資料整理：每隻寶可夢的招式依取得來源分組。
import cards from '../data/cards.json'
import { isMoveSupported, MOVES_PER_BATTLE } from '../engine/engine.js'

const movesByPokemon = new Map()
for (const m of cards.moves) {
  if (!movesByPokemon.has(m.pokemon)) movesByPokemon.set(m.pokemon, [])
  movesByPokemon.get(m.pokemon).push(m)
}

function build(p) {
  const moves = movesByPokemon.get(p.id) ?? []
  // 同一張卡可能收錄在多個商品（例如啟程套組與 DX 啟程套組），以整組商品當分組依據
  const groups = []
  for (const m of moves) {
    const key = m.products.join('+')
    let g = groups.find((x) => x.key === key)
    if (!g) groups.push((g = { key, products: m.products, moves: [] }))
    g.moves.push(m)
  }
  return {
    ...p,
    moves,
    groups,
    sourceCount: new Set(moves.flatMap((m) => m.products)).size,
    /** 對戰模擬目前開放的寶可夢 */
    playable: p.hp === 120 && moves.filter(isMoveSupported).length >= MOVES_PER_BATTLE,
  }
}

export const DEX = cards.pokemon.map(build)
export const dexById = new Map(DEX.map((p) => [p.id, p]))
export const DEX_TYPES = [...new Set(DEX.map((p) => p.type))]
export const DEX_STATS = {
  pokemon: DEX.length,
  moves: cards.moves.length,
  playable: DEX.filter((p) => p.playable).length,
}
