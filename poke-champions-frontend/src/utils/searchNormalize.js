export function normalizeSearchKeyword(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
}

export function includesNormalized(haystack, normalizedNeedle) {
  if (!normalizedNeedle) return true
  return normalizeSearchKeyword(haystack).includes(normalizedNeedle)
}
