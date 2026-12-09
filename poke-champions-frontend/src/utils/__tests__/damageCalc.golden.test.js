import { describe, it, expect } from 'vitest'
import { calculateDamage } from '../damageCalc.js'
import golden from './fixtures/damageCalc.golden.json'

// 期望值來自 Smogon 傷害計算機（@smogon/calc）的冠軍賽規則，逐段比對 16 段亂數
describe('與 Smogon 冠軍賽計算結果一致', () => {
  for (const c of golden.cases) {
    it(c.name, () => {
      expect(calculateDamage({ level: 50, ...c.input }).rolls).toEqual(c.rolls)
    })
  }
})
