import { describe, expect, it } from 'vitest'
import { battleProfile, checkDuel, damageQuery, matchupBonus, tally, usageMember } from '../checkupBattle'
import { checkTeam, checkupMeta, recommendPartners } from '../teamCheckup'

const mon = (apiName,types,extra = {}) => ({
  apiName,types,hp:80,attack:100,specialAttack:100,defense:80,specialDefense:80,speed:80,...extra,
})
const move = (name,type,power,category = 'PHYSICAL') => ({ name,type,power,category })
const eq = move('earthquake','ground',100)
const ice = move('ice-beam','ice',90,'SPECIAL')
const shark = mon('garchomp',['ground','dragon'])
const foe = mon('glaceon',['ice'])
const build = (pokemon,moves = [],extra = {}) => battleProfile({pokemon,moves,...extra})
const single = (a,b,rule) => checkDuel(a,b,'single',rule)

describe('checkup matchup inputs', () => {
  it('uses only known unique moves and a valid observed spread', () => {
    const row = { moves:['Earthquake','Unknown','Earthquake'].map(moveName => ({ moveName })),
      abilities:[{abilityName:'Rough Skin'}], items:[{itemLabel:'Choice Scarf'}] }
    const catalogs = { moves:new Map([['earthquake',eq]]),items:new Map(),abilities:new Map() }
    const roll = { spreads:[{ statPoints:{ atk:32,hp:2,spe:32 } }],natures:[{name:'Jolly'}] }
    const member = usageMember(shark,row,catalogs,roll)
    expect(member).toMatchObject({ source:'observed',nature:'jolly',moves:[eq],statPoints:{speed:32} })
    expect(battleProfile(member).box).toMatchObject({ability:'rough-skin',item:'choice-scarf'})
    roll.spreads[0].statPoints.spe = 33
    expect(usageMember(shark,row,catalogs,roll).source).toBe('estimate')
  })
  it('rejects incomplete stats or invalid points, uses the active form and ignores its stone', () => {
    expect(build({...shark,attack:0})).toBeNull()
    expect(build(shark,[],{statPoints:{attack:33}})).toBeNull()
    expect(build(shark,[],{statPoints:{attack:32,speed:32,hp:3}})).toBeNull()
    const mega = { ...shark,apiName:'garchomp-mega',mega:true,speed:92 }
    const own = build(shark,[],{display:mega,heldItem:{name:'garchompite'}})
    expect(own.box.pokemon).toEqual(mega)
    expect(own.box.item).toBeNull()
  })
  it('distinguishes missing attacks from an actual immunity', () => {
    const empty = single(build(shark),build(foe,[move('protect','normal',0,'STATUS')]))
    expect(empty).toMatchObject({attack:null,incoming:null,survives:null})
    expect(matchupBonus(empty)).toBe(0)
    const immune = single(build(foe,[],{ability:'levitate'}),build(shark,[eq]))
    expect(immune.incoming.result.max).toBe(0)
    expect(immune.survives).toBe(true)
    expect(tally([empty,immune,null])).toEqual({
      faster:{count:0,total:2},ko:{count:0,total:0},tank:{count:1,total:1},
    })
    expect(single(immune.own,build(shark,[eq],{ability:'mold-breaker'})).incoming.result.min).toBeGreaterThan(0)
  })
})

describe('speed, attacks and survival', () => {
  it('compares actual stats, scarf, Tailwind, ties and Trick Room', () => {
    const a = build(shark,[],{heldItem:'choice-scarf'})
    const b = build(foe)
    expect(single(a,b)).toMatchObject({speed:150,rival:100,order:1})
    expect(single(a,b,'room').order).toBe(-1)
    expect(single(b,b,'room').order).toBe(0)
    expect(single(b,a,'wind')).toMatchObject({speed:200,rival:150,order:1})
  })
  it('shares the entry weather with speed and damage calculations', () => {
    const water = build(mon('kingdra',['water']),[move('surf','water',90,'SPECIAL')],{ability:'swift-swim'})
    const rain = single(water,build(foe,[],{ability:'drizzle'}))
    expect(rain).toMatchObject({field:{weather:'rain'},speed:200})
    expect(rain.attack.result.min).toBeGreaterThan(single(water,build(foe)).attack.result.max)
  })
  it('applies spread reduction, Intimidate and Clear Amulet', () => {
    const a = build(shark,[eq])
    const b = build(foe,[],{ability:'intimidate'})
    const normal = single(a,build(foe)).attack.result.max
    expect(single(a,b).attack.result.max).toBeLessThan(normal)
    expect(single(build(shark,[eq],{heldItem:'clear-amulet'}),b).attack.result.max).toBe(normal)
    expect(checkDuel(a,build(foe),'double').attack.result.max).toBeLessThan(normal)
  })
  it('applies damage modifiers on both sides and exports the same scenario', () => {
    const a = build(shark,[eq],{heldItem:'choice-band'})
    const b = build(foe,[ice],{heldItem:'assault-vest'})
    const hit = single(a,b).attack
    expect(hit.result.min).toBeGreaterThan(single(build(shark,[eq]),b).attack.result.max)
    expect(single(b,b).attack.result.max).toBeLessThan(single(b,build(foe)).attack.result.min)
    const json = JSON.parse(Buffer.from(damageQuery(hit).calc,'base64url').toString())
    expect(json).toMatchObject({v:1,a:{p:'garchomp',it:'choice-band'},d:{p:'glaceon',it:'assault-vest'},
      f:{fm:'singles'},m:{s:'earthquake',o:{atkSpeed:100,defSpeed:100}}})
  })
  it('picks the best attack and handles sash, Sturdy and multi-hit moves', () => {
    const attacker = build(foe,[eq,ice])
    const sash = build(shark,[],{heldItem:'focus-sash'})
    expect(single(build(shark),attacker).incoming).toMatchObject({move:ice,chance:1})
    expect(single(sash,attacker)).toMatchObject({survives:true,incoming:{endure:true,chance:0}})
    expect(single(build(shark,[],{ability:'sturdy'}),attacker).survives).toBe(true)
    const multi = build(foe,[move('icicle-spear','ice',25)],{ability:'skill-link'})
    expect(single(sash,multi).incoming).toMatchObject({chance:1,result:{nHits:5}})
  })
  it.each([['storm-drain','water'],['well-baked-body','fire']])('respects %s unless bypassed', (ability,type) => {
    const defender = build(foe,[],{ability})
    const moves = [move('test',type,80)]
    expect(single(build(shark,moves),defender).attack.result.max).toBe(0)
    expect(single(build(shark,moves,{ability:'mold-breaker'}),defender).attack.result.min).toBeGreaterThan(0)
  })
})

describe('partner scoring', () => {
  it('uses opening immunities in the report and reranks equivalent partners by their matchup', () => {
    const meta = checkupMeta([],null)
    const metal = mon('steelix',['steel'])
    const balloon = checkTeam([{pokemon:metal,heldItem:{name:'air-balloon'}}],meta)
    expect(balloon.defense.find(x=>x.type==='ground').values).toEqual([0])
    const report = checkTeam([{pokemon:metal,slotIdx:0}],meta)
    const roster = [mon('a',['electric']),mon('b',['electric'],{speed:110})]
    const rival = build(shark,[eq])
    const profiles = new Map(roster.map(p => [p.apiName,build(p,p.apiName==='b'?[ice]:[eq],{ability:'levitate'})]))
    expect(recommendPartners(report,roster,meta,'ground',1)).toHaveLength(0)
    const result = recommendPartners(report,roster,meta,'ground',1,{profiles,score(profile,row) {
      const duel = single(profile,rival)
      return {duel,adjusted:row.gain + matchupBonus(duel)}
    }})
    expect(result[0]).toMatchObject({pokemon:{apiName:'b'},mult:0,duel:{survives:true,order:1}})
  })
})
