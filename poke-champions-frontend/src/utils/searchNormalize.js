export function normalizeSearchKeyword(value) {
  return String(value || '')
    .normalize('NFKC')
    // After width normalization, map hiragana to the corresponding katakana.
    .replace(/[ぁ-ゖゝゞ]/g, kana => String.fromCharCode(kana.charCodeAt(0) + 0x60))
    .toLowerCase()
    .trim()
}

export function includesNormalized(haystack, normalizedNeedle) {
  if (!normalizedNeedle) return true
  return normalizeSearchKeyword(haystack).includes(normalizedNeedle)
}

export function pokemonNameKeys(pokemon) {
  return [pokemon.displayName, pokemon.chineseName, pokemon.japaneseName, pokemon.apiName]
    .map(normalizeSearchKeyword)
}

function rankNames(normalizedNames, tokens) {
  if (!tokens.length || !tokens.every(token => normalizedNames.some(name => name.includes(token)))) return -1
  return normalizedNames.some(name => name.startsWith(tokens[0])) ? 0 : 1
}

/** Match every query word across any of the supplied names. Prefix hits sort first. */
export function searchMatchRank(names, query) {
  return rankNames(names.map(normalizeSearchKeyword), normalizeSearchKeyword(query).split(/\s+/).filter(Boolean))
}

/** Build once per sorted roster. Keep the original order within each rank. */
export function createPokemonSearch(roster) {
  const keys = roster.map(pokemonNameKeys)
  return (query, limit = 30) => {
    const normalized = normalizeSearchKeyword(query)
    if (!normalized || limit <= 0) return []
    const tokens = normalized.split(/\s+/)
    const starts = []
    const contains = []
    for (let i = 0; i < keys.length; i++) {
      const rank = rankNames(keys[i], tokens)
      if (rank === 0) {
        starts.push(roster[i])
        if (starts.length === limit) return starts
      } else if (rank === 1 && contains.length < limit) {
        contains.push(roster[i])
      }
    }
    return starts.concat(contains.slice(0, limit - starts.length))
  }
}
