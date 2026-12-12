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

/** Match every query word across any of the supplied names. Prefix hits sort first. */
export function searchMatchRank(names, query) {
  const tokens = normalizeSearchKeyword(query).split(/\s+/).filter(Boolean)
  if (!tokens.length) return -1
  const normalizedNames = names.map(normalizeSearchKeyword)
  if (!tokens.every((token) => normalizedNames.some((name) => name.includes(token)))) return -1
  return normalizedNames.some((name) => name.startsWith(tokens[0])) ? 0 : 1
}
