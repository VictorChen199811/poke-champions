// Freeze outcomes, not the calculator, team store or a user's battle record.
// Numeric IDs refer to the original four seats followed by both benches.
const text = value => typeof value==='string' ? value.slice(0,120) : ''
const label = value => ({
  displayName:text(value?.displayName || value?.name || value?.apiName),
  chineseName:text(value?.chineseName), japaneseName:text(value?.japaneseName),
})
export function captureTurn(prior,result,roll,prepared=prior) {
  const { next,log,actions,end,expired } = result
  const seats = next.units.slice(0,4)
  const fields = expired.map(e=>({key:e.name,side:e.k ?? -1,left:0}))
  for (const [k,left] of Object.entries(next.clock)) {
    if (left) fields.push({key:next.field[k] || k,side:-1,left})
  }
  next.sides.forEach((s,side)=>{
    for (const [key,left] of Object.entries(s)) if (left) fields.push({key,side,left})
  })
  return {
    roll,start:prior.units.slice(0,4).map(u=>u.id),
    ready:prepared.units.slice(0,4).map(u=>u.id),active:seats.map(u=>u.id),
    before:[...result.before],hp:seats.map(u=>u.hp),status:seats.map(u=>u.status || ''),alive:[...result.alive],
    actions:log.map(a=>({
      i:a.i,move:label(a.move),suggested:!!a.move?.suggested,speed:a.speed,reason:a.reason || '',
      hits:a.hits.map(h=>({j:h.j,damage:h.damage,reason:h.reason || '',ko:!!h.ko})),
    })),
    effects:[actions,end].flatMap((list,k)=>list.map(e=>({i:e.i,key:e.key,amount:e.amount || 0,end:!!k}))),
    fields,
  }
}
export function captureReplay(fresh,turns) {
  const roster = fresh.units.map(u=>{
    const p = u.profile.box.pokemon
    return { ...label(p),apiName:p.apiName,nationalDexNumber:Number(p.nationalDexNumber),
      mega:!!p.mega,formId:text(p.formId),side:u.side,hp:u.profile.fighter.stats.hp }
  })
  return {v:1,roster,turns}
}

const integer = (v,max=9999) => Number.isInteger(v) && v>=0 && v<=max
const vector = (a,n,fn) => Array.isArray(a) && a.length===n && a.every(fn)
const named = p => p && ['displayName','chineseName','japaneseName'].every(k=>typeof p[k]==='string' && p[k].length<=120)
export function validReplay(data) {
  const {roster,turns} = data || {}
  if (data?.v!==1 || !Array.isArray(roster) || roster.length<4 || roster.length>8 ||
    !roster.every(p=>named(p) && integer(p.side,1) && integer(p.nationalDexNumber,99999) && p.nationalDexNumber>0 &&
      typeof p.apiName==='string' && /^[a-z0-9_-]{1,100}$/i.test(p.apiName) && typeof p.formId==='string' && p.formId.length<=64 && typeof p.mega==='boolean' &&
      integer(p.hp) && p.hp>0) || !Array.isArray(turns) || !turns.length || turns.length>200) return false
  const lineup = a => vector(a,4,(n,i)=>integer(n,roster.length-1) && roster[n].side===Math.floor(i/2)) && new Set(a).size===4
  const key = s => typeof s==='string' && /^[A-Za-z]{0,32}$/.test(s)
  return turns.every((r,n)=>r && lineup(r.start) && lineup(r.ready) && lineup(r.active) && integer(r.roll,15) &&
    (!n || r.start.every((id,i)=>id===turns[n-1].active[i])) &&
    vector(r.hp,4,(hp,i)=>integer(hp,roster[r.active[i]].hp)) && vector(r.before,4,(hp,i)=>integer(hp,roster[r.active[i]].hp)) &&
    vector(r.status,4,key) && vector(r.alive,2,v=>integer(v,4)) &&
    Array.isArray(r.actions) && r.actions.length<=4 && r.actions.every(a=>a && integer(a.i,3) && named(a.move) &&
      typeof a.suggested==='boolean' && integer(a.speed) && key(a.reason) && Array.isArray(a.hits) && a.hits.length<=3 &&
      a.hits.every(h=>h && integer(h.j,3) && integer(h.damage) && key(h.reason) && typeof h.ko==='boolean')) &&
    Array.isArray(r.effects) && r.effects.length<=80 && r.effects.every(e=>e && integer(e.i,3) && key(e.key) && Number.isInteger(e.amount) && Math.abs(e.amount)<=9999 && typeof e.end==='boolean') &&
    Array.isArray(r.fields) && r.fields.length<=16 && r.fields.every(f=>f && key(f.key) && integer(f.left,10) && [-1,0,1].includes(f.side)))
}

export function replaySummary({id,revision,title,createdAt,battleId,replay}) {
  return {id,revision,title,createdAt,battleId,turns:replay.turns.length,
    leads:replay.turns[0].start.map(i=>replay.roster[i]),alive:replay.turns.at(-1).alive}
}
