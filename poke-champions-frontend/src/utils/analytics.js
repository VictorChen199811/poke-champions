/**
 * GA4 核心功能事件（Phase 8A）。事件名稱、參數與觸發時機的說明在 docs/analytics-events.md，
 * 新增或修改事件時兩邊一起改。
 *
 * 三條規則都在 trackEvent 裡強制執行，呼叫端不用各自判斷：
 * 1. 使用者沒有同意分析（poke-consent !== 'granted'）就不送。
 * 2. 只送 EVENT_PARAMS 列出的事件與參數，其餘丟掉。
 * 3. 字串值只接受代碼格式（apiName、slug、列舉值）；使用者輸入的文字、隊伍名稱等不會通過。
 */
import { shareAttribution, SHARE_METHODS, SHARE_CONTENT_TYPES } from './share'
import { GUIDE_SLUGS, GUIDE_TOOLS } from '../constants/guides'
import { CONSENT_STORAGE_KEY } from '../composables/useConsent'
import { consentRevision } from './installSession'

const installEvents = {
  pwa_install_view: ['install_entry'],
  pwa_install_click: ['install_entry'],
  pwa_guide_view: ['install_entry'],
  pwa_prompt_result: ['install_entry', 'prompt_result'],
  pwa_installed: ['install_entry'],
  pwa_launch: [],
}
const modeEvents = new Set(['advice_view', 'damage_calculate', 'tactic_run', 'battle_settled'])

// An accepted prompt in a browser tab does not change its display mode.
function displayMode(browser) {
  const standalone = browser.navigator?.standalone === true ||
    browser.matchMedia?.('(display-mode: standalone), (display-mode: minimal-ui)')?.matches
  return standalone ? 'standalone' : 'browser'
}

/** 事件 → 允許的參數。site_locale、display_mode、debug_mode 由 trackEvent 自動加上。 */
export const EVENT_PARAMS = Object.freeze({
  ...installEvents,
  pokemon_search: ['search_location', 'query_length', 'query_script', 'result_count'],
  advanced_filter_apply: [
    'filter_types', 'filter_count', 'type', 'type2', 'move', 'ability', 'sort', 'result_count', 'apply_source',
  ],
  pokemon_detail_view: ['pokemon', 'is_mega', 'tab'],
  damage_calculate: ['attacker', 'defender', 'move', 'battle_format', 'is_immune', 'calc_source'],
  speed_compare: ['ally_count', 'foe_count', 'sort_metric'],
  team_create: ['method'],
  builder_enter: ['battle_format', 'initial_group'],
  team_complete: ['battle_format', 'initial_group', 'source'],
  advice_view: ['battle_format', 'source', 'status', 'initial_group'],
  tactic_run: ['battle_format', 'action'],
  battle_settled: ['battle_format'],
  team_gen_start: ['battle_format', 'member_count'],
  team_gen_result: ['battle_format', 'result_count', 'status', 'duration_bucket'],
  team_gen_apply: ['battle_format'],
  team_gen_undo: ['battle_format'],
  team_gen_advice: ['battle_format', 'source'],
  starter_open: ['battle_format'],
  opening_view: ['battle_format', 'source'],
  builder_issue: ['battle_format', 'source', 'action', 'status'],
  starter_preview: ['battle_format', 'source'],
  starter_apply: ['battle_format', 'source'],
  starter_undo: ['battle_format', 'source'],
  team_save: ['method', 'member_count', 'battle_format', 'visibility', 'has_rental_code'],
  team_share: ['method', 'member_count', 'delivery'],
  content_share: ['content_type', 'method'],
  guide_read: ['guide_slug'],
  guide_tool_click: ['guide_slug', 'tool'],
  language_switch: ['from_locale', 'to_locale'],
})

const journeyValues = {
  battle_format: ['singles', 'doubles'],
  initial_group: ['empty', 'partial', 'full'],
  member_count: [0, 1, 2, 3, 4, 5],
  result_count: [0, 1, 2, 3],
  action: ['simulate', 'practice'],
  duration_bucket: ['lt1s', '1to3s', '3to5s', 'gt5s'],
}
const journeyEvents = {
  builder_enter: {},
  opening_view: { source: ['starter', 'generated'] },
  builder_issue: {
    source: ['starter', 'generated'], action: ['load', 'recheck', 'apply', 'undo'],
    status: ['unavailable', 'data', 'stale', 'save'],
  },
  team_complete: { source: ['manual', 'import', 'starter', 'generated'] },
  advice_view: { source: ['starter', 'generated', 'advisor'], status: ['preview', 'applied', 'other'] },
  tactic_run: {},
  battle_settled: {},
  team_gen_start: {},
  team_gen_result: { status: ['success', 'partial', 'no_solution', 'invalid', 'data', 'cancelled'] },
  team_gen_apply: {},
  team_gen_undo: {},
  team_gen_advice: { source: ['roles', 'popular', 'reference', 'specified'] },
}

const SITE_LOCALES = ['zh-TW', 'en', 'ja']
const DEBUG_KEY = 'poke-ga-debug'
/** 代碼格式：英數開頭，之後可含 _ - . ,（filter_types 用逗號串接），最長 100 字 */
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.,-]{0,99}$/

// Sensitive routes can contain opponent lists, selected sets or share codes.
// Keep query strings out of page views and the automatic event context.
export function teamPagePath(path, query = {}) {
  const match = /^\/(zh-TW|ja|en)\/(team-builder|team-overview|battle-advisor|battle-log|my-teams|teams)(?:\/|$)/.exec(path)
  if (!match) return null
  const safe = '/' + match[1] + '/' + match[2]
  return match[2] === 'teams' ? safe + shareAttribution(query, 'team') : safe
}

const toolTypes = { 'damage-calc': 'damage_calc', 'speed-compare': 'speed_compare', pokemon: 'pokemon_search' }

// Shareable tools can contain free text, lineups and complete calculation state.
export function sharePagePath(path, query = {}) {
  const match = /^\/(zh-TW|ja|en)\/(damage-calc|speed-compare|pokemon)\/?$/.exec(path)
  return match ? path + shareAttribution(query, toolTypes[match[2]]) : teamPagePath(path, query)
}

const teamMethods = [...SHARE_METHODS, 'share_card', 'copy_code', 'showdown_text', 'image']

export function hasAnalyticsConsent() {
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
  if (!Array.isArray(allowed)) return null
  const clean = {}
  for (const key of allowed) {
    const value = params[key]
    if (key === 'install_entry' && !['home', 'footer', 'more', 'guide'].includes(value) &&
        !(name === 'pwa_installed' && value === 'unknown')) continue
    if (key === 'prompt_result' && !['accepted', 'dismissed', 'error'].includes(value)) continue
    if (name === 'team_share') {
      if (key === 'method' && !teamMethods.includes(value)) continue
      if (key === 'member_count' && !(Number.isInteger(value) && value >= 0 && value <= 6)) continue
      if (key === 'delivery' && (params.method !== 'share_card' ||
          !['download', 'native_file', 'native_link'].includes(value))) continue
    }
    if (name === 'content_share' && (key === 'method' ? !SHARE_METHODS.includes(value)
      : value === 'team' || !SHARE_CONTENT_TYPES.includes(value))) continue
    if (name === 'guide_tool_click' && !(key === 'guide_slug' ? GUIDE_SLUGS : GUIDE_TOOLS).includes(value)) continue
    if (Object.hasOwn(journeyEvents, name) &&
        !(journeyEvents[name][key] ?? journeyValues[key])?.includes(value)) continue
    if (name.startsWith('starter_') && !(key === 'battle_format' ? value === 'doubles' :
      ['rain', 'tailwind', 'trick-room'].includes(value))) continue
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
  if (name === 'team_share' && !clean.method) return null
  if (name === 'content_share' && (!clean.method || !clean.content_type)) return null
  if (name === 'guide_tool_click' && (!clean.guide_slug || !clean.tool)) return null
  const installEvent = Object.hasOwn(installEvents, name)
  if (installEvent && installEvents[name].some(key => !clean[key])) return null
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return null
  if (!hasAnalyticsConsent()) return null
  if (window.location.pathname.startsWith('/admin')) return null

  const locale = siteLocale()
  if (locale) clean.site_locale = locale
  if (isDebugMode()) clean.debug_mode = true
  try {
    if (installEvent || modeEvents.has(name)) clean.display_mode = displayMode(window)
    if (installEvent) {
      if (name === 'pwa_launch' && clean.display_mode !== 'standalone') return null
      // The same footer can appear on a private team or a shared calculation.
      window.gtag('event', name, {
        ...clean, page_location: window.location.origin + '/', page_referrer: '', page_title: 'PWA',
      })
      return clean
    }
    // Suppress automatic URL context (opponents, imports and share codes).
    const path = teamPagePath(window.location.pathname)
    const privateRoute = path || Object.hasOwn(journeyEvents, name) || name.startsWith('starter_')
    const sharePath = sharePagePath(window.location.pathname)
    if (name === 'content_share' || name === 'team_share' ||
        (sharePath && (window.location.search || window.location.hash))) {
      clean.page_location = window.location.origin + (sharePath || '/')
      clean.page_referrer = ''
      if (name === 'content_share') clean.page_title = clean.content_type
      if (name === 'team_share') clean.page_title = 'Team'
    }
    if (name === 'guide_tool_click') {
      clean.page_location = window.location.origin + '/' + (locale || 'en') + '/guide/' + clean.guide_slug
      clean.page_referrer = ''
    }
    window.gtag('event', name, privateRoute
      ? { ...clean, page_location: window.location.origin + (path || '/'), page_referrer: '', page_title: 'Team' }
      : clean)
  } catch { return null }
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
      if (!key || !hasAnalyticsConsent()) {
        lastKey = null
        return
      }
      if (key === lastKey) return
      const revision = consentRevision()
      timer = setTimeout(() => {
        timer = null
        if (revision !== consentRevision() || !hasAnalyticsConsent()) return
        lastKey = key
        send()
      }, delay)
    },
    cancel,
  }
}
