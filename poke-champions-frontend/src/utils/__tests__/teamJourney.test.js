import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { useConsent } from '../../composables/useConsent'
import { beginSharedImport, useBuilderJourney } from '../../composables/useBuilderJourney'
import { pokemonRosterApi } from '../../api/pokemonRoster'
import { createTeamJourney, journey, startGenerationRun, validAdvisorPlan } from '../teamJourney'
import { draftKey } from '../teamGeneration/request'
import { fixture } from '../teamGeneration/__tests__/fixture'
import { sanitizeParams, teamPagePath, trackEvent } from '../analytics'
import { generationEnabled, starterAvailable, starterEnabled } from '../teamFeatureFlags'
import { asFighter } from '../teamGeneration/validation'

const events = () => window.gtag.mock.calls.filter(([command]) => command === 'event').map(([, name, params]) => [name, params])
const names = () => events().map(([name]) => name)
let scope, stored
beforeEach(() => {
  scope = effectScope()
  stored = new Map()
  vi.stubGlobal('sessionStorage', {
    getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key),
  })
  vi.stubGlobal('window', { gtag: vi.fn((command, _, field, done) => {
    if (command === 'get' && field === 'session_id') done(123456)
  }), location: {
    origin: 'https://example.com', pathname: '/ja/battle-advisor', search: '?opp=secret',
  } })
  useConsent().accept()
  window.gtag.mockClear()
})
afterEach(() => {
  scope.stop()
  journey.reset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it.each([[0, 'empty'], [1, 'partial'], [5, 'partial'], [6, 'full']])('groups %i restored members only once', (count, group) => {
  journey.enter('doubles', count)
  journey.enter('singles', 3)
  createTeamJourney().enter('singles', 3)
  expect(names()).toEqual(['builder_enter'])
  expect(events()[0][1]).toMatchObject({ initial_group: group, battle_format: 'doubles', site_locale: 'ja' })
})

it('counts only verified drafts and matches the same team, slots and format after completion', () => {
  const { team, snapshot } = fixture()
  const key = draftKey('doubles', team)
  journey.enter('doubles', 0)
  journey.advice('doubles', 'starter')
  journey.complete('doubles', [...team.slice(0, 5), team[0]], snapshot, 'import')
  journey.complete('doubles', team.map(m => ({ ...m, moves: [] })), snapshot, 'manual')
  journey.advice('doubles', 'advisor', key)
  journey.complete('doubles', team, snapshot, 'starter')
  journey.complete('doubles', team, snapshot, 'manual')
  journey.advice('doubles', 'generated')
  journey.advice('singles', 'advisor', draftKey('singles', team))
  journey.advice('doubles', 'advisor', draftKey('doubles', [...team].reverse()))
  journey.advice('doubles', 'advisor', key)
  expect(names().filter(n => n === 'team_complete')).toHaveLength(1)
  expect(events().filter(([n]) => n === 'advice_view').map(([, p]) => p.status))
    .toEqual(['preview', 'other', 'preview', 'other', 'other', 'applied'])
  expect(JSON.parse([...stored.values()][0])).toMatchObject({ group: 'empty', completed: true })
  expect(JSON.stringify(events())).not.toMatch(/secret|whimsicott|tailwind|life-orb/)
  expect(events().at(-1)[1].page_location).toBe('https://example.com/ja/battle-advisor')
})

it('does not track or store when denied, clears on withdrawal and tolerates a broken tag', () => {
  journey.enter('singles', 0)
  useConsent().decline()
  window.gtag.mockClear()
  journey.enter('doubles', 2)
  startGenerationRun('doubles', 2)('cancelled')
  expect(stored.size).toBe(0)
  expect(names()).toEqual([])
  useConsent().accept()
  window.gtag.mockImplementation(() => { throw Error('blocked') })
  expect(trackEvent('team_gen_apply', {})).toBeNull()
})

it.each([
  [null, 3, 'success'], [null, 1, 'partial'], ['missingTacticPair', 0, 'no_solution'],
  ['missingCatalog', 0, 'data'], ['cancelled', 0, 'cancelled'], ['duplicateItem', 0, 'invalid'],
])('ends a generation run once for %s with %i plans', (code, count, status) => {
  vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValueOnce(5100)
  const finish = startGenerationRun('singles', 5)
  finish(code, count)
  finish('cancelled')
  expect(names()).toEqual(['team_gen_start', 'team_gen_result'])
  expect(events()[1][1]).toMatchObject({ duration_bucket: '3to5s', status, result_count: count })
})

it('drops unknown codes, out-of-range counts and URL payloads', () => {
  expect(sanitizeParams('team_gen_result', {
    battle_format: 'secret', result_count: 42, status: 'abc123', duration_bucket: 222, opponents: ['a'],
  })).toEqual({})
  expect(sanitizeParams('advice_view', { source: 'share-code', initial_group: 'garchomp', status: 'secret' })).toEqual({})
  expect(sanitizeParams('team_gen_start', { member_count: 1.5 })).toEqual({})
  expect(sanitizeParams('team_gen_advice', { source: 'whimsicott' })).toEqual({})
  expect(sanitizeParams('tactic_run', { action: 'win' })).toEqual({})
  expect(sanitizeParams('battle_settled', { result: 'win', code: 'xyz' })).toEqual({})
  expect(teamPagePath('/en/teams/secret')).toBe('/en/teams')
  expect(teamPagePath('/zh-TW/team-builder')).toBe('/zh-TW/team-builder')
  expect(teamPagePath('/ja/pokemon')).toBeNull()
  const query = { utm_source: 'x', utm_medium: 'social', utm_campaign: 'share_team', code: 'secret' }
  expect(teamPagePath('/ja/teams/code', query)).toBe('/ja/teams?utm_source=x&utm_medium=social&utm_campaign=share_team')
  expect(teamPagePath('/ja/teams/code', { ...query, utm_source: 'secret' })).toBe('/ja/teams')
})

it('rejects fallback advisor plans with duplicate items, missing leads or foreign leads', () => {
  const { team } = fixture()
  const picks = team.slice(0, 4).map((member, index) => ({ index, fighter: asFighter(member) }))
  const leads = picks.slice(0, 2)
  expect(validAdvisorPlan('doubles', { picks, leads })).toBe(true)
  expect(validAdvisorPlan('singles', { picks: picks.slice(0, 3), leads: [picks[0]] })).toBe(true)
  expect(validAdvisorPlan('doubles', { picks, leads: [] })).toBe(false)
  expect(validAdvisorPlan('doubles', { picks, leads: [picks[0], { ...picks[1] }] })).toBe(false)
  picks[2].fighter.item = picks[0].fighter.item
  expect(validAdvisorPlan('doubles', { picks, leads })).toBe(false)
})

it('rolls each feature out independently and withdraws one lesson at a time', () => {
  for (const flag of [starterEnabled, generationEnabled]) {
    expect(flag('ja', 'ja')).toBe(true)
    expect(flag('en', 'ja')).toBe(false)
    expect(flag('zh-TW', 'all')).toBe(true)
    expect(flag('ja', 'unknown')).toBe(false)
    expect(flag('ja', 'off')).toBe(false)
  }
  vi.stubEnv('VITE_DISABLED_STARTERS', 'rain, trick-room')
  try {
    expect(starterAvailable('rain')).toBe(false)
    expect(starterAvailable('tailwind')).toBe(true)
    expect(starterEnabled('ja', 'all')).toBe(true)
    vi.stubEnv('VITE_DISABLED_STARTERS', 'rain,tailwind,trick-room')
    expect(starterEnabled('ja', 'all')).toBe(false)
    expect(generationEnabled('ja', 'all')).toBe(true)
  } finally { vi.unstubAllEnvs() }
})

function builder(full = false, shared = false) {
  const { team, data } = fixture()
  const members = reactive(team.map(m => full ? { ...m } : {}))
  if (shared) {
    const done = beginSharedImport(members)
    members.splice(0, 6, ...team)
    done()
  }
  const loading = ref(true)
  const importing = ref(false)
  const dictionary = field => Object.fromEntries(Object.values(data[field]).flat().map(m => [m.name, m]))
  const batch = { moves: dictionary('moves'), abilities: dictionary('abilities'),
    pokemon: Object.fromEntries(team.map(({ pokemon: { apiName: id } }) =>
      [id, { moves: data.moves[id], abilities: data.abilities[id] }])) }
  const read = vi.spyOn(pokemonRosterApi, 'getDetailsBatch').mockResolvedValue({ data: batch })
  const mark = scope.run(() => useBuilderJourney(members, ref('doubles'), loading, ref(data.roster),
    ref(data.items), importing, ref(false)))
  loading.value = false
  return { members, team, mark, read, batch, importing }
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

it.each(['manual', 'starter', 'generated', 'import'])('checks the actual %s builder draft after restoration', async method => {
  const { members, team, mark } = builder()
  await nextTick()
  mark(method)
  members.splice(0, 6, ...team)
  await flush()
  expect(names()).toEqual(['builder_enter', 'team_complete'])
  expect(events()[1][1].source).toBe(method)
})

it('does not count a restored legal six or a change between complete sets', async () => {
  const { members } = builder(true)
  await flush()
  members[0].nature = 'timid'
  await flush()
  expect(names()).toEqual(['builder_enter'])
})

it('does not count a late catalog response after undo', async () => {
  const { members, read, batch, team } = builder()
  await nextTick()
  let resolve
  read.mockReturnValueOnce(new Promise(done => { resolve = done }))
  members.splice(0, 6, ...team)
  await flush()
  expect(read).toHaveBeenCalledOnce()
  members[0] = {}
  resolve({ data: batch })
  await flush()
  expect(names()).toEqual(['builder_enter'])
})

it('keeps the original cohort across tabs, then starts fresh on the next GA session', async () => {
  const { team, snapshot } = fixture()
  await journey.syncSession()
  journey.enter('doubles', 0)
  const other = createTeamJourney()
  await other.syncSession()
  other.enter('singles', 4)
  other.complete('singles', team, snapshot, 'manual')
  journey.complete('doubles', team, snapshot, 'manual')
  expect(names()).toEqual(['builder_enter', 'team_complete'])
  expect(events()[1][1].initial_group).toBe('empty')
  window.gtag.mockImplementationOnce((_, id, field, done) => done('123457'))
  await other.syncSession()
  other.enter('doubles', 2)
  other.advice('singles', 'advisor', draftKey('singles', team))
  expect(events()[2][1].initial_group).toBe('partial')
  expect(events()[3][1].status).toBe('other')
  expect(JSON.stringify(events())).not.toContain('12345')
  expect(localStorage.getItem('poke-builder-journey')).not.toContain('whimsicott')
})

it('rechecks a restored six before counting a fast edit on a slow catalog', async () => {
  const { members, read, batch } = builder(true)
  let release
  read.mockReturnValueOnce(new Promise(done => { release = done }))
  await flush()
  members[0].nature = 'bold'
  release({ data: batch })
  await flush()
  expect(names()).toEqual(['builder_enter'])
})

it('accepting on the builder starts with the current draft, not earlier activity', async () => {
  useConsent().decline()
  window.gtag.mockClear()
  const { members, team, read } = builder()
  members[0] = team[0]
  await flush()
  expect(window.gtag).not.toHaveBeenCalled()
  useConsent().accept()
  await flush()
  expect(events()[0][1].initial_group).toBe('partial')
  expect(read).not.toHaveBeenCalled()
  useConsent().decline()
  members.splice(0, 6, ...team)
  await flush()
  expect(names()).toEqual(['builder_enter'])
  expect(localStorage.getItem('poke-builder-journey')).toBeNull()
  expect(read).not.toHaveBeenCalled()
})

it('does not send a late entry when consent is withdrawn during tag lookup', async () => {
  let release
  window.gtag.mockImplementationOnce((_, id, field, done) => { release = done })
  builder()
  useConsent().decline()
  release(456)
  await flush()
  expect(names()).toEqual([])
})

it('preserves import attribution through asynchronous ability normalization', async () => {
  const { members, team, importing, mark } = builder()
  await flush()
  importing.value = true
  mark('import')
  members.splice(0, 6, ...team)
  await flush()
  expect(names()).toEqual(['builder_enter'])
  members[0].baseAbility = null
  importing.value = false
  await flush()
  expect(events()[1][1]).toMatchObject({ initial_group: 'empty', source: 'import' })
})

it('expires tab-only fallback cohorts if the analytics tag does not answer', async () => {
  vi.useFakeTimers()
  try {
    window.gtag.mockImplementation(() => {})
    const enter = async count => {
      const pending = journey.syncSession()
      await vi.advanceTimersByTimeAsync(1001)
      await pending
      journey.enter('singles', count)
    }
    await enter(0)
    await enter(3)
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
    await enter(6)
    expect(events().map(([, p]) => p.initial_group)).toEqual(['empty', 'full'])
  } finally { vi.useRealTimers() }
})

it('attributes explicit shared imports after navigation to an earlier empty visit', async () => {
  await journey.syncSession()
  journey.enter('doubles', 0)
  builder(false, true)
  await flush()
  expect(names()).toEqual(['builder_enter', 'team_complete'])
  expect(events()[1][1]).toMatchObject({ initial_group: 'empty', source: 'import' })
})

it('does not count replacing an already legal full team as a first completion', async () => {
  builder(true, true)
  await flush()
  expect(names()).toEqual(['builder_enter'])
})
