// 自己的天梯進度。沒登入時存在這台裝置（localStorage）；登入後存在帳號（plakoro/users/<uid>/rank），
// 登入當下把這台裝置上的進度和帳號裡的比一比，留比較好的那份。
import { computed, reactive, watch } from 'vue'
import { account } from '../account/auth.js'
import { userData, setRank } from '../account/userData.js'
import { loadProgress, betterProgress, seasonOf } from './ladder.js'

const LOCAL_KEY = 'plakoro-rank'
function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    return raw ? loadProgress(raw) : null
  } catch {
    return null
  }
}
function writeLocal(p) {
  try {
    if (p) localStorage.setItem(LOCAL_KEY, JSON.stringify(p))
    else localStorage.removeItem(LOCAL_KEY)
  } catch {
    // 無痕模式等寫不進去時，就只留在這次的畫面上
  }
}

const local = reactive({ progress: readLocal() })
const signedIn = computed(() => !!account.user)

/** 目前的進度（還沒打過就是新賽季的起點）；換季在讀取時處理 */
export const rankProgress = computed(() => {
  const raw = signedIn.value ? userData.rank : local.progress
  return loadProgress(raw, seasonOf())
})
/** 帳號的資料讀到了沒（沒登入時一律算讀到） */
export const rankReady = computed(() => !signedIn.value || userData.loaded)

// 登入後把這台裝置上的進度併進帳號，成功才清掉本機的
watch(() => [userData.loaded, account.user?.uid], async ([loaded, uid]) => {
  if (!loaded || !uid || !local.progress) return
  const mine = local.progress
  const theirs = userData.rank ? loadProgress(userData.rank) : null
  const best = betterProgress(theirs, loadProgress(mine))
  try {
    if (best !== theirs) await setRank(best)
    if (account.user?.uid === uid) {
      local.progress = null
      writeLocal(null)
    }
  } catch {
    // 留在本機，下次登入再試
  }
}, { immediate: true })

/** 存進度。帳號寫不進去時先存在這台裝置 */
export async function saveProgress(p) {
  if (account.user && userData.loaded) {
    try {
      await setRank(p)
      return
    } catch {
      // 落到本機
    }
  }
  local.progress = p
  writeLocal(p)
}
