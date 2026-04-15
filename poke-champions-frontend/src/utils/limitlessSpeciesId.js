/**
 * 將圖鑑／隊伍中的寶可夢物件對應到 Limitless decklist 的 species id（小寫 slug）。
 * 無法 100% 對齊所有型態，雙 Mega 等已做常見特例。
 */
export function limitlessSpeciesIdFromPokemon(p) {
  if (!p?.apiName) return ''
  const slug = String(p.apiName).toLowerCase().replace(/_/g, '-')
  if (!p.isMega) return slug

  // apiName 本身已含 -mega 時直接回傳，避免重複附加 -mega
  if (slug.includes('-mega')) return slug

  const formSuffix = (p.formId || '').split('-')[1] || ''

  if (slug === 'charizard') {
    if (formSuffix === '002') return 'charizard-mega-x'
    if (formSuffix === '003') return 'charizard-mega-y'
    return 'charizard-mega-x'
  }
  if (slug === 'mewtwo') {
    if (formSuffix === '001') return 'mewtwo-mega-x'
    if (formSuffix === '002') return 'mewtwo-mega-y'
    return 'mewtwo-mega-x'
  }

  return `${slug}-mega`
}

/**
 * 由圖鑑名冊建立 Limitless species id → 寶可夢物件（每個 slug 只保留第一次出現，供隊友列顯示多語名）。
 */
export function buildPokemonByLimitlessSlugMap(roster) {
  const map = new Map()
  if (!Array.isArray(roster)) return map
  for (const p of roster) {
    const slug = limitlessSpeciesIdFromPokemon(p)
    if (!slug) continue
    const k = slug.toLowerCase()
    if (!map.has(k)) map.set(k, p)
  }
  return map
}
