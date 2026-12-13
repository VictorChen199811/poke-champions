/**
 * GA4 核心功能事件（Phase 8A）。事件名稱、參數與觸發時機的說明在 docs/analytics-events.md，
 * 新增或修改事件時兩邊一起改。
 *
 * 三條規則都在 trackEvent 裡強制執行，呼叫端不用各自判斷：
 * 1. 使用者沒有同意分析（poke-consent !== 'granted'）就不送。
 * 2. 只送 EVENT_PARAMS 列出的事件與參數，其餘丟掉。
 * 3. 字串值只接受代碼格式（apiName、slug、列舉值）；使用者輸入的文字、隊伍名稱等不會通過。
 */
import { CONSENT_STORAGE_KEY } from '../composables/useConsent'

/** 事件 → 允許的參數。site_locale、debug_mode 由 trackEvent 自動加上。 */
export const EVENT_PARAMS = Object.freeze({
  pokemon_search: ['search_location', 'query_length', 'query_script', 'result_count'],
  advanced_filter_apply: [
    'filter_types', 'filter_count', 'type', 'type2', 'move', 'ability', 'sort', 'result_count', 'apply_source',
  ],
  pokemon_detail_view: ['pokemon', 'is_mega', 'tab'],
  damage_calculate: ['attacker', 'defender', 'move', 'battle_format', 'is_immune', 'calc_source'],
  speed_compare: ['ally_count', 'foe_count', 'sort_metric'],
  team_create: ['method'],
  team_save: ['method', 'member_count', 'battle_format', 'visibility', 'has_rental_code'],
  team_share: ['method', 'member_count'],
  content_share: ['content_type', 'method'],
  guide_read: ['guide_slug'],
  language_switch: ['from_locale', 'to_locale'],
})

const SITE_LOCALES = ['zh-TW', 'en', 'ja']
const DEBUG_KEY = 'poke-ga-debug'
/** 代碼格式：英數開頭，之後可含 _ - . ,（filter_types 用逗號串接），最長 100 字 */
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.,-]{0,99}$/

function hasAnalyticsConsent() {
  try {
    return localStorage.getItem(CONSENT_STORAGE_KEY) === 'granted'
  } catch {
    return false
  }
}

function siteLocale() {
  if (typeof window === 'undefined') return undefined
  const fromPath = window.location?.pathname?.split('/')[1]
  return SITE_LOCALES.includes(fromPath) ? fromPath : undefined
}

/** 導覽時保存 DebugView 開關，避免頁面同步篩選網址時清掉查詢參數。 */
export function captureGaDebug(search = typeof window === 'undefined' ? '' : window.location.search) {
  try {
    const flag = new URLSearchParams(search).get('ga_debug')
    if (flag === '1') sessionStorage.setItem(DEBUG_KEY, '1')
    else if (flag === '0') sessionStorage.removeItem(DEBUG_KEY)
  } catch {
    // 儲存空間無法使用時維持一般事件。
  }
}

function isDebugMode() {
  try {
    return sessionStorage.getItem(DEBUG_KEY) === '1'
  } catch { return false }
}

/** 只留允許的參數；值不是布林、有限數字或代碼格式字串就丟掉 */
export function sanitizeParams(name, params = {}) {
  const allowed = EVENT_PARAMS[name]
  if (!allowed) return null
  const clean = {}
  for (const key of allowed) {
    const value = params[key]
    if (typeof value === 'boolean') clean[key] = value
    else if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value
    else if (typeof value === 'string' && CODE_PATTERN.test(value)) clean[key] = value
  }
  return clean
}

/**
 * 送出一個核心事件。回傳實際送出的參數；沒送（未同意、事件不在表內、gtag 不存在）回傳 null。
 */
export function trackEvent(name, params) {
  const clean = sanitizeParams(name, params)
  if (!clean) {
    if (import.meta.env?.DEV) console.warn(`[analytics] 未登記的事件：${name}`)
    return null
  }
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return null
  if (!hasAnalyticsConsent()) return null
  if (window.location.pathname.startsWith('/admin')) return null

  const locale = siteLocale()
  if (locale) clean.site_locale = locale
  if (isDebugMode()) clean.debug_mode = true
  window.gtag('event', name, clean)
  return clean
}

/**
 * 搜尋字串的文字種類。只回報種類與長度，不回報內容。
 * kana：含平假名／片假名；han：含漢字（無假名）；latin：只有英數；other：其他。
 */
export function queryScript(text) {
  const s = String(text || '').trim()
  if (!s) return 'none'
  if (/[぀-ヿｦ-ﾟ]/.test(s)) return 'kana'
  if (/[㐀-鿿]/.test(s)) return 'han'
  if (/^[\x20-\x7e]+$/.test(s)) return 'latin'
  return 'other'
}

/**
 * 給「即時計算／即時篩選」用的追蹤器：狀態停止變動 delay 毫秒後才送，
 * 而且同一個 key 連續出現只送一次，避免拖拉滑桿或逐字輸入時洗出一堆事件。
 *
 * schedule(key, send)：key 為 null／空字串時取消等待中的事件並重設去重。
 */
export function createSettledTracker(delay = 1500) {
  let timer = null
  let lastKey = null
  function cancel() {
    clearTimeout(timer)
    timer = null
  }
  return {
    schedule(key, send) {
      cancel()
      if (!key) {
        lastKey = null
        return
      }
      if (key === lastKey) return
      timer = setTimeout(() => {
        timer = null
        lastKey = key
        send()
      }, delay)
    },
    cancel,
  }
}
