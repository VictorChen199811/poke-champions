/** 後端報告中要跨頁加總的欄位 */
const COUNT_KEYS = [
  'tournamentsScanned',
  'teamsChecked',
  'teamsUpdated',
  'teamsWithItemsAdded',
  'teamsWithMembersAdded',
  'teamsKept',
  'errors',
]

/**
 * 逐頁呼叫「修正已匯入的賽事隊伍」並加總結果。分頁是為了避免單次請求逾時。
 *
 * @param {(page: number, dryRun: boolean) => Promise<{ data: object }>} requestPage
 * @param {{ dryRun: boolean, onProgress?: (done: number, total: number) => void }} options
 * @returns {Promise<object>} 加總後的報告。中途失敗時丟出原本的錯誤，已完成的加總放在 error.partial
 */
export async function runTournamentTeamRefresh(requestPage, { dryRun, onProgress }) {
  const total = Object.fromEntries(COUNT_KEYS.map(key => [key, 0]))
  let page = 0
  let totalPages = 1
  try {
    while (page < totalPages) {
      const { data } = await requestPage(page, dryRun)
      for (const key of COUNT_KEYS) total[key] += Number(data?.[key]) || 0
      totalPages = Number(data?.totalPages) || 0
      page += 1
      onProgress?.(page, totalPages)
    }
  } catch (e) {
    e.partial = total
    throw e
  }
  return total
}
