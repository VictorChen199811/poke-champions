import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createAppInstall } from '../../composables/useAppInstall'
import { useConsent } from '../../composables/useConsent'
import { captureGaDebug, trackEvent } from '../analytics'
import { FALLBACK_IDLE_MS } from '../builderSession'
import { recordInstallView } from '../installSession'
import { vInstallView } from '../installView'

let browser, display, session, observer, el, state
const consent = useConsent()
const events = () => browser.gtag.mock.calls.filter(([type]) => type === 'event')
const names = () => events().map(([, name]) => name)
function init(type = 'navigate') {
  browser.performance = { getEntriesByType: () => [{ type }] }
  state = createAppInstall(browser)
  return state
}
function offer(outcome) {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(), userChoice: Promise.resolve({ outcome }),
  })
  browser.dispatchEvent(event)
  return event
}
beforeEach(() => {
  session = 123
  display = Object.assign(new EventTarget(), { matches: false })
  browser = Object.assign(new EventTarget(), {
    matchMedia: () => display, navigator: {},
    location: { pathname: '/ja/teams/private-code', origin: 'https://example.org', search: '?ga_debug=1&q=private' },
    gtag: vi.fn((type, _, field, done) => {
      if (type === 'get' && field === 'session_id') done(session)
    }),
  })
  const tab = new Map()
  vi.stubGlobal('window', browser)
  vi.stubGlobal('sessionStorage', {
    getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value), removeItem: key => tab.delete(key),
  })
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('IntersectionObserver', class {
    constructor(fn) {
      observer = this
      this.show = ratio => fn([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
    }
    observe() {}
    disconnect = vi.fn()
  })
  el = { isConnected: true }
  consent.accept()
  browser.gtag.mockClear()
})
afterEach(() => {
  vInstallView.unmounted(el)
  state?.dispose()
  state = undefined
  consent.decline()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('tracks the guide only when opened and strips URL, title, referrer and arbitrary codes', async () => {
  captureGaDebug()
  await init().install('more')
  expect(names()).toEqual(['pwa_install_click', 'pwa_guide_view'])
  expect(events()[1][2]).toEqual({
    install_entry: 'more', site_locale: 'ja', display_mode: 'browser', debug_mode: true,
    page_location: 'https://example.org/', page_referrer: '', page_title: 'PWA',
  })
  expect(trackEvent('pwa_prompt_result', { install_entry: 'home', prompt_result: 'secret' })).toBeNull()
  expect(trackEvent('pwa_install_click', { install_entry: 'secret' })).toBeNull()
  expect(trackEvent('pwa_install_click', { install_entry: 'guide', display_mode: 'secret', code: 'secret' }))
    .toEqual({ install_entry: 'guide', display_mode: 'browser', site_locale: 'ja', debug_mode: true })
})

it('separates prompt acceptance, browser confirmation and subsequent standalone use', async () => {
  init()
  const event = offer('accepted')
  await Promise.all([state.install('home'), state.install('footer')])
  expect(event.prompt).toHaveBeenCalledOnce()
  expect(names()).toEqual(['pwa_install_click', 'pwa_prompt_result'])
  expect(events()[1][2].prompt_result).toBe('accepted')
  browser.dispatchEvent(new Event('appinstalled'))
  browser.dispatchEvent(new Event('appinstalled'))
  display.matches = true
  display.dispatchEvent(Object.assign(new Event('change'), { matches: true }))
  state.recordLaunch()
  expect(names()).toEqual(['pwa_install_click', 'pwa_prompt_result', 'pwa_installed'])
  expect(events()[2][2]).toMatchObject({ install_entry: 'home', display_mode: 'browser' })
})

it('does not attribute external installs to dismissed or failed prompts', async () => {
  init()
  offer('dismissed')
  await state.install('footer')
  offer().prompt.mockRejectedValue(new Error('private'))
  await state.install('guide')
  browser.dispatchEvent(new Event('appinstalled'))
  expect(events().map(([, n, p]) => p.prompt_result || n))
    .toEqual(['pwa_install_click', 'dismissed', 'pwa_install_click', 'error', 'pwa_guide_view', 'pwa_installed'])
  expect(events().at(-1)[2].install_entry).toBe('unknown')
})

it.each(['ios', 'media'])('counts one cold launch and derives mode for all four core events (%s)', kind => {
  browser.navigator.standalone = kind === 'ios'
  display.matches = kind === 'media'
  init().recordLaunch()
  state.recordLaunch()
  for (const name of ['advice_view', 'damage_calculate', 'tactic_run', 'battle_settled']) {
    trackEvent(name, { display_mode: 'browser', battle_format: 'doubles' })
  }
  expect(names()).toEqual(['pwa_launch', 'advice_view', 'damage_calculate', 'tactic_run', 'battle_settled'])
  expect(events().every(([, , p]) => p.display_mode === 'standalone')).toBe(true)
})
it.each(['reload', 'back_forward'])('ignores navigation type %s', type => {
  display.matches = true
  init(type).recordLaunch()
  expect(names()).toEqual([])
})

it('never replays unconsented actions or late prompt results after withdrawal', async () => {
  consent.decline()
  display.matches = true
  init()
  consent.accept()
  state.recordLaunch()
  state.dispose()
  display.matches = false
  init()
  consent.decline()
  await state.install('home')
  consent.accept()
  expect(names()).toEqual([])
  offer('accepted')
  const pending = state.install('guide')
  consent.decline()
  consent.accept()
  await pending
  browser.dispatchEvent(new Event('appinstalled'))
  expect(names()).toEqual(['pwa_install_click'])
})

it('requires foreground visibility and deduplicates by entry and tag session', async () => {
  document.visibilityState = 'hidden'
  vInstallView.mounted(el, { value: 'home' })
  observer.show(1)
  document.visibilityState = 'visible'
  observer.show(0.49)
  expect(browser.gtag).not.toHaveBeenCalled()
  observer.show(0.5)
  observer.show(1)
  document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  expect(names()).toEqual(['pwa_install_view'])
  session++
  observer.show(1)
  await Promise.resolve()
  vInstallView.unmounted(el)
  observer.show(1)
  vInstallView.mounted(el, { value: 'footer' })
  observer.show(1)
  await Promise.resolve()
  expect(events().map(([, , p]) => p.install_entry)).toEqual(['home', 'home', 'footer'])
})

it('cancels a pending session lookup on withdrawal without retaining consented state', async () => {
  vInstallView.mounted(el, { value: 'more' })
  observer.show(1)
  consent.decline()
  expect(observer.disconnect).toHaveBeenCalledOnce()
  observer.show(1)
  consent.accept()
  await Promise.resolve()
  expect(names()).toEqual([])
  expect(localStorage.getItem('poke-install-views')).toBeNull()
  observer.show(1)
  await Promise.resolve()
  expect(names()).toEqual(['pwa_install_view'])
  consent.decline()
  expect(localStorage.getItem('poke-install-views')).toBeNull()
})

it('uses a tab-only idle fallback without recording failed sends', async () => {
  vi.useFakeTimers()
  session = null
  const send = vi.fn().mockReturnValue(true).mockReturnValueOnce(false)
  for (let i = 0; i < 3; i++) await recordInstallView('home', send)
  expect(send).toHaveBeenCalledTimes(2)
  expect(localStorage.getItem('poke-install-views')).toBeNull()
  vi.advanceTimersByTime(FALLBACK_IDLE_MS)
  await recordInstallView('home', send)
  expect(send).toHaveBeenCalledTimes(3)
})

it('keeps a fallback exposure when the tag recovers and resets it for the next session', async () => {
  const send = vi.fn(() => true)
  session = null
  await recordInstallView('footer', send)
  session = 123
  await recordInstallView('footer', send)
  session = null
  await recordInstallView('footer', send)
  expect(send).toHaveBeenCalledOnce()
  session = 124
  await recordInstallView('footer', send)
  expect(send).toHaveBeenCalledTimes(2)
})

it('merges a tab-only exposure after a reload when the tag recovers', async () => {
  const key = 'poke-install-views'
  sessionStorage.setItem(key, JSON.stringify({ session: null, at: Date.now(), entries: ['home'] }))
  const send = vi.fn(() => true)
  await recordInstallView('home', send)
  expect(send).not.toHaveBeenCalled()
  expect(JSON.parse(localStorage.getItem(key))).toMatchObject({ session, entries: ['home'] })
  expect(sessionStorage.getItem(key)).toBeNull()
})

it('checks the shared record inside the lock and ignores work queued across withdrawal', async () => {
  const send = vi.fn(() => true)
  browser.navigator.locks = {
    request: vi.fn((key, job) => {
      localStorage.setItem(key, JSON.stringify({ session, entries: ['more'], at: Date.now() }))
      job()
    }),
  }
  await recordInstallView('more', send)
  browser.navigator.locks.request.mockImplementationOnce((_, job) => {
    consent.decline()
    consent.accept()
    job()
  })
  await recordInstallView('home', send)
  expect(send).not.toHaveBeenCalled()
  expect(localStorage.getItem('poke-install-views')).toBeNull()
})
