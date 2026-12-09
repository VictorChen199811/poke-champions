import { describe, it, expect } from 'vitest'
import { hasMoveFlags, isContactMove, hasSecondaryEffect, isSpreadMove } from '../../data/moveFlags.js'

describe('招式旗標（硬爪、強行、全體技）', () => {
  it('接觸類招式', () => {
    expect(isContactMove('close-combat')).toBe(true)
    expect(isContactMove('body-slam')).toBe(true)
    expect(isContactMove('earthquake')).toBe(false)
    expect(isContactMove('thunderbolt')).toBe(false)
  })
  it('有追加效果的招式', () => {
    expect(hasSecondaryEffect('body-slam')).toBe(true)
    expect(hasSecondaryEffect('rock-slide')).toBe(true)
    expect(hasSecondaryEffect('close-combat')).toBe(false)
    expect(hasSecondaryEffect('earthquake')).toBe(false)
  })
  it('全體技', () => {
    expect(isSpreadMove('earthquake')).toBe(true)
    expect(isSpreadMove('rock-slide')).toBe(true)
    expect(isSpreadMove('hyper-voice')).toBe(true)
    expect(isSpreadMove('close-combat')).toBe(false)
  })
  it('名稱含撇號的招式轉成去掉撇號的 slug', () => {
    expect(hasMoveFlags('kings-shield')).toBe(true)
  })
  it('不在表內的招式回報未收錄，各旗標都視為不成立', () => {
    expect(hasMoveFlags('not-a-move')).toBe(false)
    expect(isContactMove('not-a-move')).toBe(false)
  })
})
