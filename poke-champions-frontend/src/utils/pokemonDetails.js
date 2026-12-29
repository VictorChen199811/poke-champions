/**
 * 把批次端點 GET /api/roster/pokemon/details 的回應展開成逐隻端點的形狀。
 * 批次回應把招式、特性的完整欄位放在字典裡，每隻寶可夢只列 slug 與關聯欄位：
 *   { moves: { slug: 招式 }, abilities: { slug: 特性 },
 *     pokemon: { apiName: { matchup, moves: [{ name, source, verified }], abilities: [{ name, slot, hidden }] } } }
 * 回傳 Map(apiName → { matchup, moves, abilities })；字典裡找不到的 slug 會略過。回應形狀不對時丟出錯誤。
 */
export function expandPokemonDetailsBatch(batch) {
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!isObject(batch) || !isObject(batch.pokemon)) throw new Error('批次回應缺少 pokemon')
  const moveDict = isObject(batch.moves) ? batch.moves : {}
  const abilityDict = isObject(batch.abilities) ? batch.abilities : {}
  const expand = (links, dict) =>
    (Array.isArray(links) ? links : [])
      .filter((link) => link && Object.hasOwn(dict, link.name))
      .map((link) => ({ ...dict[link.name], ...link }))

  const result = new Map()
  for (const [apiName, entry] of Object.entries(batch.pokemon)) {
    if (!isObject(entry)) continue
    result.set(apiName, {
      matchup: isObject(entry.matchup) ? entry.matchup : null,
      moves: expand(entry.moves, moveDict),
      abilities: expand(entry.abilities, abilityDict),
    })
  }
  return result
}
