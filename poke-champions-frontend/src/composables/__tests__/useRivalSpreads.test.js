import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { fetchMetaRollSpecies } from '../../api/vgcMeta'
import { commonRivalProfile, rivalSpeed } from '../../utils/buildGoals'
import { useRivalSpreads } from '../useRivalSpreads'

vi.mock('../../api/vgcMeta', () => ({ fetchMetaRollSpecies: vi.fn() }))

const pokemon = { apiName: 'rillaboom', speed: 85 }
const roll = {
  natures: [{ name: 'Adamant' }, { name: 'Jolly' }],
  spreads: [{ statPoints: { hp: 32, atk: 32, spe: 2 } }, { statPoints: { spe: 32 } }],
}
let scope
beforeEach(() => {
  scope = effectScope()
  fetchMetaRollSpecies.mockReset()
})
afterEach(() => scope.stop())

describe('common rival spreads', () => {
  it('uses the leading spread and nature in both the picker and the saved build', () => {
    const profile = commonRivalProfile(pokemon, roll)
    expect(profile).toEqual({
      nature: 'adamant', speed: 107,
      build: { p: 'rillaboom', sp: [32,32,0,0,0,2], n: [1,0,-1,0,0] },
    })
    expect(rivalSpeed(pokemon, profile.build)).toBe(profile.speed)
  })

  it('allows a real zero Speed spread with a lowering nature', () => {
    const result = commonRivalProfile(pokemon, {
      natures: [{ name: 'Brave' }], spreads: [{ statPoints: { hp: 32, atk: 32, def: 2 } }],
    })
    expect(result.speed).toBe(94)
    expect(result.nature).toBe('brave')
  })

  it('uses a neutral uninvested benchmark for invalid or missing data', () => {
    for (const data of [null, { ...roll, spreads: [{ statPoints: { spe: 33 } }] }, { ...roll, natures: [] }]) {
      const result = commonRivalProfile(pokemon, data)
      expect(result.speed).toBe(105)
      expect(result.nature).toBeUndefined()
    }
  })

  it('does not request doubles data for singles or accept late values after switching', async () => {
    let resolve
    fetchMetaRollSpecies.mockReturnValueOnce(new Promise(done => { resolve = done }))
    const mode = ref('double')
    const profiles = scope.run(() => useRivalSpreads(ref([pokemon]), mode))
    expect(profiles.size).toBe(0)
    mode.value = 'single'
    await nextTick()
    resolve(roll)
    await nextTick()
    await nextTick()
    expect(fetchMetaRollSpecies).toHaveBeenCalledTimes(1)
    expect(profiles.get('rillaboom').speed).toBe(105)
  })

  it('keeps a failed lookup local to one rival', async () => {
    fetchMetaRollSpecies.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(roll)
    const profiles = scope.run(() => useRivalSpreads(ref([{ apiName: 'garchomp', speed: 102 }, pokemon]), ref('double')))
    await nextTick()
    await nextTick()
    expect(profiles.get('garchomp').speed).toBe(122)
    expect(profiles.get('rillaboom').speed).toBe(107)
  })
})
