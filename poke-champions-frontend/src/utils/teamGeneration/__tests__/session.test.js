import { expect, it, vi } from 'vitest'
import { createGenerationSession, preparePreviews } from '../session'
import { draftKey } from '../request'
import { generateTeams } from '../search'
import { fixture } from './fixture'

function worker() {
  return { terminate: vi.fn(), postMessage: vi.fn() }
}

it('terminates on cancellation and ignores stale ids, revisions and replies after restart', async () => {
  const first = worker()
  const second = worker()
  const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second)
  const session = createGenerationSession({ forGeneration: async () => ({}) }, factory)
  const progress = vi.fn()
  const one = session.start({}, 42, progress)
  await Promise.resolve()
  const two = session.start({}, 43, progress)
  expect(await one).toBeNull()
  expect(first.terminate).toHaveBeenCalledOnce()
  const [old] = first.postMessage.mock.calls[0]
  const [current] = second.postMessage.mock.calls[0]
  first.onmessage({ data: { ...old, result: { plans: ['stale'] } } })
  second.onmessage({ data: { ...current, id: old.id, phase: 'search' } })
  second.onmessage({ data: { ...current, revision: 42, result: { plans: ['old draft'] } } })
  second.onmessage({ data: { ...current, phase: 'verify' } })
  expect(progress).toHaveBeenCalledOnce()
  expect(second.terminate).not.toHaveBeenCalled()
  session.cancel()
  expect(await two).toBeNull()
  expect(second.terminate).toHaveBeenCalledOnce()
})

it('cancelling while loading never starts a late worker', async () => {
  let resolve
  const make = vi.fn()
  const session = createGenerationSession({ forGeneration: () => new Promise(done => { resolve = done }) }, make)
  const job = session.start({}, 1)
  session.cancel()
  resolve({})
  expect(await job).toBeNull()
  expect(make).not.toHaveBeenCalled()
})

it('can recover after a worker failure', async () => {
  const w = worker()
  const session = createGenerationSession({ forGeneration: async () => ({}) }, () => w)
  const job = session.start({}, 1)
  await Promise.resolve()
  w.onerror()
  await expect(job).rejects.toThrow('worker')
  const next = session.start({}, 2)
  await Promise.resolve()
  w.onmessage({ data: { ...w.postMessage.mock.calls[1][0], result: { plans: [] } } })
  expect(await next).toEqual({ plans: [], data: {} })
  expect(w.terminate).toHaveBeenCalledTimes(2)
})

it('hydrates the verified six from one dictionary and rejects a modified lock', () => {
  const { request, data } = fixture()
  const r = request({ megaSlots: 2 })
  const catalog = field => Object.fromEntries(Object.values(data[field]).flat().map(m => [m.name, m]))
  data.batch = { moves: catalog('moves'), abilities: catalog('abilities'),
    pokemon: Object.fromEntries(data.roster.map(({ apiName }) => [apiName, {
      moves: data.moves[apiName], abilities: data.abilities[apiName],
    }])) }
  const [plan] = generateTeams(r, data).plans
  const before = draftKey(r.format, r.slots)
  const [preview] = preparePreviews(r, data, [plan])
  expect(preview).toHaveLength(6)
  for (const m of preview) {
    expect(m._learnableMoves).toEqual(expect.arrayContaining(m.moves))
    expect(m._availableAbilities).toContainEqual(m.ability)
  }
  plan.slots[0].moves.reverse()
  expect(() => preparePreviews(r, data, [plan])).toThrow('stale')
  expect(draftKey(r.format, r.slots)).toBe(before)
  expect(draftKey('singles', r.slots)).not.toBe(before)
})
