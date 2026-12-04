import axios from 'axios'
import { invalidateCacheOnWrite } from './cache'

function rosterBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/roster` : '/api/roster'
}

export const rosterClient = axios.create({
  baseURL: rosterBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

// 後台同步名冊等寫入成功後，清掉名冊快取，避免看到舊資料
rosterClient.interceptors.response.use(invalidateCacheOnWrite)
