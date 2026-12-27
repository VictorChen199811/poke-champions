import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { isOpggMetaSource } from '../../api/vgcMeta'
import { useCommonRivals, useSharedRivals } from '../useCommonRivals'

const fetchSnapshot = vi.hoisted(() => vi.fn())
vi.mock('../useVgcMetaCached', () => ({ useVgcMetaCached: () => ({ fetchSnapshot }) }))
vi.mock('../../api/vgcMeta', () => ({ isOpggMetaSource: vi.fn() }))

let scope
beforeEach(() => {
  scope = effectScope()
  fetchSnapshot.mockReset()
  isOpggMetaSource.mockReturnValue(true)
})
afterEach(() => scope.stop())

const single = { speciesRankings: [{ speciesId: 'garchomp', rank: 1 }] }
const double = { speciesRankings: [{ speciesId: 'rillaboom', rank: 1 }] }
function setup(initial = null) {
  const roster = ref([{ apiName: 'garchomp' }, { apiName: 'rillaboom' }])
  const mode = ref(initial)
  const result = scope.run(() => useCommonRivals(roster, mode))
  const names = () => result.suggestions.value.map(p => p.apiName)
  return { ...result, roster, mode, names }
}

describe('common rivals', () => {
  it('waits for the picker, then ignores late responses after switching modes', async () => {
    const { mode, names, loading } = setup()
    expect(fetchSnapshot).not.toHaveBeenCalled()
    let resolve
    fetchSnapshot.mockReturnValueOnce(new Promise(done => { resolve = done })).mockResolvedValueOnce(double)
    mode.value = 'single'
    await nextTick()
    expect(loading.value).toBe(true)
    mode.value = 'double'
    await nextTick()
    expect(fetchSnapshot.mock.calls.map(([p]) => p.battleMode)).toEqual(['single', 'double'])
    expect(names()).toEqual(['rillaboom'])
    resolve(single)
    await nextTick()
    expect(names()).toEqual(['rillaboom'])
    mode.value = null
    await nextTick()
    expect(names()).toEqual([])
  })

  it('keeps actual ranks, skips unavailable forms and duplicates, and limits the list to 12', async () => {
    const extra = Array.from({ length: 14 }, (_, i) => ({ speciesId: 'p' + i, rank: i + 4 }))
    fetchSnapshot.mockResolvedValue({ speciesRankings: [
      ...extra.reverse(), { speciesId: 'unknown', rank: 1 },
      { speciesId: 'indeedee-f', rank: 2 }, { speciesId: 'indeedee-female', rank: 3 },
    ] })
    const { roster, names, ranks, noRank } = setup('double')
    await nextTick()
    expect(noRank.value).toBe(true)
    roster.value = [{ apiName: 'indeedee-female' }, ...extra.map(r => ({ apiName: r.speciesId }))]
    expect(names()).toHaveLength(12)
    expect(names().slice(0, 2)).toEqual(['indeedee-female', 'p0'])
    expect(names().at(-1)).toBe('p10')
    expect(ranks.value.get(roster.value[0])).toBe(2)
    expect(noRank.value).toBe(false)
  })

  it('recovers after a failed request', async () => {
    fetchSnapshot.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(single)
    const { retry, names, noRank } = setup('single')
    await nextTick()
    expect(noRank.value).toBe(true)
    retry.value++
    await nextTick()
    expect(noRank.value).toBe(false)
    expect(fetchSnapshot).toHaveBeenLastCalledWith({ battleMode: 'single' }, { refresh: true })
    expect(names()).toEqual(['garchomp'])
  })

  it('uses tournament bring rates only for doubles when ranked data is disabled', async () => {
    isOpggMetaSource.mockReturnValue(false)
    fetchSnapshot.mockResolvedValue({ speciesBring: [
      { speciesId: 'garchomp', bringRate: 0.14 }, { speciesId: 'rillaboom', bringRate: 0.33 },
    ] })
    const { mode, names, source, noRank } = setup('single')
    expect(noRank.value).toBe(false)
    expect(fetchSnapshot).not.toHaveBeenCalled()
    mode.value = 'double'
    await nextTick()
    expect(names()).toEqual(['rillaboom', 'garchomp'])
    expect(source.value).toBe('Limitless')
  })
})

describe('shared planner rivals', () => {
  function shared() {
    const roster = ref(['garchomp', 'rillaboom', 'indeedee-female'].map(apiName => ({ apiName })))
    const open = ref(false)
    const result = scope.run(() => useSharedRivals(roster, open))
    const names = () => result.suggestions.value.map(p => p.apiName)
    return { ...result, open, names }
  }

  it('merges both rankings once, preserves both ranks and keeps the order independent of timing', async () => {
    let finish
    fetchSnapshot.mockImplementation(({ battleMode }) => battleMode === 'double'
      ? new Promise(resolve => { finish = resolve })
      : Promise.resolve({ speciesRankings: [...single.speciesRankings, { speciesId: 'indeedee-f', rank: 2 }] }))
    const { open, names, suggestions, singleRanks, doubleRanks } = shared()
    expect(fetchSnapshot).not.toHaveBeenCalled()
    open.value = true
    await nextTick()
    expect(names()).toEqual([])
    finish({ speciesRankings: [...double.speciesRankings, { speciesId: 'indeedee-female', rank: 4 }] })
    await nextTick()
    expect(names()).toEqual(['rillaboom', 'garchomp', 'indeedee-female'])
    const sharedPokemon = suggestions.value[2]
    expect(singleRanks.value.get(sharedPokemon)).toBe(2)
    expect(doubleRanks.value.get(sharedPokemon)).toBe(4)
    open.value = false
    await nextTick()
    expect(names()).toEqual([])
  })

  it('keeps one ranking available and retries just the failed request', async () => {
    fetchSnapshot.mockImplementation(({ battleMode }) => battleMode === 'double'
      ? Promise.resolve(double) : Promise.reject(new Error('offline')))
    const { open, missing, names, retry } = shared()
    open.value = true
    await nextTick()
    expect(names()).toEqual(['rillaboom'])
    expect(missing.value).toBe('single')
    fetchSnapshot.mockResolvedValueOnce(single)
    retry()
    await nextTick()
    expect(fetchSnapshot).toHaveBeenCalledTimes(3)
    expect(fetchSnapshot).toHaveBeenLastCalledWith({ battleMode: 'single' }, { refresh: true })
    expect(names()).toEqual(['rillaboom', 'garchomp'])
    expect(missing.value).toBe('')
  })

  it('can recover from two empty rankings', async () => {
    fetchSnapshot.mockResolvedValue({ speciesRankings: [] })
    const { open, missing, names, retry } = shared()
    open.value = true
    await nextTick()
    expect(missing.value).toBe('both')
    fetchSnapshot.mockImplementation(({ battleMode }) => Promise.resolve(battleMode === 'double' ? double : single))
    retry()
    await nextTick()
    expect(names()).toEqual(['rillaboom', 'garchomp'])
  })

  it('supports a doubles-only data source without reporting a singles outage', async () => {
    isOpggMetaSource.mockReturnValue(false)
    fetchSnapshot.mockResolvedValue({ speciesBring: [{ speciesId: 'rillaboom', bringRate: 0.3 }] })
    const { open, missing, names } = shared()
    open.value = true
    await nextTick()
    expect(fetchSnapshot).toHaveBeenCalledTimes(1)
    expect(names()).toEqual(['rillaboom'])
    expect(missing.value).toBe('')
  })
})
