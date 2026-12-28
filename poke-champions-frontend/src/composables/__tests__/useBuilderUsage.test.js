import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { fetchMetaRollSpecies, fetchSinglesSpreads } from '../../api/vgcMeta'
import { useBuilderUsage } from '../useBuilderUsage'

vi.mock('../../api/vgcMeta', () => ({
  fetchMetaRollSpecies: vi.fn(),
  fetchSinglesSpreads: vi.fn(),
  METAROLL_SOURCE: { label: 'MetaRoll' },
  SMOGON_SOURCE: { label: 'Smogon' },
}))

const species = ref('')
const mode = ref('double')
let scope
beforeEach(() => {
  scope = effectScope()
  species.value = 'garchomp'
  mode.value = 'double'
  vi.resetAllMocks()
})
afterEach(() => scope.stop())

describe('team builder usage', () => {
  it('shares each request and ignores late results after switching formats or species', async () => {
    let finish
    fetchMetaRollSpecies.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    fetchSinglesSpreads.mockResolvedValueOnce({
      natures: [{ name: 'jolly', percent: 43.7 }],
      spreads: [{ statPoints: { hp: 2, atk: 32, spe: 32 }, percent: 44.5 }],
    }).mockResolvedValueOnce({ natures: [{ name: 'Modest', percent: 50 }] })
    const usage = scope.run(() => useBuilderUsage(species, mode))
    mode.value = 'single'
    await nextTick()
    finish({ natures: [{ name: 'Adamant', percent: 99 }] })
    await nextTick()
    expect(usage.source.value.label).toBe('Smogon')
    expect(usage.natures.value).toEqual([{ id: 'jolly', usage: 43.7 }])
    expect(usage.spreads.value[0].usage).toBe(44.5)
    expect(fetchMetaRollSpecies).toHaveBeenCalledTimes(1)
    expect(fetchSinglesSpreads).toHaveBeenCalledTimes(1)
    species.value = 'primarina'
    await nextTick()
    expect(usage.natures.value).toEqual([{ id: 'modest', usage: 50 }])
    expect(usage.spreads.value).toEqual([])
    expect(fetchSinglesSpreads).toHaveBeenLastCalledWith('primarina')
    species.value = ''
    await nextTick()
    expect(usage.natures.value).toEqual([])
    expect(fetchSinglesSpreads).toHaveBeenCalledTimes(2)
  })

  it('retries the same mode without falling back to the other format', async () => {
    fetchMetaRollSpecies.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      natures: [{ name: 'Adamant', percent: 32.1 }],
    })
    const usage = scope.run(() => useBuilderUsage(species, mode))
    await nextTick()
    expect(usage.status.value).toBe('loadError')
    usage.retry()
    await nextTick()
    expect(usage.source.value.label).toBe('MetaRoll')
    expect(usage.natures.value).toEqual([{ id: 'adamant', usage: 32.1 }])
    expect(fetchSinglesSpreads).not.toHaveBeenCalled()
  })
})
