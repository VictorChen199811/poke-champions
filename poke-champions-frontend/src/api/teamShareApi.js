import axios from 'axios'
import { useAuth } from '../composables/useAuth'

function teamBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/teams` : '/api/teams'
}

const teamClient = axios.create({
  baseURL: teamBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

teamClient.interceptors.request.use(async (config) => {
  const { getIdToken } = useAuth()
  const token = await getIdToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export const teamShareApi = {
  create: (payload) => teamClient.post('', payload),

  list: (sort = 'latest', page = 0, size = 20, format = 'all', { q, pokemon, tactic } = {}) =>
    teamClient.get('', { params: { sort, page, size, format, q, pokemon, tactic } }),

  selection: (codes, params) => teamClient.post('/selection', codes, { params }),
  compare: codes => teamClient.post('/compare', codes),

  getMyTeams: () => teamClient.get('/my'),

  getByShareCode: (shareCode) => teamClient.get(`/${shareCode}`),

  update: (shareCode, payload) => teamClient.put(`/${shareCode}`, payload),

  delete: (shareCode) => teamClient.delete(`/${shareCode}`),

  report: (shareCode) => teamClient.post(`/${shareCode}/report`),
}
