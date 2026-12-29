/**
 * 社群分享（Phase 7B）：分享網址的來源參數、X 的投稿連結、系統分享。
 *
 * 來源參數讓 GA4 能分辨「從分享連結進站」的流量：
 *   utm_source   x ／ copy_link ／ native_share
 *   utm_medium   social（X）／ share（其餘）
 *   utm_campaign share_<內容類型>，例如 share_team、share_damage_calc
 * 只放這三個固定代碼，不放隊伍名稱、代碼或任何使用者輸入的內容。
 */

export const SHARE_CONTENT_TYPES = Object.freeze(['team', 'damage_calc', 'speed_compare', 'pokemon_search'])
export const SHARE_METHODS = Object.freeze(['x', 'copy_link', 'native'])

const SOURCE_BY_METHOD = Object.freeze({
  x: { utm_source: 'x', utm_medium: 'social' },
  copy_link: { utm_source: 'copy_link', utm_medium: 'share' },
  native: { utm_source: 'native_share', utm_medium: 'share' },
})

// Never include an arbitrary UTM value in analytics, even on a crafted link.
export function shareAttribution(query, type) {
  if (!SHARE_CONTENT_TYPES.includes(type) || query.utm_campaign !== 'share_' + type) return ''
  const source = Object.values(SOURCE_BY_METHOD).find(s =>
    s.utm_source === query.utm_source && s.utm_medium === query.utm_medium)
  return source ? '?' + new URLSearchParams({ ...source, utm_campaign: 'share_' + type }) : ''
}

// Only a current public team may prefill identifying fields or offer a card link.
export function teamCardDefaults(team, url) {
  if (team?.isPublic !== true || team.expired !== false) {
    return { initialTitle: '', initialTeamId: '', shareUrl: '' }
  }
  return { initialTitle: team.title || '', initialTeamId: team.rentalCode || '', shareUrl: url }
}

/** 各語言在 X 上常用的標籤（不含 #） */
export const SHARE_HASHTAGS = Object.freeze({
  ja: ['ポケモンチャンピオンズ', 'ポケチャン'],
  'zh-TW': ['PokemonChampions'],
  en: ['PokemonChampions'],
})

export function shareHashtags(locale) {
  return SHARE_HASHTAGS[locale] || SHARE_HASHTAGS.en
}

/**
 * 在網址加上來源參數。僅工具保留查詢參數（篩選條件、?calc= 等），移除片段；已有的 utm_* 會被這次的分享方式取代。
 * method 或 contentType 不在清單內時原樣回傳，不加任何參數。
 */
export function withShareSource(url, method, contentType) {
  const source = SHARE_METHODS.includes(method) && SOURCE_BY_METHOD[method]
  if (!url || !source || !SHARE_CONTENT_TYPES.includes(contentType)) return url || ''
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return url
  }
  parsed.hash = ''
  if (contentType === 'team') parsed.search = ''
  for (const key of [...parsed.searchParams.keys()]) {
    if (key.startsWith('utm_')) parsed.searchParams.delete(key)
  }
  parsed.searchParams.set('utm_source', source.utm_source)
  parsed.searchParams.set('utm_medium', source.utm_medium)
  parsed.searchParams.set('utm_campaign', `share_${contentType}`)
  return parsed.toString()
}

/** X 的投稿畫面連結。text、url、hashtags 都可省略；hashtags 是不含 # 的陣列。 */
export function xIntentUrl({ text = '', url = '', hashtags = [] } = {}) {
  const params = new URLSearchParams()
  if (text) params.set('text', text)
  if (url) params.set('url', url)
  const tags = hashtags.map((tag) => String(tag).replace(/^#/, '').trim()).filter(Boolean)
  if (tags.length) params.set('hashtags', tags.join(','))
  return `https://x.com/intent/post?${params.toString()}`
}

/** 目前裝置是否適合用系統分享面板（觸控裝置且瀏覽器支援） */
export function canNativeShare() {
  return typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(pointer: coarse)').matches)
}

/**
 * 用系統分享面板分享圖片或連結。回傳 'shared' | 'cancelled' | 'unsupported'。
 * 使用者關掉面板算 cancelled，不當成錯誤。
 */
export async function nativeShare(data) {
  if (!data || typeof navigator === 'undefined' || typeof navigator.share !== 'function') return 'unsupported'
  try {
    await navigator.share(data)
    return 'shared'
  } catch (err) {
    return err?.name === 'AbortError' ? 'cancelled' : 'unsupported'
  }
}
