import { describe, it, expect, vi } from 'vitest'
import { newBattle } from '../battleLog'
import { createBattleSync } from '../battleSync'

function battle(id, revision) {
  const team = [1, 2, 3].map(n => ({ pokemon: { apiName: 'mon-' + n, nationalDexNumber: n } }))
  const plan = { key: 'balanced', picks: [0, 1, 2].map(index => ({ index })) }
  return { ...newBattle({ myTeam: team, opponentTeam: team, plan, format: 'singles' }), id, revision }
}

describe('battle sync', () => {
  it('merges ordered changes across pages, applies deletes and skips them on device import', async () => {
    const a = battle('a', 1), b = battle('b', 2)
    const update = { ...b, revision: 6, result: 'win' }
    const changes = vi.fn()
      .mockResolvedValueOnce({ changes: [a], more: true })
      .mockResolvedValueOnce({ changes: [b], more: false })
      .mockResolvedValueOnce({ changes: [{ id: 'a', deleted: true, revision: 3 }, update], more: false })
      .mockResolvedValueOnce({ changes: [], more: false })
    const sync = createBattleSync({ changes })
    expect(await sync.pull()).toHaveLength(2)
    expect(await sync.pull()).toEqual([update])
    expect(sync.missing([a, b])).toEqual([])
    expect(sync.missing([a, b], true)).toEqual([a])
    expect(await sync.pull()).toBeNull()
    expect(changes.mock.calls).toEqual([[0], [1], [2], [6]])
  })

  it('does not advance the cursor or apply a partial page after network failures', async () => {
    const a = battle('a', 10)
    const changes = vi.fn()
      .mockResolvedValueOnce({ changes: [a], more: true })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ changes: [a], more: false })
      .mockResolvedValueOnce({ changes: [a], more: true })
    const sync = createBattleSync({ changes })
    await expect(sync.pull()).rejects.toThrow('offline')
    expect(sync.missing([a])).toEqual([a])
    expect(await sync.pull()).toEqual([a])
    await expect(sync.pull()).rejects.toThrow('response')
    expect(changes.mock.calls).toEqual([[0], [10], [0], [10]])
  })

  it('retries batches without counting earlier inserts twice', async () => {
    const batch = Array.from({ length: 55 }, (_, i) => battle('id' + i, 2))
    const merge = vi.fn().mockResolvedValueOnce({ added: 50 }).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ added: 0 }).mockResolvedValueOnce({ added: 5 })
    const sync = createBattleSync({ merge })
    await expect(sync.merge(batch)).rejects.toThrow('offline')
    expect(await sync.merge(batch)).toBe(5)
    expect(merge.mock.calls.map(([list, restore]) => [list.length, restore])).toEqual([
      [50, false], [5, false], [50, false], [5, false],
    ])
    await expect(sync.merge([...batch, null])).rejects.toThrow('invalid')
    expect(merge).toHaveBeenCalledTimes(4)
  })
})
