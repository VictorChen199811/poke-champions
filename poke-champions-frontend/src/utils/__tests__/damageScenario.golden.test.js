import { describe, it, expect } from 'vitest'
import { calcScenario } from '../damageScenario'
import golden from './fixtures/damageScenario.golden.json'

/**
 * 由 Smogon 傷害計算機冠軍賽規則產生的情境（全部攻擊招式，每招最多 2 組，
 * 隨機搭配特性、道具、異常狀態、HP、天候、場地、壁、雙打條件）。
 * 重新產生：node scripts/compare-damage-calc.mjs --write-scenarios
 */
describe('calcScenario 與 Smogon 冠軍賽規則一致', () => {
  it.each(golden.cases.map((c) => [c.name, c]))('%s', (_, c) => {
    const r = calcScenario(c.input)
    const hits = r.immune ? [Array(16).fill(0)] : r.hitRolls
    expect(hits).toEqual(c.hits)
  })
})
