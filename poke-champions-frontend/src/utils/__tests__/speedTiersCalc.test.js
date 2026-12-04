import { describe, it, expect } from 'vitest'
import { calcSpeeds, calcDoubled } from '../speedTiersCalc.js'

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
