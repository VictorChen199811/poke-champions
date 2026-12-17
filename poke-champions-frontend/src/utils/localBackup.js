/**
 * 本機資料備份檔：把存在這台裝置的隊伍與育成論打包成一個 JSON 檔，
 * 換手機或清除瀏覽器資料前可以先存起來，之後再還原（合併，不會刪掉現有的）。
 */
import { isValidLocalTeam } from '../composables/useLocalTeams'
import { isValidSet } from '../composables/useSavedSets'

export const BACKUP_APP = 'poke-champions'
export const BACKUP_VERSION = 1

export function buildBackup(teams, sets, now = new Date()) {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    teams: JSON.parse(JSON.stringify(teams || [])),
    sets: JSON.parse(JSON.stringify(sets || [])),
  }
}

export function backupFileName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `poke-champions-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.json`
}

/**
 * 解析備份檔文字。格式不對時丟出 Error（message 為 'invalid'），讓畫面顯示統一的錯誤訊息。
 * @returns {{ teams: object[], sets: object[] }}
 */
export function parseBackup(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('invalid')
  }
  if (!data || data.app !== BACKUP_APP || typeof data.version !== 'number' || data.version > BACKUP_VERSION) {
    throw new Error('invalid')
  }
  const teams = Array.isArray(data.teams) ? data.teams.filter(isValidLocalTeam) : []
  const sets = Array.isArray(data.sets) ? data.sets.filter(isValidSet) : []
  return { teams, sets }
}

export function downloadJson(data, fileName) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
