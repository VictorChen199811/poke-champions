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
