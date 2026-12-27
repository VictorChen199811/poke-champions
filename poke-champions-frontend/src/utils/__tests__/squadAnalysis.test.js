import { describe, expect, it } from 'vitest'
import { battleProfile } from '../checkupBattle'
import { analyzeColumn, ratePair, squadPlans, topSix, withSuggestedMoves } from '../squadAnalysis'

const move = { name:'earthquake',power:100,type:'ground',category:'PHYSICAL' }
const profile = (i,extra = {},stats = {}) => battleProfile({
  pokemon:{ apiName:'mon-'+i, nationalDexNumber:i, types:['ground'], hp:80,
    attack:100,defense:80,specialAttack:80,specialDefense:80,speed:80+i,...stats },
  moves:[move],...extra,
})
const own = Array.from({length:6},(_,i) => profile(i+1))
const match = (out,inc,order) => ({
  order, survives:inc===0,
  attack:{chance:out,result:{min:100,max:110,hp:100}},
  incoming:{chance:inc,result:{min:100,max:110,hp:100}},
})
describe('squad grid', () => {
  it('only fills free move slots, marks inferred moves and leaves the shared set intact', () => {
    const original = {pokemon:own[0].box.pokemon, moves:[{name:'protect',category:'STATUS'},null,null,null]}
    const m = withSuggestedMoves(original,[move,move,{name:'protect'},{name:'tackle'},{name:'surf'},{name:'roar'}])
    expect(m.moves.map(x => x.name)).toEqual(['protect','earthquake','tackle','surf'])
    expect(m.moves[0].suggested).toBeUndefined()
    expect(original.moves[1]).toBeNull()
    expect(move.suggested).toBeUndefined()
    expect(battleProfile(m,new Map([['earthquake',move]])).fighter.moves[0].suggested).toBe(true)
    expect(withSuggestedMoves(m,[{name:'extra'}])).toBe(m)
  })
  it('uses distinct species for the starting six without changing the usage order', () => {
    const entries = [...own,profile(7)].map(p => ({ pokemon:p.member.pokemon }))
    const alt = {pokemon:{...entries[0].pokemon,apiName:'form'}}
    expect(topSix([entries[0],alt,...entries])).toEqual(entries.slice(0,6))
    expect(topSix([])).toEqual([])
  })
  it('applies speed to opposing OHKOs and gives no advantage to a speed tie', () => {
    expect(ratePair(match(1,1,1)).verdict).toBe('great')
    expect(ratePair(match(1,1,-1)).verdict).toBe('awful')
    expect(ratePair(match(1,1,0)).verdict).toBe('even')
  })
  it('distinguishes a guaranteed retaliation from a roll or Sash protection', () => {
    expect(ratePair(match(1,0,-1)).verdict).toBe('great')
    expect(ratePair(match(0,1,1)).verdict).toBe('awful')
    expect(ratePair(match(0.5,1,1)).verdict).not.toBe('great')
    expect(ratePair(match(0,0,1)).verdict).not.toBe('great')
  })
  it('calculates 36 independently selectable cells with the correct opponent', () => {
    const matrix = own.map(foe => analyzeColumn(own,foe,'single','normal'))
    expect(matrix.flatMap(x => x.cells)).toHaveLength(36)
    expect(matrix[4].cells[1].duel.own).toBe(own[1])
    expect(matrix[4].cells[1].duel.foe).toBe(own[4])
    expect(matrix[4].stats.faster).toEqual({count:1,total:6})
    expect(matrix[4].best.index).toBe(5)
  })
  it('re-evaluates answers for Trick Room, Tailwind and doubles spread moves', () => {
    const target = profile(4)
    const normal = analyzeColumn(own,target,'single','normal')
    const room = analyzeColumn(own,target,'single','room')
    const wind = analyzeColumn(own,target,'double','wind')
    expect(room.best.index).toBe(0)
    expect(room.stats.faster.count).toBe(3)
    expect(wind.stats.faster.count).toBe(6)
    expect(wind.cells[0].duel.attack.result.max).toBeLessThan(normal.cells[0].duel.attack.result.max)
  })
  it('keeps partial results without inventing attacks or counts', () => {
    const blank = profile(7,{moves:[]})
    const col = analyzeColumn([null,blank,own[0]],blank,'double')
    expect(col.best).toBeUndefined()
    expect(col.cells.every(c => c.score === null && c.verdict === 'unknown')).toBe(true)
    expect(col.stats.ko.total).toBe(1)
    expect(col.stats.tank.total).toBe(0)
    expect(col.stats.faster.total).toBe(2)
    expect(squadPlans(own,[col],'double')).toEqual([])
  })
})

describe('squad recommendations', () => {
  it.each([['single',3,1],['double',4,2]])('selects a valid %s lineup and toughest-first answers', (mode,n,leads) => {
    const cols = own.map(foe => analyzeColumn(own,foe,mode))
    const plans = squadPlans(own,cols,mode)
    expect(plans[0].key).toBe('balanced')
    for (const plan of plans) {
      expect(plan.leads.length).toBe(leads)
      expect(plan.back.length).toBe(n-leads)
      expect(new Set(plan.picks).size).toBe(n)
      expect(plan.answers.length).toBe(6)
      const scores = plan.answers.map(a => a.score)
      expect(scores).toEqual([...scores].sort((a,b) => a-b))
      for (const a of plan.answers) {
        expect(plan.picks).toContain(a.row)
        expect(a.duel).toBe(a.opponent.cells[a.row.index])
      }
    }
  })
  it('excludes unknown opponents and allies but keeps original slot indices', () => {
    const team = [null,profile(8,{moves:[]}),...own.slice(0,3)]
    const cols = [profile(9,{moves:[]}),profile(10)].map(foe => analyzeColumn(team,foe,'single'))
    const [plan] = squadPlans(team,cols,'single')
    expect(plan.answers.length).toBe(1)
    expect(plan.picks.map(r => r.index).sort()).toEqual([2,3,4])
    expect(squadPlans(team,cols,'double')).toEqual([])
  })
  it('does not return illegal picks when no valid combination exists', () => {
    for (const pair of [
      [profile(1),profile(1)],
      [profile(1,{heldItem:'life-orb'}),profile(2,{heldItem:{name:'life-orb'}})],
      [profile(1,{}, {mega:true}),profile(2,{}, {mega:true})],
    ]) {
      const team = [...pair,profile(3)]
      expect(squadPlans(team,[analyzeColumn(team,profile(4),'single')],'single')).toEqual([])
    }
  })
})
