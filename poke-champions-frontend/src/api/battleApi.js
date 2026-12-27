import axios from 'axios'
import { useAuth } from '../composables/useAuth'
import { validBattle } from '../utils/battleLog'

const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const client = axios.create({
  baseURL: root + '/api/battles',
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY ? { 'X-Api-Key': import.meta.env.VITE_API_KEY } : {},
})

// Bind every request (including each import batch) to the account that opened
// the page. Never let a delayed token lookup redirect a write to a new account.
export function verifiedRequest(uid, client) {
  const { user } = useAuth()
  return async function request(options) {
    const account = user.value
    if (!uid || account?.uid !== uid) throw new Error('account')
    const token = await account.getIdToken()
    if (!token || account !== user.value) throw new Error('account')
    const { data } = await client.request({ ...options, headers: { Authorization: 'Bearer ' + token } })
    if (account !== user.value) throw new Error('account')
    return data
  }
}

export function battleApi(uid) {
  const request = verifiedRequest(uid, client)
  return {
    changes: after => request({ method: 'get', params: { after } }),
    save: async battle => {
      const saved = await request({ method: 'put', data: battle })
      if (!validBattle(saved) || saved.id !== battle.id || saved.revision <= battle.revision) throw new Error('response')
      return saved
    },
    remove: ({ id, revision }) => request({ method: 'delete', params: { id, revision } }),
    merge: (records, restoreDeleted) => request({ method: 'post', url: '/import', data: { records, restoreDeleted } }),
  }
}

export function battleError(e, uid) {
  const status = e.response?.status
  if (e.message === 'conflict' || status === 409) return 'log.conflict'
  if (e.message === 'account' || status === 401) return 'log.sessionError'
  if (status === 400 || status === 413 || e.message === 'invalid') return 'log.invalidBattle'
  return uid ? 'log.cloudError' : 'log.storageError'
}
