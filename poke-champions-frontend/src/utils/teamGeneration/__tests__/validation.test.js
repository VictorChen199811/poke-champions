import { describe, expect, it } from 'vitest'
import { createRequest, mergeCore } from '../request'
import { createSnapshot } from '../snapshot'
import { validateRequest, validateTeam, validSelection } from '../validation'
import { fixture, named, points } from './fixture'

describe.each(['singles', 'doubles'])('%s core protection', format => {
  it.each([1, 2, 3, 4, 5])('keeps all fields for %i non-contiguous cores', count => {
    const { team, snapshot, request } = fixture(format)
    const positions = [4, 1, 5, 0, 2].slice(0, count)
    const slots = team.map((m, i) => positions.includes(i) ? m : null)
    const r = request({ slots })
    expect(r.battleMode).toBe(format.slice(0, -1))
    expect(validateRequest(r, snapshot).ready).toBe(true)
    expect(validateTeam(r, snapshot, team).complete).toBe(true)
    for (const i of positions) {
      const merged = mergeCore(r, i, { ...team[i], nature: 'jolly', moves: [], heldItem: null })
      expect(merged).toEqual(r.slots[i])
    }
    team[4].moves.reverse()
    expect(validateTeam(r, snapshot, team).errors).toContainEqual({ code: 'lockChanged', field: 'moves.0', slot: 4 })
  })
})

it('rejects malformed contracts and mixing ranking sources or versions', () => {
  const { data, request, snapshot } = fixture()
  expect(() => createRequest({ format: 'double' })).toThrow('invalidFormat')
  expect(() => request({ slots: [] })).toThrow('invalidSlots')
  expect(() => request({ megaSlots: 3 })).toThrow('invalidConstraints')
  expect(() => request({ tactic: 'made-up' })).toThrow('invalidConstraints')
  expect(() => request({ locks: [{ nature: 'false' }] })).toThrow('invalidLocks')
  expect(() => validateRequest(request({ dataVersion: 'next' }), snapshot)).toThrow('snapshotMismatch')
  for (const change of [{ battleMode: 'single' }, { season: 'M8' }, { sourceUpdatedAt: 'old' }]) {
    expect(() => createSnapshot(request(), { ...data, ranking: { ...data.ranking, ...change } })).toThrow('rankingMismatch')
  }
})

it('separates confirmation, legal intentional blanks and readiness to apply', () => {
  const { team, request, snapshot } = fixture()
  Object.assign(team[0], { nature: 'serious', statPoints: {}, heldItem: null, notes: 'local only' })
  const slots = [team[0], null, null, null, null, null]
  const r = request({ slots })
  expect(r.confirmations.map(c => c.field)).toEqual(['nature', 'heldItem', 'statPoints'])
  expect(validateRequest(r, snapshot).ready).toBe(false)
  expect(JSON.stringify(r)).not.toContain('local only')
  const locks = [{ nature: true, heldItem: true, statPoints: Object.fromEntries(Object.keys(points).map(k => [k, true])) }]
  const confirmed = request({ slots, locks })
  expect(validateRequest(confirmed, snapshot).ready).toBe(true)
  expect(validateTeam(confirmed, snapshot, team)).toMatchObject({
    legal: true, complete: false, ready: false,
    missing: [{ slot: 0, field: 'heldItem', intentional: true }, { slot: 0, field: 'statPoints', remaining: 66, intentional: true }],
  })
})

it('keeps exact move slots and distributes only unlocked points without changing inputs', () => {
  const { team, request, snapshot } = fixture()
  const original = { ...team[0], moves: [null, null, team[0].moves[0], null], statPoints: { hp: 14 } }
  const slots = [original, null, null, null, null, null]
  const r = request({ slots, locks: [{ nature: false, statPoints: { defense: true } }] })
  const merged = mergeCore(r, 0, { ...team[0], nature: 'bold' })
  expect(merged.moves.map(m => m.name)).toEqual(['moonblast', 'encore', 'tailwind', 'protect'])
  expect(merged.statPoints).toEqual({ ...points, hp: 14, speed: 20 })
  expect(merged.nature).toBe('bold')
  expect(validateTeam(r, snapshot, [merged, ...team.slice(1)]).ready).toBe(true)
  expect(original.statPoints).toEqual({ hp: 14 })
  expect(() => mergeCore(r, 0, team[1])).toThrow('coreChanged')
})

it('locates exclusions, duplicate forms, duplicate locked items and unsatisfiable Mega counts before search', () => {
  const { team, request, snapshot } = fixture()
  const slots = [team[4], null, { ...team[1], heldItem: team[4].heldItem }, { pokemon: { apiName: 'slowbro-galar' } }, null, null]
  const r = request({ slots, excluded: [team[1].pokemon] })
  expect(validateRequest(r, snapshot).errors).toEqual(expect.arrayContaining([
    { slot: 2, field: 'pokemon', code: 'excludedSpecies' },
    { slot: 2, field: 'heldItem', code: 'duplicateItem', otherSlot: 0 },
    { slot: 3, field: 'pokemon', code: 'duplicateSpecies', otherSlot: 0 },
  ]))
  expect(validateRequest(request({ slots: team.slice(0, 5).concat(null), megaSlots: 2 }), snapshot).errors)
    .toContainEqual(expect.objectContaining({ code: 'megaQuota' }))
  expect(validateRequest(request({ slots: Array(6).fill(null) }), snapshot).legal).toBe(false)
  expect(validateRequest(request({ slots: team }), snapshot).legal).toBe(false)
})

it.each([
  [{ ability: named('levitate') }, 'invalidAbility'],
  [{ heldItem: named('not-an-item') }, 'unknownItem'],
  [{ statPoints: { speed: 33 } }, 'invalidPoints'],
  [{ statPoints: { defense: -1 } }, 'invalidPoints'],
  [{ statPoints: { hp: 1.5 } }, 'invalidPoints'],
  [{ statPoints: { ...points, hp: 3 } }, 'pointLimit'],
  [{ nature: 'bogus' }, 'invalidNature'],
  [{ moves: [named('tailwind')] }, 'invalidMove'],
  [{ moves: [named('protect'), named('protect')] }, 'duplicateMove'],
  [{ heldItem: named('charizardite-x') }, 'invalidStone'],
  [{ pokemon: { apiName: 'garchomp-mega' } }, 'useBaseForm'],
])('rejects %j using the roster', (change, code) => {
  const { team, request, snapshot } = fixture()
  Object.assign(team[1], change)
  expect(validateTeam(request(), snapshot, team).errors).toContainEqual(expect.objectContaining({ code, slot: 1 }))
})

it('never trusts self-reported move, item or species metadata or absent catalogs', () => {
  const { team, request, snapshot } = fixture()
  team[1].moves[0].power = 999
  team[1].pokemon.speed = 999
  const verified = validateTeam(request(), snapshot, team)
  expect(verified.members[1].moves[0].power).toBe(100)
  expect(verified.members[1].pokemon.speed).toBe(102)
  delete snapshot.moves.garchomp
  expect(validateTeam(request(), snapshot, team).errors[0].code).toBe('missingCatalog')
})

it('resolves exact Mega variants and checks selection independently from the roster', () => {
  const { team, request, snapshot } = fixture()
  const r = request({ megaSlots: 2 })
  Object.assign(team[1], { heldItem: named('garchompite'), baseAbility: team[1].ability, ability: named('sand-force') })
  Object.assign(team[5], { heldItem: named('charizardite-x'), baseAbility: team[5].ability, ability: named('tough-claws') })
  const result = validateTeam(r, snapshot, team)
  expect(result.ready).toBe(true)
  expect(result.megaSlots).toEqual([1, 5])
  expect(result.members[5].types).toEqual(['fire', 'dragon'])
  expect(validSelection('singles', result.members, [1, 2, 4])).toBe(true)
  expect(validSelection('doubles', result.members, [1, 2, 3, 4])).toBe(true)
  expect(validSelection('doubles', result.members, [1, 2, 3, 5])).toBe(false)
  expect(validSelection('singles', result.members, [2, 2, 4])).toBe(false)
  expect(validateTeam(request({ megaSlots: 0 }), snapshot, team).legal).toBe(false)
  team[5].heldItem = named('charizardite-y')
  expect(validateTeam(r, snapshot, team).errors).toContainEqual({ code: 'invalidStone', slot: 5, field: 'heldItem' })
})

it('rejects empty and full generator requests even if the caller skips preflight', () => {
  const { team, request, snapshot } = fixture()
  for (const slots of [Array(6).fill(null), team]) {
    expect(validateTeam(request({ slots }), snapshot, team).ready).toBe(false)
  }
})

it('excludes every form by dex even when the input supplies only the base apiName', () => {
  const { team, request, snapshot } = fixture()
  const r = request({ excluded: [{ apiName: 'slowbro-galar' }] })
  expect(validateTeam(r, snapshot, team).errors).toContainEqual({ code: 'excludedSpecies', slot: 4, field: 'pokemon' })
})

it('checks the locked ability against the final form after releasing the stone', () => {
  const { team, request, snapshot } = fixture()
  const dragon = team[5]
  Object.assign(dragon, { heldItem: named('charizardite-x'), baseAbility: dragon.ability, ability: named('tough-claws') })
  const r = request({ slots: [null, null, null, null, null, dragon], locks: { 5: { heldItem: false } } })
  expect(validateRequest(r, snapshot).ready).toBe(true)
  expect(validateTeam(r, snapshot, team).ready).toBe(true)
  dragon.heldItem = named('charcoal')
  expect(validateTeam(r, snapshot, team).errors).toContainEqual({ code: 'invalidAbility', field: 'ability', slot: 5 })
})
