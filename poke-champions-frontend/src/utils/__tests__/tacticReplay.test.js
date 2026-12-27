import { describe, expect, it } from 'vitest'
import { battleProfile } from '../checkupBattle'
import { startSequence, forecast, prepareRound } from '../doublesBattle'
import { captureTurn, captureReplay, replaySummary, validReplay } from '../tacticReplay'

function example() {
  const mon = i => battleProfile({
    pokemon:{apiName:'mon-'+i,nationalDexNumber:i,types:['normal'],hp:85,attack:105,defense:85,
      speed:120-i*10,specialAttack:75,specialDefense:85},
    moves:[], note:'PRIVATE NOTE', title:'PRIVATE TITLE',
  })
  const start=startSequence([1,2,3,4].map(mon),[[mon(5)],[mon(6)]],'wind')
  const {state}=prepareRound(start,{}, {1:{status:'burn'}})
  const move={name:'tackle',category:'PHYSICAL',power:500,type:'normal',suggested:true,note:'PRIVATE MOVE'}
  const one=forecast(state,[{move,target:2},{},{},{}])
  const second=prepareRound(one.next)
  const two=forecast(second.state,[{swap:4},{},{},{}])
  return captureReplay(start,[captureTurn(start,one,7),captureTurn(one.next,two,7,second.state)])
}

describe('saved doubles replays',()=>{
  it('keeps the original action order, KO, settlement and both kinds of switch',()=>{
    const trace=JSON.parse(JSON.stringify(example()))
    expect(validReplay(trace)).toBe(true)
    const [one,two]=trace.turns
    expect(one.actions[0].hits[0]).toMatchObject({j:2,ko:true})
    expect(one.actions[0].suggested).toBe(true)
    expect(one.status[1]).toBe('burn')
    expect(one.effects).toContainEqual(expect.objectContaining({key:'burn',i:1,end:true}))
    expect(two.fields).toContainEqual({key:'wind',left:2,side:0})
    expect(two.start).toEqual(one.active)
    expect(two.ready).toEqual([0,1,5,3])
    expect(two.active).toEqual([4,1,5,3])
    expect(two.actions.map(a=>a.i)).not.toContain(0)
    expect(two.alive).toEqual([3,2])
  })

  it('isolates the public trace from private battle info and library metadata',()=>{
    const replay=example()
    const row=replaySummary({id:'id',title:'PRIVATE TITLE',battleId:'PRIVATE LINK',replay})
    expect(JSON.stringify(replay)).not.toContain('PRIVATE')
    expect(row).not.toHaveProperty('replay')
    expect(row.leads.map(p=>p.nationalDexNumber)).toEqual([1,2,3,4])
    expect(row.turns).toBe(2)
  })

  it('rejects incompatible, malformed and discontinuous frames',()=>{
    const trace=example()
    expect(validReplay({...trace,v:2})).toBe(false)
    expect(validReplay({...trace,turns:[]})).toBe(false)
    expect(validReplay({...trace,turns:Array(201).fill(trace.turns[0])})).toBe(false)
    for (const frame of [{active:[2,1,4,3]},{start:[1,0,2,3]},{hp:[99999,1,1,1]},{actions:[null]}]) {
      const changed=example()
      Object.assign(changed.turns[1],frame)
      expect(validReplay(changed)).toBe(false)
    }
  })
})
