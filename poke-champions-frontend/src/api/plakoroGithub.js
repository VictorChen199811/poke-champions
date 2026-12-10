// 後台用：PLAKORO 官方資料同步的狀態。專案是公開的，直接讀 GitHub 公開 API，不需要金鑰（每個 IP 每小時 60 次）。
const REPO = 'VictorChen199811/poke-champions'
const API = `https://api.github.com/repos/${REPO}`
const WORKFLOW = 'plakoro-data-sync.yml'
/** 和 .github/workflows/plakoro-data-sync.yml 的 SYNC_BRANCH 一致 */
const SYNC_BRANCH = 'chore/plakoro-data-sync'

export const SYNC_WORKFLOW_URL = `https://github.com/${REPO}/actions/workflows/${WORKFLOW}`

async function get(path, { optional = false } = {}) {
  const res = await fetch(API + path, { headers: { Accept: 'application/vnd.github+json' } })
  if (optional && res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`)
  return res.json()
}

export async function fetchSyncStatus() {
  const [runs, pulls, compare] = await Promise.all([
    get(`/actions/workflows/${WORKFLOW}/runs?per_page=5`),
    get('/pulls?state=open&per_page=100'),
    // 沒有同步分支時是 404，代表沒有等待處理的更新
    get(`/compare/main...${SYNC_BRANCH}`, { optional: true }),
  ])
  const plakoroPulls = pulls.filter((p) => /plakoro/i.test(`${p.title} ${p.head.ref}`))
  const hasSyncPull = pulls.some((p) => p.head.ref === SYNC_BRANCH)
  return {
    runs: runs.workflow_runs.map((r) => ({ id: r.id, url: r.html_url, at: r.created_at, status: r.status, conclusion: r.conclusion })),
    pulls: plakoroPulls.map((p) => ({ number: p.number, title: p.title, url: p.html_url, at: p.updated_at })),
    /** 同步推了更新，卻沒有對應的 PR（例如 Actions 沒有開 PR 的權限） */
    orphanBranchUrl: compare?.ahead_by > 0 && !hasSyncPull
      ? `https://github.com/${REPO}/compare/main...${SYNC_BRANCH}?expand=1`
      : null,
  }
}
