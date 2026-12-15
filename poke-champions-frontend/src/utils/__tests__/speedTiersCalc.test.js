import { describe, it, expect } from 'vitest'
import {
  calcSpeeds,
  calcDoubled,
  calcSpreadSpeed,
  applySpeedBoost,
  buildActualSpeedGroups,
  SPEED_SPREADS,
} from '../speedTiersCalc.js'

describe('calcDoubled', () => {
  it('急速×2 = 已捨去的急速再 ×2（風妖精 116 → 368，不是 369）', () => {
    expect(calcSpeeds(116).extreme).toBe(184)
    expect(calcDoubled(116).extremeDoubled).toBe(368)
  })

  it('種族速度 5–200 全部等於 extreme × 2', () => {
    for (let b = 5; b <= 200; b++) {
      expect(calcDoubled(b).extremeDoubled).toBe(calcSpeeds(b).extreme * 2)
    }
  })

  it('滿速×2 = (種族+52)×2', () => {
    expect(calcDoubled(100).maxDoubled).toBe(304)
  })
})

describe('實際速度排序', () => {
  const spread = (key) => SPEED_SPREADS.find((s) => s.key === key)

  it('無努力／滿速／極速與 calcSpeeds 完全一致（種族速度 5–200）', () => {
    for (let b = 5; b <= 200; b++) {
      const s = calcSpeeds(b)
      expect(calcSpreadSpeed(b, spread('noEv'))).toBe(s.noEv)
      expect(calcSpreadSpeed(b, spread('max'))).toBe(s.maxSpd)
      expect(calcSpreadSpeed(b, spread('extreme'))).toBe(s.extreme)
    }
  })

  it('最慢＝無努力 ×0.9 後捨去', () => {
    expect(calcSpreadSpeed(35, spread('min'))).toBe(49)
  })

  it('能力階級：+1 為 1.5 倍、+2 為 2 倍、-1 為 2/3，皆捨去', () => {
    expect(applySpeedBoost(277, 2)).toBe(554)
    expect(applySpeedBoost(277, 1)).toBe(415)
    expect(applySpeedBoost(277, -1)).toBe(184)
    expect(applySpeedBoost(277, 0)).toBe(277)
  })

  it('由快到慢排序，同速的不同組合合併成一組', () => {
    // 種族 80 無努力 = 100；種族 48 滿速 = 100
    const list = [{ apiName: 'a', speed: 80 }, { apiName: 'b', speed: 48 }, { apiName: 'c', speed: 80 }]
    const groups = buildActualSpeedGroups(list, ['max', 'noEv'], [0])
    expect(groups.map((g) => g.speed)).toEqual([132, 100, 68])
    expect(groups[1].lines.map((l) => [l.base, l.spread, l.pokemon.map((p) => p.apiName)])).toEqual([
      [80, 'noEv', ['a', 'c']],
      [48, 'max', ['b']],
    ])
  })

  it('沒有選任何配點或階級時回傳空清單', () => {
    expect(buildActualSpeedGroups([{ speed: 80 }], [], [0])).toEqual([])
    expect(buildActualSpeedGroups([{ speed: 80 }], ['max'], [])).toEqual([])
  })
})
