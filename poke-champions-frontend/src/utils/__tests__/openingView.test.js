import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { vOpeningView } from '../openingView'
import { sanitizeParams } from '../analytics'
import { CONSENT_STORAGE_KEY } from '../../composables/useConsent'

let el, observer, change, gtag
const binding = () => ({ value: { plan: { private: 'never-send' }, source: 'generated', format: 'singles' } })
beforeEach(() => {
  localStorage.setItem(CONSENT_STORAGE_KEY, 'granted')
  el = { isConnected: true }
  gtag = vi.fn()
  vi.stubGlobal('window', { gtag, location: { pathname: '/en/team-builder', origin: 'https://example.org' } })
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: (_, fn) => { change = fn },
    removeEventListener: () => { change = null },
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(fn) {
      observer = this
      this.show = ratio => fn([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
    }
    observe() {}
    disconnect = vi.fn()
  })
})
afterEach(() => {
  vOpeningView.unmounted(el)
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('requires visible text in a foreground tab and records one view per mounted plan', () => {
  document.visibilityState = 'hidden'
  const first = binding()
  vOpeningView.mounted(el, first)
  observer.show(1)
  expect(gtag).not.toHaveBeenCalled()
  observer.show(0.1)
  document.visibilityState = 'visible'
  change()
  expect(gtag).not.toHaveBeenCalled()
  observer.show(0.5)
  observer.show(1)
  expect(observer.disconnect).toHaveBeenCalledOnce()
  expect(change).toBeNull()
  expect(gtag).toHaveBeenCalledOnce()
  expect(gtag).toHaveBeenCalledWith('event','opening_view', expect.objectContaining({ source:'generated', battle_format:'singles' }))
  expect(JSON.stringify(gtag.mock.calls)).not.toContain('never-send')
  vOpeningView.updated(el, { ...first, oldValue: first.value })
  observer.show(1)
  expect(gtag).toHaveBeenCalledOnce()
  vOpeningView.updated(el, { ...binding(), oldValue: first.value })
  observer.show(1)
  expect(gtag).toHaveBeenCalledTimes(2)
})
it('ignores disconnected elements, stale callbacks and declined analytics', () => {
  const first = binding()
  vOpeningView.mounted(el, first)
  const stale = observer
  vOpeningView.updated(el, { ...binding(), oldValue: first.value })
  stale.show(1)
  el.isConnected = false
  observer.show(1)
  el.isConnected = true
  localStorage.setItem(CONSENT_STORAGE_KEY, 'denied')
  observer.show(1)
  expect(gtag).not.toHaveBeenCalled()
})
it('allows only fixed diagnostic codes and excludes arbitrary team data', () => {
  expect(sanitizeParams('builder_issue', { source:'starter', action:'undo', status:'save', roster:['secret'] }))
    .toEqual({ source:'starter', action:'undo', status:'save' })
  expect(sanitizeParams('builder_issue', { source:'abc', status:'api-error', action:'simulate' })).toEqual({})
  expect(sanitizeParams('opening_view', { source:'team-code', battle_format:'unknown' })).toEqual({})
  expect(sanitizeParams('starter_open', { source:'rain', battle_format:'singles' })).toEqual({})
})
