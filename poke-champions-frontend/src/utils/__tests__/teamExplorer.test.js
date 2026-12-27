import { describe, expect, it } from 'vitest'
import { metaSuggestions, teamFilters, teamListQuery, tacticIcons } from '../teamExplorer'
import zh from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'

describe('team exploration', () => {
  it('uses exact form slugs and at most six distinct members', () => {
    expect(teamFilters({ pokemon:'Pikachu,pikachu,raichu-alola,b,c,d,e,f', q:' Rain ', tactic:'rain' }))
      .toEqual({ pokemon:'pikachu,raichu-alola,b,c,d,e', q:'Rain', tactic:'rain' })
    expect(teamFilters({ pokemon:'xxx%,bad name', tactic:'constructor' }))
      .toEqual({ pokemon:'', q:'', tactic:'' })
  })

  it('round trips search state through details without carrying unrelated parameters', () => {
    const state = { q:'晴 100%', pokemon:'eevee', tactic:'sun', format:'singles', page:'2', sort:'popular' }
    expect(teamListQuery({ ...state, ref:'share' })).toEqual(state)
    expect(teamListQuery({})).toEqual({})
    expect(teamFilters({ q:['a'.repeat(160),'ignored'] }).q).toHaveLength(100)
  })

  it('matches the actual rank, gender aliases and base forms without overwriting cached data', () => {
    const roster = [{ apiName:'indeedee-female' }, { apiName:'charizard-mega-x', mega:true }, { apiName:'charizard' }]
    const data = { speciesRankings:[
      { speciesId:'charizard', rank:7 }, { speciesId:'charizard-mega-x', rank:1 },
      { speciesId:'indeedee-f', rank:3 }, { speciesId:'indeedee-female', rank:5 },
      { speciesId:'other', rank:2 },
    ] }
    expect(metaSuggestions(data, roster, true)).toEqual([{ mon:roster[0], value:3 }, { mon:roster[2], value:7 }])
    expect(data.speciesRankings[0].rank).toBe(7)
  })

  it('uses the highest tournament bring rates when the source is Limitless', () => {
    const roster = Array.from({ length:8 }, (_, i) => ({ apiName:'mon-' + i }))
    const speciesBring = roster.map((p,i) => ({ speciesId:p.apiName, bringRate:i / 10 }))
    expect(metaSuggestions({ speciesBring }, roster, false).map(r => r.value)).toEqual([.7,.6,.5,.4,.3,.2])
    expect(metaSuggestions({ speciesBring }, roster, true)).toEqual([])
    expect(metaSuggestions(null, roster, false)).toEqual([])
  })

  it('provides a label and evidence for each tactic in all locales', () => {
    for (const language of [zh,en,ja]) {
      expect(Object.keys(language.explore.types).sort()).toEqual(Object.keys(tacticIcons).sort())
      for (const key of Object.keys(tacticIcons)) expect(language.explore.cues[key]).toBeTruthy()
    }
  })
})
