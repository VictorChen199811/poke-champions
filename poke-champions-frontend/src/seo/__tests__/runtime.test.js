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

it.each([
  ['battle-advisor', 'battle-advisor', { opp: 'a,b' }],
  ['speed-compare', 'speed-compare', { opening: '101,90' }],
  ['speed-compare', 'speed-compare', { matchup: 'a,b' }],
  ['damage-calc', 'damage-calc', { actor: 'a', goal: 'local', rival: 'b' }],
  ['team-builder', 'team-builder', { plan: '1', member: 'a' }],
  ['team-builder', 'team-builder', { starter: '1' }],
  ['team-builder', 'team-builder', { checkup: 'double' }],
  ['team-list', 'teams', { saved: 'all' }],
])('keeps canonical clean for %s state and restores schema on clearing the query', (name, path, query) => {
  const clean = route(name, '/en/' + path)
  const state = { ...clean, query }
  const schema = () => document.head.querySelectorAll('script[type="application/ld+json"]')
  const robots = () => document.head.querySelector('meta[name="robots"]').attrs.content
  applyRouteSeo(clean, null)
  const baseline = schema().length
  expect(baseline).toBeGreaterThan(0)
  applyRouteSeo(state, clean)
  expect(robots()).toBe('noindex,follow')
  expect(schema()).toHaveLength(0)
  expect(document.head.querySelector('link[rel="canonical"]').attrs.href).toBe('https://victorpoke-champions.com/en/' + path)
  applyRouteSeo(clean, state)
  expect(robots()).toMatch(/^index,follow/)
  expect(schema()).toHaveLength(baseline)
})
