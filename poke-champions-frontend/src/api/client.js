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

/**
 * 後台用的名冊寫入 client：除了 X-Api-Key，另外帶管理員 Bearer token。
 * 後端 AdminWriteGuardFilter 會拒絕沒有管理員 token 的同步與寫入請求。
 */
export const rosterAdminClient = axios.create({
  baseURL: rosterBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

rosterAdminClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('admin_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})
rosterAdminClient.interceptors.response.use(invalidateCacheOnWrite)
