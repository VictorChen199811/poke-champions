import axios from 'axios'
import { verifiedRequest } from './battleApi'
import { recordTransaction } from '../utils/battleDatabase'
import { validReplay, replaySummary } from '../utils/tacticReplay'

const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const client = axios.create({
  baseURL:root+'/api/replays',timeout:30000,
  headers:import.meta.env.VITE_API_KEY ? {'X-Api-Key':import.meta.env.VITE_API_KEY} : {},
})
function checked(trace) {
  if (!validReplay(trace)) throw new Error('invalid')
  return trace
}
export async function sharedReplay(code) {
  if (!/^[0-9a-f-]{36}$/.test(code)) throw new Error('invalid')
  return checked((await client.post('/view',{code})).data)
}
const local = (mode,fn) => recordTransaction('replays',mode,fn)
function localChange(row,transform) {
  return local('readwrite',(store,done,fail)=>{
    const req = store.get(row.id)
    req.onsuccess = () => {
      const found = req.result
      if (!found || found.revision!==row.revision) return fail(new Error('conflict'))
      if (transform) store.put({...transform(found),revision:found.revision+1})
      else store.delete(row.id)
      done()
    }
  })
}

export function replayApi(uid) {
  const request = uid && verifiedRequest(uid,client)
  return {
    list:async () => {
      if (uid) return request({method:'get'})
      return local('readonly',(store,done)=>{
        const req = store.getAll()
        req.onsuccess = () => done(req.result.filter(row=>validReplay(row.replay)).map(replaySummary)
          .sort((a,b)=>b.createdAt-a.createdAt))
      })
    },
    load:async id => {
      if (uid) return checked(await request({method:'get',url:'/'+id}))
      const trace = await local('readonly',(store,done)=>{
        const req = store.get(id)
        req.onsuccess = () => done(req.result?.replay)
      })
      return checked(trace)
    },
    create:async ({id,title,createdAt,replay}) => {
      if (replay.turns.length>200 || new Blob([JSON.stringify(replay)]).size>524288) throw new Error('size')
      const data = {id,title,createdAt,replay:checked(replay)}
      if (uid) return request({method:'post',data})
      return local('readwrite',store=>store.add({...data,revision:1,battleId:null}))
    },
    remove:row => uid ? request({method:'delete',url:'/'+row.id,params:{revision:row.revision}}) : localChange(row),
    link:(row,battleId) => uid
      ? request({method:'put',url:'/'+row.id+'/battle',data:{revision:row.revision,battleId}})
      : localChange(row,found=>({...found,battleId})),
    share:(row,enable) => request({method:'put',url:'/'+row.id+'/share',data:{revision:row.revision,enable}}),
  }
}
export function replayError(e,uid) {
  if (e.message==='size' || e.response?.status===413) return 'replay.size'
  if (e.message==='conflict' || e.response?.status===409) return 'log.conflict'
  if (e.message==='account' || e.response?.status===401) return 'log.sessionError'
  if (e.message==='invalid' || [400,404].includes(e.response?.status)) return 'replay.invalid'
  return uid ? 'log.cloudError' : 'log.storageError'
}
