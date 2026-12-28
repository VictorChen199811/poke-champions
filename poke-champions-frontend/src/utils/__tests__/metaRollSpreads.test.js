import { describe, expect, it } from 'vitest'
import { commonSpreads } from '../metaRollSpreads'

describe('team builder common spreads', () => {
  it('maps all six stats without requiring a nature or converting percentages to fractions', () => {
    const spreads = [{ statPoints: { hp: 20, def: 4, spa: 12, spd: 8, spe: 22 }, percent: 11.5 }]
    expect(commonSpreads({ spreads })).toEqual([{
      statPoints: { hp: 20, attack: 0, defense: 4, specialAttack: 12, specialDefense: 8, speed: 22 },
      usage: 11.5,
    }])
  })

  it('selects the three most used valid spreads, keeping source order on ties', () => {
    const spreads = [
      { statPoints: { hp: 33 }, percent: 50 },
      { statPoints: { hp: 32, atk: 32, spe: 3 }, percent: 40 },
      { statPoints: { atk: 12 }, percent: null },
      { statPoints: { atk: 14 }, percent: 8 },
      { statPoints: { atk: 18 }, percent: 8 },
      { statPoints: { atk: 32 }, percent: 20 },
    ]
    expect(commonSpreads({ spreads }).map(row => row.statPoints.attack)).toEqual([32, 14, 18])
  })

  it('keeps unknown usage distinct from zero and omits missing or empty spreads', () => {
    expect(commonSpreads({ spreads: [{ statPoints: { atk: 32 } }] })[0].usage).toBeNull()
    for (const data of [null, { message: 'no data' }, { spreads: [null, {}, { statPoints: {} }] }]) {
      expect(commonSpreads(data)).toEqual([])
    }
  })
})
