import { describe, expect, it } from 'vitest'
import { cleanRecord, parseRecords, mergeRecords, summarize, winRate, MAX_RECORDS } from '../account/recordData.js'

const rec = (over = {}) => ({ id: 'a1', at: 1000, mode: 'cpu', level: 'hard', me: 'pikachu', foe: 'eevee', win: true, first: true, turns: 7, ...over })

describe('cleanRecord', () => {
  it('留下合法欄位，丟掉多餘的', () => {
    expect(cleanRecord({ ...rec(), extra: 1 })).toEqual(rec())
  })
  it('不合法的寶可夢、模式、時間、id 都不收', () => {
    expect(cleanRecord(rec({ me: 'mewtwo' }))).toBeNull()
    expect(cleanRecord(rec({ mode: 'rank' }))).toBeNull()
    expect(cleanRecord(rec({ at: -1 }))).toBeNull()
    expect(cleanRecord(rec({ id: 'a b' }))).toBeNull()
    expect(cleanRecord(null)).toBeNull()
  })
  it('難度只屬於電腦對戰，對手名字只屬於好友對戰，名字過長會截斷', () => {
    expect(cleanRecord(rec({ mode: 'pvp', foeName: 'x'.repeat(40) }))).toMatchObject({ mode: 'pvp', foeName: 'x'.repeat(24) })
    expect(cleanRecord(rec({ mode: 'pvp' })).level).toBeUndefined()
    expect(cleanRecord(rec({ foeName: 'Bob' })).foeName).toBeUndefined()
    expect(cleanRecord(rec({ level: 'insane' })).level).toBeUndefined()
  })
})

describe('parseRecords / mergeRecords', () => {
  it('壞掉的 JSON 回傳空陣列', () => {
    expect(parseRecords('{')).toEqual([])
    expect(parseRecords('{"a":1}')).toEqual([])
    expect(parseRecords(undefined)).toEqual([])
  })
  it('同一個 id 只留一筆，依時間新到舊', () => {
    const out = mergeRecords([rec({ id: 'x', at: 1 }), rec({ id: 'y', at: 3 })], [rec({ id: 'x', at: 9 }), rec({ id: 'z', at: 2 })])
    expect(out.map((r) => r.id)).toEqual(['y', 'z', 'x'])
  })
  it('超過上限只留最新的', () => {
    const many = Array.from({ length: MAX_RECORDS + 10 }, (_, i) => rec({ id: `r${i}`, at: i + 1 }))
    const out = mergeRecords(many)
    expect(out).toHaveLength(MAX_RECORDS)
    expect(out[0].at).toBe(MAX_RECORDS + 10)
  })
  it('最多筆數的紀錄存成字串也放得進資料庫規則的上限', () => {
    const many = Array.from({ length: MAX_RECORDS }, (_, i) => rec({ id: `${Date.now().toString(36)}-${String(i).padStart(8, '0')}`, at: Date.now(), mode: 'pvp', foeName: '長'.repeat(24), level: undefined, turns: 999 - 1 }))
    expect(JSON.stringify(mergeRecords(many)).length).toBeLessThanOrEqual(60000)
  })
})

describe('summarize', () => {
  const list = [
    rec({ id: '1', at: 6, win: true }),
    rec({ id: '2', at: 5, win: true, first: false }),
    rec({ id: '3', at: 4, win: false, level: 'easy', me: 'eevee' }),
    rec({ id: '4', at: 3, win: true, mode: 'pvp', level: undefined, foeName: 'A' }),
  ]
  const s = summarize(mergeRecords(list))
  it('總計、各方式、先後攻', () => {
    expect(s.total).toEqual({ games: 4, wins: 3 })
    expect(s.byMode.hard).toEqual({ games: 2, wins: 2 })
    expect(s.byMode.easy).toEqual({ games: 1, wins: 0 })
    expect(s.byMode.pvp).toEqual({ games: 1, wins: 1 })
    expect(s.byOrder.first).toEqual({ games: 3, wins: 2 })
    expect(s.byOrder.second).toEqual({ games: 1, wins: 1 })
  })
  it('各寶可夢依場數排序', () => {
    expect(s.byPokemon).toEqual([{ id: 'pikachu', games: 3, wins: 3 }, { id: 'eevee', games: 1, wins: 0 }])
  })
  it('連勝從最新一場往回數，連敗是負數', () => {
    expect(s.streak).toBe(2)
    expect(summarize(mergeRecords([rec({ id: 'a', at: 2, win: false }), rec({ id: 'b', at: 1, win: false })])).streak).toBe(-2)
    expect(summarize([]).streak).toBe(0)
  })
  it('沒有場數時勝率是 0', () => {
    expect(winRate({ games: 0, wins: 0 })).toBe(0)
    expect(winRate({ games: 4, wins: 3 })).toBe(0.75)
  })
})
