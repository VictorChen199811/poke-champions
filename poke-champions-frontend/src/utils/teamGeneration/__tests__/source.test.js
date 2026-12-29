import { expect, it, vi } from 'vitest'
import { createGenerationSource } from '../../../api/teamGeneration'
import { createSnapshot } from '../snapshot'
import { validateTeam } from '../validation'
import { fixture } from './fixture'

function sourceFixture(ranked = true) {
  const { team, request, data } = fixture()
  let active = 0
  let peak = 0
  const read = field => vi.fn(async id => {
    peak = Math.max(++active, peak)
    await Promise.resolve()
    active--
    return { data: data[field][id] }
  })
  const rosterApi = {
    getPokemonList: vi.fn(async () => ({ data: data.roster })),
    getDetailsBatch: vi.fn(async () => ({ data: { pokemon: {} } })),
    getPokemonMoves: read('moves'), getPokemonAbilities: read('abilities'),
  }
  const meta = {
    fetchSnapshot: vi.fn(async () => data.ranking),
    fetchSpeciesBatch: vi.fn(async () => ({ ...data.ranking, species: team.map(m => ({
      speciesId: m.pokemon.apiName, moves: m.moves.map(move => ({ moveName: move.name })),
      items: [{ itemLabel: m.heldItem.name }], abilities: [{ abilityName: m.ability.name }],
    })) })),
  }
  const loadExamples = vi.fn(async format => [{
    battleFormat: format, isPublic: true, shareCode: 'example1', title: 'private note', teamSnapshot: team,
  }])
  const source = createGenerationSource({ ranked, rosterApi, meta, loadExamples,
    loadItems: async () => data.items, loadAbilities: async () => new Map(),
    loadMoves: async () => new Map(team.flatMap(m => m.moves).map(m => [m.name, m])),
  })
  return { team, request, rosterApi, meta, source, loadExamples, peak: () => peak }
}

it('shares one anonymous dictionary for all core counts and never sends draft fields', async () => {
  const { team, request, rosterApi, meta, source, loadExamples } = sourceFixture()
  for (let count = 1; count <= 5; count++) {
    const r = request({ slots: team.map((m, i) => i < count ? m : null) })
    const data = await source.forGeneration(r)
    expect(structuredClone(data).batch).toEqual({ pokemon: {} })
  }
  expect(rosterApi.getDetailsBatch.mock.calls).toEqual([[]])
  expect(rosterApi.getPokemonMoves).not.toHaveBeenCalled()
  expect(rosterApi.getPokemonAbilities).not.toHaveBeenCalled()
  expect(meta.fetchSnapshot).toHaveBeenCalledOnce()
  expect(meta.fetchSpeciesBatch).toHaveBeenCalledOnce()
  expect(loadExamples.mock.calls).toEqual([['doubles']])
})

it('batches public rankings, caps proof requests and reuses verified details per data version', async () => {
  const { team, request, rosterApi, meta, source, peak } = sourceFixture()
  const r = request()
  const names = team.map(m => m.pokemon.apiName)
  const data = await source.forShortlist(r, [...names, ...names, 'not-on-roster'])
  expect(peak()).toBe(4)
  expect(meta.fetchSnapshot).toHaveBeenCalledWith({ battleMode: 'double', compact: true })
  expect(meta.fetchSpeciesBatch).toHaveBeenCalledWith({
    format: 'M-D', battleMode: 'double', speciesIds: names, topMoves: 4, topItems: 4, topAbilities: 3,
  })
  const snapshot = createSnapshot(r, structuredClone(data))
  expect(snapshot.profiles).toHaveLength(6)
  expect(validateTeam(r, snapshot, team).ready).toBe(true)
  await source.forShortlist(r, names)
  expect(rosterApi.getPokemonMoves).toHaveBeenCalledTimes(6)
  expect(rosterApi.getPokemonAbilities).toHaveBeenCalledTimes(6)
  expect(meta.fetchSpeciesBatch).toHaveBeenCalledTimes(1)
  await source.forShortlist(request({ dataVersion: 'next' }), ['garchomp'])
  expect(rosterApi.getPokemonMoves).toHaveBeenCalledTimes(7)
})

it('keeps a missing proof unavailable, retries failures and rejects a rollover', async () => {
  const { rosterApi, source, request, meta } = sourceFixture()
  rosterApi.getPokemonMoves.mockRejectedValueOnce(new Error('offline'))
  const first = await source.forShortlist(request(), ['garchomp'])
  expect(first.unavailable).toEqual([{ field: 'moves', id: 'garchomp' }])
  expect(first.moves.garchomp).toBeUndefined()
  expect((await source.forShortlist(request(), ['garchomp'])).moves.garchomp).toHaveLength(4)
  meta.fetchSpeciesBatch.mockResolvedValueOnce({ season: 'M8' })
  await expect(source.forShortlist(request({ dataVersion: 'next' }), [])).rejects.toThrow('rankingMismatch')
})

it('never loads doubles rankings for singles when only tournament data is available', async () => {
  const { request, meta, source } = sourceFixture(false)
  const r = request({ format: 'singles' })
  const data = await source.forShortlist(r, [])
  expect(meta.fetchSnapshot).not.toHaveBeenCalled()
  expect(createSnapshot(r, data).leaders).toEqual([])
})

it('requests public examples by format only and treats undated teams as seeds', async () => {
  const { request, source, loadExamples } = sourceFixture()
  const data = await source.forShortlist(request(), [])
  expect(loadExamples.mock.calls).toEqual([['doubles']])
  const snapshot = createSnapshot(request(), data)
  expect(snapshot.seeds[0].slots).toHaveLength(6)
  expect(snapshot.sample).toHaveLength(0)
  expect(JSON.stringify(data)).not.toContain('private note')
})
