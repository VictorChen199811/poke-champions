import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('../../i18n', () => ({ default: { global: { t: (key) => key } }, detectLocale: () => 'en' }))
import { applyRouteSeo, setPageSeo } from '../runtime.js'

function fakeDocument() {
  const elements = []
  const head = {
    querySelectorAll(selector) {
      const tag = selector.match(/^\w+/)?.[0]
      const attrs = [...selector.matchAll(/\[([^=]+)="([^"]+)"\]/g)]
      return elements.filter((el) => el.tag === tag && attrs.every(([, key, value]) => el.attrs[key] === value))
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null },
    appendChild(el) { elements.push(el) },
  }
  return {
    head,
    documentElement: { lang: '' },
    title: '',
    createElement(tag) {
      return {
        tag,
        attrs: {},
        setAttribute(key, value) { this.attrs[key] = value },
        remove() { elements.splice(elements.indexOf(this), 1) },
      }
    },
  }
}

const route = (name, path, meta = {}) => ({ name, path, params: { locale: 'en' }, query: {}, meta })

beforeEach(() => { globalThis.document = fakeDocument() })

it('marks the route fallback noindex and emits no JSON-LD', () => {
  applyRouteSeo(route('home', '/en'), null)
  applyRouteSeo(route('not-found', '/en/unknown', { noindex: true }), route('home', '/en'))
  expect(document.head.querySelector('meta[name="robots"]').attrs.content).toBe('noindex,follow')
  expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(0)
})

it.each(['pokemon-detail', 'tournament-detail'])('marks missing %s data noindex and clears existing schema', (name) => {
  const to = route(name, `/en/${name === 'pokemon-detail' ? 'pokemon' : 'tournaments'}/missing`)
  applyRouteSeo(to, null)
  expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1)
  setPageSeo({ noindex: true })
  expect(document.head.querySelector('meta[name="robots"]').attrs.content).toBe('noindex,follow')
  expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(0)
})
