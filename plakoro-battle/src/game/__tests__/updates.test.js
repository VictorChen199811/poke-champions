import { describe, it, expect } from 'vitest'
import { UPDATES, UPDATE_KINDS, latestUpdates } from '../updates.js'
import zh from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'

describe('最新更新', () => {
  it('每筆記錄都有日期，且每項變動的種類與數量都合法', () => {
    expect(UPDATES.length).toBeGreaterThan(0)
    for (const e of UPDATES) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(e.changes.length).toBeGreaterThan(0)
      for (const c of e.changes) {
        expect(UPDATE_KINDS).toContain(c.kind)
        for (const k of ['added', 'changed', 'removed']) expect(Number.isInteger(c[k]) && c[k] >= 0).toBe(true)
        expect(c.added + c.changed + c.removed).toBeGreaterThan(0)
        if (c.ids) expect(Array.isArray(c.ids)).toBe(true)
      }
    }
  })
  it('同一天只有一筆，新的排在前面', () => {
    const dates = UPDATES.map((e) => e.date)
    expect(new Set(dates).size).toBe(dates.length)
    expect(dates).toEqual([...dates].sort().reverse())
    expect(latestUpdates(1)).toHaveLength(1)
  })
  it('每種資料在三個語言都有名稱', () => {
    for (const l of [zh, en, ja]) for (const k of UPDATE_KINDS) expect(l.home.updates.kinds[k]).toBeTruthy()
  })
})
