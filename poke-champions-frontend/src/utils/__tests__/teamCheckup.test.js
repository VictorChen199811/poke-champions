import { describe, expect, it } from 'vitest'
import { checkTeam, checkupMeta, recommendPartners } from '../teamCheckup'
import { attackType } from '../battleRules'

const mon = (apiName, nationalDexNumber, ...types) => ({ apiName, nationalDexNumber, types })
const shark = mon('garchomp',445,'dragon','ground')
const dragon = mon('dragonite',149,'dragon','flying')
const steel = mon('mawile',303,'steel','fairy')
const ice = mon('froslass',478,'ice','ghost')
const water = mon('vaporeon',134,'water')
const fairy = mon('tinkaton',959,'fairy','steel')
const team = [shark,dragon].map((pokemon,slotIdx) => ({ pokemon,slotIdx }))
const roster = [shark,dragon,steel,ice,water,fairy]
const meta = checkupMeta(roster,{speciesRankings:[
  {speciesId:'froslass',rank:2}, {speciesId:'mawile',rank:5},
  {speciesId:'garchomp',rank:1}, {speciesId:'tinkaton',rank:4},
]})
const empty = checkupMeta([],null)
const diagnostic = checkTeam(team,meta)

describe('team checkup', () => {
  it('counts shared and unresisted types separately, including 4× hits', () => {
    expect(diagnostic.defense).toHaveLength(18)
    expect(diagnostic.defense[0]).toMatchObject({type:'ice',weak:2,quad:2,safe:0,values:[4,4]})
    expect(diagnostic.defense[0].threats[0].pokemon).toBe(ice)
    expect(diagnostic.shared).toBe(3)
    expect(diagnostic.exposed).toBe(3)
    expect(diagnostic.defense.find(r=>r.type==='rock')).toMatchObject({weak:1,safe:1})
  })
  it('respects resolved forms and defensive abilities', () => {
    const result = checkTeam([{pokemon:shark,types:['steel'],ability:{name:'levitate'}}],empty)
    expect(result.defense.find(r => r.type==='ground')).toMatchObject({safe:1,weak:0,values:[0]})
    expect(result.defense.find(r => r.type==='ice').values).toEqual([0.5])
  })
  it('does not invent a Normal type for missing data', () => {
    const report = checkTeam([{pokemon:{apiName:'unknown'}}],meta)
    expect(report.incomplete).toBe(true)
    expect(report.defense.every(r => r.values[0] === undefined)).toBe(true)
    expect(recommendPartners(report,roster,meta,'ice',0)).toEqual([])
  })
  it('handles move formats and excludes status moves even with a type', () => {
    expect(attackType({typeName:'GROUND'})).toBe('ground')
    expect(attackType({type:{name:'ice'}})).toBe('ice')
    expect(attackType({type:'ice',category:'STATUS'})).toBe('')
    expect(attackType({type:'ghost',power:0})).toBe('')
  })
  it('checks actual move coverage against the combination of both defending types', () => {
    const report = checkTeam([{pokemon:water,moves:[{type:'ice'},{type:'fire',category:'STATUS'}]}],meta)
    expect(report.gaps.map(x => x.id)).toEqual(['froslass','tinkaton','mawile'])
    expect(report.options[0]).toEqual({type:'fire',count:3})
    expect(report.unarmed).toBe(0)
  })
  it('handles tournament usage and caps matched threats at 24', () => {
    const usage = checkupMeta(roster,{speciesBring:[{speciesId:'mawile',bringRate:0.1},{speciesId:'dragonite',bringRate:0.9}]})
    expect(usage.leaders[0]).toMatchObject({id:'dragonite',rank:null})
    const list = Array.from({length:30},(_,i)=>mon('test'+i,i+1,'normal'))
    expect(checkupMeta(list,{speciesRankings:list.map(p=>({speciesId:p.apiName}))}).leaders).toHaveLength(24)
  })
  it('offers distinct defensive profiles and prefers a ranked tie winner', () => {
    const rows = recommendPartners(diagnostic,roster,meta,'ice',2)
    expect(rows.map(x=>x.pokemon)).toEqual([fairy,water,ice])
    expect(rows[0].helped).toContain('dragon')
    expect(rows[0].cost).toContain('fire')
    expect(rows[0].exposed).toBeLessThan(diagnostic.exposed)
  })
  it('excludes duplicate species, alternate forms and Mega-only slots', () => {
    const invalid = [mon('form',445,'water'),{...steel,mega:true},{...fairy,isMega:true},mon('unknown',100)]
    expect(recommendPartners(diagnostic,invalid,meta,'ice',1)).toEqual([])
  })
  it('recomputes the full lineup for the selected replacement without editing it', () => {
    const input = [...team,{pokemon:ice,slotIdx:3}]
    const before = JSON.stringify(input)
    const report = checkTeam(input,empty)
    const rows = recommendPartners(report,roster,empty,'ice',0)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const after = checkTeam([{pokemon:row.pokemon,slotIdx:0},...input.slice(1)],empty)
      expect(row.shared).toBe(after.shared)
      expect(row.exposed).toBe(after.exposed)
      expect(row.mult).toBeLessThan(1)
    }
    expect(JSON.stringify(input)).toBe(before)
  })
  it('keeps existing immunity and does not propose an equal or weaker resistance', () => {
    expect(recommendPartners(checkTeam([{pokemon:steel,slotIdx:4}],empty),roster,empty,'dragon',4)).toEqual([])
    expect(recommendPartners(checkTeam([],empty),roster,empty,'fire',1)).toEqual([])
  })
  it('counts attackers once per category and flags duplicate items and forms', () => {
    const physical = {category:'PHYSICAL',type:'dragon'}
    const mixed = {pokemon:shark,heldItem:{name:'Scarf'},moves:[physical,physical,{category:'SPECIAL',type:'fire'}]}
    const result = checkTeam([mixed,{pokemon:mon('other',445,'ground'),heldItem:{name:'scarf'}}],empty)
    expect(result).toMatchObject({physical:1,special:1,unarmed:1})
    expect(result.duplicates.map(d => d.kind)).toEqual(['duplicateSpecies','duplicateItem'])
  })
})
