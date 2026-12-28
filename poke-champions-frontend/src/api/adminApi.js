import axios from 'axios'
import { invalidateCacheOnWrite } from './cache'

function adminBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/admin` : '/api/admin'
}

const adminClient = axios.create({
  baseURL: adminBaseURL(),
  /** 0 = 不設全域逾時；長時間操作由各請求自訂（如 runSchedule） */
  timeout: 0,
  headers: import.meta.env.VITE_API_KEY
    ? { 'X-Api-Key': import.meta.env.VITE_API_KEY }
    : {},
})

adminClient.interceptors.response.use(invalidateCacheOnWrite)

adminClient.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('admin_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export const adminApi = {
  login: (username, password) => adminClient.post('/login', { username, password }),

  getStats: () => adminClient.get('/stats'),
  /** PLAKORO 子站：玩家、天梯、好友房間的加總數字 */
  getPlakoroStats: () => adminClient.get('/plakoro/stats', { timeout: 30_000 }),
  /** PLAKORO 晶片構成（資料庫）；還沒有資料時回 { empty: true } */
  getPlakoroChips: () => adminClient.get('/plakoro/chips', { timeout: 30_000 }),
  /** 存入整份晶片構成；expectedUpdatedAt 是讀取時的 updatedAt，資料庫比它新時回 409 */
  savePlakoroChips: (doc, expectedUpdatedAt) =>
    adminClient.put('/plakoro/chips', doc, { params: expectedUpdatedAt ? { expectedUpdatedAt } : {}, timeout: 30_000 }),

  getTeams: (params = {}) => adminClient.get('/teams', { params }),

  markExpired: (shareCode, expired = true) =>
    adminClient.put(`/teams/${shareCode}/mark-expired`, { expired }),

  forceDelete: (shareCode) =>
    adminClient.delete(`/teams/${shareCode}`),

  getSchedule: () => adminClient.get('/schedule'),
  getScheduleHistory: (limit = 20) => adminClient.get('/schedule/history', { params: { limit } }),

  /** Limitless 同步 + VGC 聚合可能耗時較長 */
  runSchedule: () =>
    adminClient.post('/schedule/run', null, { timeout: 600_000 }),

  /** OP.GG 排名同步；失敗時後端會保留舊快照 */
  runOpggSchedule: () =>
    adminClient.post('/schedule/opgg/run', null, { timeout: 600_000 }),
  runBattleDataSchedule: () =>
    adminClient.post('/schedule/battle-data/run', null, { timeout: 600_000 }),
  runMetaRollSchedule: () =>
    adminClient.post('/schedule/metaroll/run', null, { timeout: 120_000 }),

  /** 重新向 Limitless 抓一頁賽事並修正已匯入的隊伍；dryRun 只統計、不寫入 */
  refreshTournamentTeams: (page, dryRun) =>
    adminClient.post('/tournament-teams/refresh', null, {
      params: { page, dryRun, maxTournaments: 20 },
      timeout: 300_000,
    }),
}
