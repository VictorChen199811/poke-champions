import { ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  callbacks: [],
  route: { name: 'pokemon-list', path: '/en/pokemon', query: {} },
  getPokemonList: vi.fn(),
  getTypes: vi.fn(),
  getMoveLearners: vi.fn(),
  getAbilityPokemon: vi.fn(),
}))

vi.mock('vue', async (importOriginal) => ({
  ...await importOriginal(),
  onMounted: (callback) => { mocks.callbacks.push(callback) },
}))
vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ replace: vi.fn(), resolve: () => ({ href: '/en/pokemon' }) }),
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
}))
vi.mock('vue-i18n', async (importOriginal) => ({ ...await importOriginal(), useI18n: () => ({ t: (key) => key, te: () => false, tm: () => [], rt: (value) => value, locale: ref('en') }) }))
vi.mock('../../components/ToolInfoPanel.vue', () => ({ default: { render: () => null } }))
vi.mock('../../api/pokemonRoster', () => ({ pokemonRosterApi: {
  getPokemonList: mocks.getPokemonList,
  getAbilityPokemon: mocks.getAbilityPokemon,
} }))
vi.mock('../../api/typeRoster', () => ({ typeRosterApi: { getTypes: mocks.getTypes } }))
vi.mock('../../api/moveRoster', () => ({ moveRosterApi: { getMoveLearners: mocks.getMoveLearners } }))
vi.mock('../../api/seasonRoster', () => ({ seasonRosterApi: { getSeasonPokemon: () => Promise.resolve({ data: [] }) } }))
vi.mock('../../utils/analytics', () => ({ trackEvent: vi.fn(), queryScript: vi.fn(), createSettledTracker: () => ({ schedule: vi.fn(), cancel: vi.fn() }) }))

import PokemonListPage from '../PokemonListPage.vue'

const originalSetup = PokemonListPage.setup
PokemonListPage.setup = async (props, context) => {
  mocks.callbacks = []
  const result = originalSetup(props, context)
  await Promise.all(mocks.callbacks.map((callback) => callback()))
  return result
}

async function renderWith(query = {}) {
  mocks.route.query = query
  const { createSSRApp, h } = await import('vue')
  const app = createSSRApp(PokemonListPage)
  app.component('router-link', { render: () => h('a') })
  return renderToString(app)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getPokemonList.mockResolvedValue({ data: [{ apiName: 'pikachu', displayName: 'Pikachu', nationalDexNumber: 25, types: ['electric'] }] })
  mocks.getTypes.mockResolvedValue({ data: [] })
})

it('shows roster load failure instead of no results', async () => {
  mocks.getPokemonList.mockRejectedValue(new Error('offline'))
  const html = await renderWith()
  expect(html).toContain('pokemonList.loadError')
  expect(html).not.toContain('pokemonList.empty')
})

it.each([
  ['move', 'getMoveLearners'],
  ['ability', 'getAbilityPokemon'],
])('shows %s relation failure instead of no results', async (key, method) => {
  mocks[method].mockRejectedValue(new Error('offline'))
  const html = await renderWith({ [key]: 'missing' })
  expect(html).toContain('pokemonList.advanced.relationError')
  expect(html).not.toContain('pokemonList.empty')
})
