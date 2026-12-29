import { describe, expect, it, vi } from 'vitest'
import { starterTeams } from '../../data/starterTeams'
import { practiceOptions, practicePlan } from '../starterPractice'
import { starterEnabled } from '../teamFeatureFlags'
import { loadStarterTeams, recheckStarter, verifyStarterSource } from '../../api/starterTeams'
import { checkStarter } from '../starterTeams'
import { createRosterSnapshot } from '../teamGeneration/snapshot'
import { validSelection } from '../teamGeneration/validation'
import data from './fixtures/starterRoster.json'

// Static M9 roster excerpt, independent of the editable team definitions.
// Only retain the move links, stats and item IDs needed for these lessons.
const clock = () => Date.parse('2026-12-29T12:00:00Z')
function fixture() {
  const catalog = createRosterSnapshot({
    roster: structuredClone(data.pokemon), items: structuredClone(data.items),
    moves: Object.fromEntries(data.pokemon.map(p => [p.apiName, data.moves.filter(m => p.moves.includes(m.name))])),
    abilities: Object.fromEntries(data.pokemon.map(p => [p.apiName, p.abilities.map(name => ({ name }))])),
  })
  return { catalog, now: clock(), sourceVerified: true, season: 'M9', rulesVersion: 'M-D' }
}

describe.each(starterTeams)('$id', sample => {
  it('validates six, the sparring team, both picks and three turns without a core', () => {
    const result = checkStarter(sample, fixture())
    expect(result.reason, JSON.stringify(result.details)).toBeUndefined()
    expect(result.ready).toBe(true)
    expect(result.members).toHaveLength(6)
    expect(result.practice.members).toHaveLength(6)
    for (const { lead, back } of [result.basic, result.alternative]) {
      expect(validSelection('doubles', result.members, [...lead, ...back].map(m => m.slotIdx))).toBe(true)
    }
    expect(result.turns).toHaveLength(3)
    expect(result.practice.opening).toHaveLength(2)
  })

  it('catches roster drift on either side', () => {
    for (const { slots } of [sample, sample.practice]) {
      const context = fixture()
      delete context.catalog.moves[slots[5].pokemon.apiName]
      expect(checkStarter(sample, context).reason).toBe('roster')
    }
  })
})

it.each([
  ['withdrawn', t => { t.enabled = false }],
  ['season', t => { t.season = 'M8' }],
  ['rules', t => { t.rulesVersion = 'M-C' }],
  ['rules', t => { t.format = 'singles' }],
  ['source', t => { t.sourceUrl = 'https://example.org/invalid' }],
  ['expired', t => { t.expiresAt = new Date(clock()).toISOString() }],
  ['expired', t => { t.reviewedAt = 'invalid' }],
  ['picks', t => { t.basic.back[0] = 'pelipper' }],
  ['picks', t => { t.basic.back = ['raichu', 'golisopod'] }],
  ['picks', t => { t.alternative = t.basic }],
  ['picks', t => { t.practice.picks.back[0] = 'missing' }],
  ['lesson', t => { t.turns[0][0].move = 'tailwind' }],
  ['lesson', t => { t.turns[0][0].actor = 'archaludon' }],
  ['lesson', t => { t.turns[0][1].target = 'archaludon' }],
  ['lesson', t => { t.turns[0][1].target = 'incineroar' }],
  ['lesson', t => { t.turns[0][1].target = 'sylveon' }], // legal target, but no fourfold Ice weakness
  ['lesson', t => { t.opening[0].target = 'pelipper' }],
  ['lesson', t => { t.turns[1][1].target = 'self' }],
  ['lesson', t => { t.turns.pop() }],
  ['lesson', t => { t.turns[0][1] = t.turns[0][0] }],
  ['roster', t => { t.slots[2].statPoints.hp-- }],
  ['roster', t => { t.slots[2].heldItem = t.slots[0].heldItem }],
])('blocks %s without exposing an applicable team (case %#)', (reason, change) => {
  const team = structuredClone(starterTeams[0])
  change(team)
  const result = checkStarter(team, fixture())
  expect(result).toMatchObject({ ready: false, reason })
  expect(result.members).toBeUndefined()
})

it('checks actual abilities and roles even if the new ability is legal', () => {
  const context = fixture()
  context.catalog.abilities.pelipper.push({ name: 'keen-eye' })
  const team = structuredClone(starterTeams[0])
  team.slots[0].ability.name = 'keen-eye'
  expect(checkStarter(team, context).reason).toBe('lesson')
})

it('confirms anonymous raw source content, not just an HTTP 200', async () => {
  const read = vi.fn(async () => ({ ok: true, text: async () => '  abc\r\n' }))
  const team = { ...starterTeams[0], sourceDigest: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }
  expect(await verifyStarterSource(team, read)).toBe(true)
  expect(read).toHaveBeenCalledWith(team.sourceUrl + '/raw', expect.objectContaining({
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
  }))
  expect(await verifyStarterSource(starterTeams[0], read)).toBe(false)
  expect(await verifyStarterSource(team, async () => ({ ok: false }))).toBe(false)
})

it('loads one catalog, isolates failed pastes, and rechecks on refresh', async () => {
  const readCatalog = vi.fn(async () => fixture().catalog)
  const verify = vi.fn(async () => true).mockRejectedValueOnce(new Error('offline'))
  const deps = { readSeason: async () => 'M9', readCatalog, verify, clock, rulesVersion: 'M-D' }
  const cards = await loadStarterTeams(deps)
  expect(cards.map(c => c.ready)).toEqual([false, true, true])
  expect(cards[0].reason).toBe('source')
  expect(readCatalog).toHaveBeenCalledOnce()
  expect((await loadStarterTeams(deps)).every(c => c.ready)).toBe(true)
  expect(verify).toHaveBeenCalledTimes(6)
  expect(readCatalog).toHaveBeenCalledTimes(2)
})

it('skips stale sources, handles offline loads and checks time again after async reads', async () => {
  const verify = vi.fn(async () => true)
  const deps = { verify, clock, rulesVersion: 'M-D', readCatalog: async () => fixture().catalog }
  const readSeason = async () => 'M9'
  const stale = await loadStarterTeams({ ...deps, readSeason: async () => 'M10' })
  expect(stale.every(c => c.reason === 'season')).toBe(true)
  expect(verify).not.toHaveBeenCalled()
  const offline = async () => { throw new Error('offline') }
  for (const overrides of [{ readSeason: offline }, { readCatalog: offline }]) {
    const results = await loadStarterTeams({ ...deps, readSeason, ...overrides })
    expect(results.every(c => c.reason === 'data')).toBe(true)
  }
  const rollover = vi.fn(() => Date.parse(starterTeams[0].expiresAt)).mockReturnValueOnce(clock())
  const after = await loadStarterTeams({ ...deps, readSeason, clock: rollover })
  expect(after.every(c => c.reason === 'expired')).toBe(true)
})

it('ships complete copy for every strategy and locale', async () => {
  const languages = await Promise.all(['en', 'ja', 'zh-TW'].map(l => import('../../i18n/locales/' + l + '.json')))
  for (const { default: { starter } } of languages) {
    for (const { id } of starterTeams) {
      for (const key of ['title', 'intro', 't1', 't2', 't3', 'fail']) expect(starter[id][key]?.trim()).toBeTruthy()
    }
    expect(Object.keys(starter.errors).sort()).toEqual(['data', 'expired', 'lesson', 'picks', 'roster', 'rules', 'season', 'source', 'withdrawn'])
  }
})

it.each(starterTeams)('calculates a legal two plus two against each exercise without editing $id', sample => {
  const cards = starterTeams.map(t => checkStarter(t, fixture()))
  const team = cards.find(c => c.id === sample.id)
  const original = structuredClone(cards)
  const options = practiceOptions(team, cards)
  expect(options).toHaveLength(4)
  for (const opponent of options) {
    const plan = practicePlan(team, opponent)
    expect(plan.lead).toHaveLength(2)
    expect(plan.back).toHaveLength(2)
    expect(validSelection('doubles', team.members, [...plan.lead, ...plan.back].map(m => m.slotIdx))).toBe(true)
    expect(plan.answers).toHaveLength(4)
    expect(plan.answers.map(row => row.foe.pokemon.apiName).sort())
      .toEqual([...opponent.lead, ...opponent.back].map(m => m.display.apiName).sort())
    plan.lead[0].statPoints.hp = -1
  }
  expect(cards).toEqual(original)
  expect(practiceOptions(team, [team, { ready: false }])).toHaveLength(2)
  expect(practicePlan(team, { lead: team.basic.lead, back: team.basic.lead })).toBeNull()
})

it('rechecks only the selected version and passes fresh move and ability catalogs to the builder', async () => {
  const sample = checkStarter(starterTeams[0], fixture())
  const verify = vi.fn(async () => true)
  const readCatalog = vi.fn(async () => fixture().catalog)
  const deps = { readSeason: async () => 'M9', readCatalog, verify, clock, rulesVersion: 'M-D' }
  const { members } = await recheckStarter(sample, deps)
  expect(members).toHaveLength(6)
  expect(readCatalog).toHaveBeenCalledWith(true)
  expect(verify).toHaveBeenCalledTimes(1)
  for (const m of members) {
    expect(m._availableAbilities).toContainEqual(m.ability)
    expect(m._learnableMoves).toEqual(expect.arrayContaining(m.moves))
    expect(m.display).toBeUndefined()
  }
  expect((await recheckStarter(sample, { ...deps, verify: async () => false })).error).toBe('source')
  expect((await recheckStarter(sample, { ...deps, readSeason: async () => 'M10' })).error).toBe('season')
  expect((await recheckStarter(sample, { ...deps, rulesVersion: 'M-E' })).error).toBe('rules')
  expect((await recheckStarter({ ...sample, version: 0 }, deps)).error).toBe('stale')
  sample.members[0].nature = 'serious'
  expect((await recheckStarter(sample, deps)).error).toBe('stale')
})

it('supports separate Japanese, all-language and disabled starter releases', () => {
  for (const locale of ['ja', 'zh-TW', 'en']) {
    expect(starterEnabled(locale, 'ja')).toBe(locale === 'ja')
    expect(starterEnabled(locale, 'all')).toBe(true)
    expect(starterEnabled(locale, 'off')).toBe(false)
  }
})
