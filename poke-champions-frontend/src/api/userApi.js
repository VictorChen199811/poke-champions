import axios from 'axios'
import { useAuth } from '../composables/useAuth'

function userBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/user` : '/api/user'
}

const userClient = axios.create({
  baseURL: userBaseURL(),
  timeout: 15000,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

userClient.interceptors.request.use(async (config) => {
  const { getIdToken } = useAuth()
  const token = await getIdToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export const userApi = {
  syncUser: () => userClient.post('/sync'),
  getMe: () => userClient.get('/me'),
}
