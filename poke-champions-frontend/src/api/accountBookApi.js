import axios from 'axios'
import { useAuth } from '../composables/useAuth'

const client = axios.create({
  baseURL: (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '') + '/api/',
  timeout: 20000,
  headers: import.meta.env.VITE_API_KEY ? { 'X-Api-Key': import.meta.env.VITE_API_KEY } : {},
})

export function accountBookApi(uid, url) {
  const { user } = useAuth()
  async function request(options) {
    const account = user.value
    if (!uid || account?.uid !== uid) throw new Error('account')
    const token = await account.getIdToken()
    if (!token || account !== user.value) throw new Error('account')
    const response = await client.request({ url, ...options, headers: { Authorization: 'Bearer ' + token } })
    if (account !== user.value) throw new Error('account')
    return response.status === 204 ? null : response.data
  }
  return {
    read: known => request({ method: 'get', params: { known } }),
    save: (revision, book) => request({ method: 'put', data: { revision, book } }),
  }
}
