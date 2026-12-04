import { describe, it, expect } from 'vitest'
import { calcDamageRange, computeModifiers } from '../damageCalc.js'

const base = { level: 50, power: 100, attack: 150, defense: 100, stab: 1.5 }

describe('calcDamageRange', () => {
  it('屬性免疫（×0）時傷害為 0，並標記 immune', () => {
    const r = calcDamageRange({ ...base, typeMultiplier: 0 })
    expect(r).toMatchObject({ min: 0, max: 0, immune: true })
  })

  it('特性免疫（其他倍率 0）時傷害為 0', () => {
    const r = calcDamageRange({ ...base, typeMultiplier: 2, otherMultiplier: 0 })
    expect(r).toMatchObject({ min: 0, max: 0, immune: true })
  })

  it('一般命中時至少 1 點傷害、且不標記 immune', () => {
    const r = calcDamageRange({ ...base, power: 10, attack: 5, defense: 300, typeMultiplier: 0.25 })
    expect(r.min).toBeGreaterThanOrEqual(1)
    expect(r.immune).toBeUndefined()
  })
})

describe('computeModifiers', () => {
  const phys = { isPhysical: true, moveType: 'dragon', typeMult: 2 }

  it('反射壁讓物理傷害 ×0.5', () => {
    expect(computeModifiers({ ...phys, screen: 'reflect' }).mod).toBe(0.5)
  })

  it('擊中要害時無視反射壁（只剩要害 ×1.5）', () => {
    expect(computeModifiers({ ...phys, screen: 'reflect', crit: true }).mod).toBe(1.5)
  })

  it('擊中要害時也無視極光幕與雙打壁', () => {
    expect(computeModifiers({ ...phys, screen: 'auroraVeil', doubleScreen: true, crit: true }).mod).toBe(1.5)
  })

  it('要害＋反射壁的傷害約為無加成的 1.5 倍', () => {
    const plain = calcDamageRange({ ...base, typeMultiplier: 2 })
    const { mod } = computeModifiers({ ...phys, screen: 'reflect', crit: true })
    const critR = calcDamageRange({ ...base, typeMultiplier: 2, otherMultiplier: mod })
    expect(critR.max).toBe(Math.floor(plain.base * 1.5 * 2 * 1.5))
    expect(critR.max).toBeGreaterThan(plain.max)
  })

  it('飄浮讓地面招式倍率變 0，其他屬性不受影響', () => {
    expect(computeModifiers({ isPhysical: true, moveType: 'ground', typeMult: 2, defAbility: 'levitate' }).mod).toBe(0)
    expect(computeModifiers({ isPhysical: true, moveType: 'rock', typeMult: 2, defAbility: 'levitate' }).mod).toBe(1)
  })
})
