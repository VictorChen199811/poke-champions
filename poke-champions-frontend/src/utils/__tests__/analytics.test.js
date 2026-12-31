import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EVENT_PARAMS, captureGaDebug, createSettledTracker, queryScript, sanitizeParams, trackEvent } from '../analytics'
import { CONSENT_STORAGE_KEY, useConsent } from '../../composables/useConsent'

function stubWindow({ pathname = '/ja/pokemon', search = '' } = {}) {
  const gtag = vi.fn()
  const session = new Map()
  vi.stubGlobal('window', { gtag, location: { origin: 'https://example.test', pathname, search } })
  vi.stubGlobal('sessionStorage', {
    getItem: (k) => (session.has(k) ? session.get(k) : null),
    setItem: (k, v) => session.set(k, String(v)),
    removeItem: (k) => session.delete(k),
  })
  return gtag
}

describe('trackEvent', () => {
  beforeEach(() => localStorage.setItem(CONSENT_STORAGE_KEY, 'granted'))
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('only sends known guide and destination codes without URL state', () => {
    const gtag = stubWindow({ pathname: '/ja/guide/rain-selection', search: '?q=private' })
    const payload = { guide_slug: 'rain-selection', tool: 'rain_preview', query: 'private' }
    trackEvent('guide_tool_click', { ...payload, tool: 'private' })
    trackEvent('guide_tool_click', { ...payload, guide_slug: 'private' })
    trackEvent('guide_tool_click', payload)
    localStorage.setItem(CONSENT_STORAGE_KEY, 'denied')
    trackEvent('guide_tool_click', payload)
    expect(gtag).toHaveBeenCalledOnce()
    expect(gtag).toHaveBeenCalledWith('event', 'guide_tool_click', {
      site_locale: 'ja', guide_slug: 'rain-selection', tool: 'rain_preview',
      page_location: 'https://example.test/ja/guide/rain-selection', page_referrer: '',
    })
  })

  it('同意分析時送出事件並帶上站內語言', () => {
    const gtag = stubWindow()
    trackEvent('guide_read', { guide_slug: 'vgc-basics' })
    expect(gtag).toHaveBeenCalledWith('event', 'guide_read', { guide_slug: 'vgc-basics', site_locale: 'ja' })
  })

  it.each(['denied', null])('同意狀態為 %s 時不送', (choice) => {
    const gtag = stubWindow()
    if (choice) localStorage.setItem(CONSENT_STORAGE_KEY, choice)
    else localStorage.removeItem(CONSENT_STORAGE_KEY)
    expect(trackEvent('guide_read', { guide_slug: 'vgc-basics' })).toBeNull()
    expect(gtag).not.toHaveBeenCalled()
  })

  it('未登記的事件與後台頁面不送', () => {
    const gtag = stubWindow()
    expect(trackEvent('made_up_event', { a: 1 })).toBeNull()
    vi.unstubAllGlobals()
    const adminGtag = stubWindow({ pathname: '/admin/roster' })
    expect(trackEvent('guide_read', { guide_slug: 'vgc-basics' })).toBeNull()
    expect(gtag).not.toHaveBeenCalled()
    expect(adminGtag).not.toHaveBeenCalled()
  })

  it('?ga_debug=1 之後的事件帶 debug_mode，直到 ?ga_debug=0', () => {
    const gtag = stubWindow({ search: '?ga_debug=1' })
    captureGaDebug()
    trackEvent('language_switch', { from_locale: 'ja', to_locale: 'en' })
    expect(gtag.mock.calls[0][2].debug_mode).toBe(true)
    window.location.search = ''
    trackEvent('language_switch', { from_locale: 'en', to_locale: 'ja' })
    expect(gtag.mock.calls[1][2].debug_mode).toBe(true)
    window.location.search = '?ga_debug=0'
    captureGaDebug()
    trackEvent('language_switch', { from_locale: 'ja', to_locale: 'en' })
    expect(gtag.mock.calls[2][2]).not.toHaveProperty('debug_mode')
  })

  it('事件前網址被篩選同步清掉，仍保留導覽時的除錯設定', () => {
    const gtag = stubWindow({ search: '?ga_debug=1' })
    captureGaDebug()
    window.location.search = '?q=ガブ'
    trackEvent('pokemon_search', { search_location: 'pokedex', query_length: 2 })
    expect(gtag.mock.calls[0][2].debug_mode).toBe(true)
    captureGaDebug('?ga_debug=0')
    trackEvent('pokemon_search', { search_location: 'pokedex', query_length: 2 })
    expect(gtag.mock.calls[1][2]).not.toHaveProperty('debug_mode')
  })
})

describe('sanitizeParams', () => {
  it('team_save 與 team_share 只接受文件列出的參數，不送隊伍文字與代碼', () => {
    expect(sanitizeParams('team_save', {
      method: 'create', member_count: 6, battle_format: 'doubles', visibility: 'private', has_rental_code: true,
      title: 'My Team', description: 'secret', rentalCode: '123456', shareCode: 'abc123',
    })).toEqual({ method: 'create', member_count: 6, battle_format: 'doubles', visibility: 'private', has_rental_code: true })
    expect(sanitizeParams('team_share', {
      method: 'copy_link', member_count: 6, title: 'My Team', description: 'secret', rentalCode: '123456', shareCode: 'abc123',
    })).toEqual({ method: 'copy_link', member_count: 6 })
    expect(sanitizeParams('team_share', { method: 'my team name', member_count: 6 })).toEqual({ member_count: 6 })
  })
  it('丟掉表外的參數', () => {
    expect(sanitizeParams('team_save', { method: 'create', member_count: 6, title: 'my-team', email: 'a' }))
      .toEqual({ method: 'create', member_count: 6 })
  })

  it('自由輸入的文字不會通過', () => {
    const typed = ['ガブリアス', '噴火龍', 'my team name', 'a@b.com', '<script>', 'x'.repeat(101), '']
    for (const value of typed) {
      expect(sanitizeParams('pokemon_detail_view', { pokemon: value })).toEqual({})
    }
    expect(sanitizeParams('pokemon_detail_view', { pokemon: 'mr-mime', is_mega: false, tab: 'stats' }))
      .toEqual({ pokemon: 'mr-mime', is_mega: false, tab: 'stats' })
  })

  it('沒有任何事件收搜尋字串本身', () => {
    for (const keys of Object.values(EVENT_PARAMS)) {
      expect(keys).not.toContain('q')
      expect(keys).not.toContain('query')
      expect(keys).not.toContain('search_term')
    }
  })
})

describe('queryScript', () => {
  it.each([
    ['ガブリアス', 'kana'], ['がぶ', 'kana'], ['噴火龍', 'han'], ['garchomp', 'latin'],
    ['#445', 'latin'], ['', 'none'], ['한국어', 'other'],
  ])('%s → %s', (text, expected) => expect(queryScript(text)).toBe(expected))
})

describe('createSettledTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useConsent().accept()
  })
  afterEach(() => {
    useConsent().decline()
    localStorage.clear()
    vi.useRealTimers()
  })

  it('does not backfill calculations across a consent change', () => {
    const tracker = createSettledTracker(1000)
    const send = vi.fn()
    useConsent().decline()
    tracker.schedule('denied', send)
    useConsent().accept()
    vi.advanceTimersByTime(1000)
    tracker.schedule('withdrawn', send)
    useConsent().decline()
    useConsent().accept()
    vi.advanceTimersByTime(1000)
    expect(send).not.toHaveBeenCalled()
    tracker.schedule('withdrawn', send)
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledOnce()
  })

  it('連續變動只送最後一次，同一個 key 不重複送', () => {
    const tracker = createSettledTracker(1000)
    const send = vi.fn()
    tracker.schedule('a', () => send('a'))
    vi.advanceTimersByTime(500)
    tracker.schedule('ab', () => send('ab'))
    vi.advanceTimersByTime(1000)
    expect(send.mock.calls).toEqual([['ab']])
    tracker.schedule('ab', () => send('ab'))
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('清空後再出現同一個 key 會再送；cancel 會取消等待中的事件', () => {
    const tracker = createSettledTracker(1000)
    const send = vi.fn()
    tracker.schedule('a', send)
    vi.advanceTimersByTime(1000)
    tracker.schedule('', send)
    tracker.schedule('a', send)
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(2)
    tracker.schedule('b', send)
    tracker.cancel()
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(2)
  })
})

it.each(['starter_preview', 'starter_apply', 'starter_undo'])('restricts %s to the format and strategy enums', event => {
  expect(sanitizeParams(event, { battle_format: 'doubles', source: 'trick-room', shareCode: 'hidden', members: ['x'] }))
    .toEqual({ battle_format: 'doubles', source: 'trick-room' })
  expect(sanitizeParams(event, { battle_format: 'name', source: 'private-code' })).toEqual({})
})
