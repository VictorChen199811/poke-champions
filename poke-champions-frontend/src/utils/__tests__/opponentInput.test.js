import { describe, expect, it } from 'vitest'
import { fromAdvisorQuery, isNameList, parseOpponentNames, toAdvisorQuery } from '../opponentInput'

const roster = [
  { apiName: 'garchomp', displayName: 'Garchomp', chineseName: '烈咬陸鯊', japaneseName: 'ガブリアス', nationalDexNumber: 445 },
  { apiName: 'garchomp-mega', displayName: 'Mega Garchomp', chineseName: '超級烈咬陸鯊', japaneseName: 'ガブリアス', nationalDexNumber: 445, mega: true },
  { apiName: 'basculegion-male', displayName: 'Basculegion Male', chineseName: '幽尾玄魚 (雄性的樣子)', japaneseName: 'イダイトウ', nationalDexNumber: 902 },
  { apiName: 'basculegion-female', displayName: 'Basculegion Female', chineseName: '幽尾玄魚 (雌性的樣子)', japaneseName: 'イダイトウ', nationalDexNumber: 902 },
  { apiName: 'heatran', displayName: 'Heatran', chineseName: '席多藍恩', japaneseName: 'ヒードラン', nationalDexNumber: 485 },
]
const names = (r) => r.found.map((p) => p.apiName)

describe('貼上名單', () => {
  it('接受頓號、逗號、換行與編號，中英日文混用', () => {
    expect(names(parseOpponentNames('烈咬陸鯊、Heatran', roster))).toEqual(['garchomp', 'heatran'])
    expect(names(parseOpponentNames('1. ガブリアス\n2. 席多藍恩', roster))).toEqual(['garchomp', 'heatran'])
  })

  it('名稱只寫開頭時，同一種寶可夢取第一個型態', () => {
    expect(names(parseOpponentNames('幽尾玄魚,Heatran', roster))).toEqual(['basculegion-male', 'heatran'])
  })

  it('Showdown 格式只取種族，不把招式當成寶可夢', () => {
    const text = 'Chompy (Garchomp) @ Life Orb\nAbility: Rough Skin\n- Earthquake\n\nHeatran @ Air Balloon\nAbility: Flash Fire\n- Heat Wave'
    expect(parseOpponentNames(text, roster)).toMatchObject({ unknown: [] })
    expect(names(parseOpponentNames(text, roster))).toEqual(['garchomp', 'heatran'])
  })

  it('列出找不到的名稱，重複的只留一隻', () => {
    const r = parseOpponentNames('烈咬陸鯊、Garchomp、不存在', roster)
    expect(names(r)).toEqual(['garchomp'])
    expect(r.unknown).toEqual(['不存在'])
  })

  it('單一名稱不當成名單', () => {
    expect(isNameList('烈咬陸鯊')).toBe(false)
    expect(isNameList('Mr. Mime')).toBe(false)
    expect(isNameList('烈咬陸鯊、席多藍恩')).toBe(true)
  })
})

describe('網址參數', () => {
  it('寫入後可以還原', () => {
    const q = toAdvisorQuery({ format: 'doubles', opponents: [roster[0], null, roster[4]] })
    expect(q).toEqual({ f: 'doubles', opp: 'garchomp,heatran' })
    const back = fromAdvisorQuery(q, roster)
    expect(back.format).toBe('doubles')
    expect(back.opponents).toEqual([roster[0], roster[4]])
  })

  it('單打也明確寫入網址，並沿用舊版沒有賽制的單打連結', () => {
    expect(toAdvisorQuery({ format: 'singles', opponents: [] })).toEqual({ f: 'singles' })
    expect(fromAdvisorQuery({ opp: 'garchomp' }, roster).format).toBe('singles')
  })

  it('忽略不認識、重複、Mega 與不合法的值', () => {
    const r = fromAdvisorQuery({ f: 'x', opp: 'garchomp,garchomp,garchomp-mega,<script>,heatran' }, roster)
    expect(r.format).toBe('singles')
    expect(r.opponents.map((p) => p.apiName)).toEqual(['garchomp', 'heatran'])
  })
})
