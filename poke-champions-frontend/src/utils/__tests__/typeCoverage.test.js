import { describe, it, expect } from 'vitest'
import { ALL_TYPES, getAttackCoverageByTypes } from '../../composables/useTeamStore.js'

const names = (list) => list.map((x) => x.type).sort()

describe('攻擊方屬性覆蓋', () => {
  it('沒有選屬性時回傳 null', () => {
    expect(getAttackCoverageByTypes([])).toBeNull()
    expect(getAttackCoverageByTypes(['not-a-type'])).toBeNull()
  })

  it('單一屬性：地面對 18 種防禦屬性的分桶', () => {
    const c = getAttackCoverageByTypes(['ground'])
    expect(names(c.superEffective)).toEqual(['electric', 'fire', 'poison', 'rock', 'steel'])
    expect(names(c.resisted)).toEqual(['bug', 'grass'])
    expect(names(c.noEffect)).toEqual(['flying'])
  })

  it('每個防禦屬性只會落在一個分桶', () => {
    const c = getAttackCoverageByTypes(['ghost'])
    const total = c.superEffective.length + c.neutral.length + c.resisted.length + c.noEffect.length
    expect(total).toBe(ALL_TYPES.length)
  })

  it('多個屬性取最佳倍率：地面打不到飛行，加上冰就變效果絕佳', () => {
    const c = getAttackCoverageByTypes(['ground', 'ice'])
    expect(names(c.noEffect)).toEqual([])
    expect(names(c.superEffective)).toContain('flying')
    expect(names(c.superEffective)).toContain('steel')
  })
})
