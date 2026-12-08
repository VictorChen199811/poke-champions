// 個人戰績：和電腦、和朋友的每一場對戰結果。
// 沒登入時存在這台裝置（localStorage）；登入後存在帳號（plakoro/users/<uid>/record），
// 登入當下會把這台裝置上的紀錄併進帳號，之後換裝置也看得到。
import { computed, reactive, watch } from 'vue'
import { account } from './auth.js'
import { userData, setRecords } from './userData.js'
import { cleanRecord, mergeRecords, newRecordId, parseRecords } from './recordData.js'

// ── 存取 ──
const LOCAL_KEY = 'plakoro-record'
function readLocal() {
  try {
    return parseRecords(localStorage.getItem(LOCAL_KEY))
  } catch {
    return []
  }
}
function writeLocal(list) {
  try {
    if (list.length) localStorage.setItem(LOCAL_KEY, JSON.stringify(list))
    else localStorage.removeItem(LOCAL_KEY)
  } catch {
    // 無痕模式等寫不進去時，就只留在這次的畫面上
  }
}

const local = reactive({ list: readLocal() })
const signedIn = computed(() => !!account.user)

/** 目前要顯示的紀錄：登入看帳號裡的，沒登入看這台裝置的 */
export const records = computed(() => (signedIn.value ? userData.record : local.list))
/** 帳號的紀錄讀到了沒（沒登入時一律算讀到） */
export const recordsReady = computed(() => !signedIn.value || userData.loaded)

// 登入後把這台裝置上的紀錄併進帳號，成功才清掉本機的
watch(() => [userData.loaded, account.user?.uid], async ([loaded, uid]) => {
  if (!loaded || !uid || !local.list.length) return
  const pending = local.list
  try {
    await setRecords(mergeRecords(userData.record, pending))
    if (account.user?.uid === uid) {
      local.list = local.list.filter((r) => !pending.includes(r))
      writeLocal(local.list)
    }
  } catch {
    // 留在本機，下次登入再試
  }
}, { immediate: true })

/** 記下一場對戰的結果。失敗不影響對戰畫面，只是這場沒記到 */
export async function addRecord(entry) {
  const r = cleanRecord({ id: newRecordId(), at: Date.now(), ...entry })
  if (!r) return
  if (account.user && userData.loaded) {
    try {
      await setRecords(mergeRecords([r], userData.record))
      return
    } catch {
      // 帳號寫不進去就先存在這台裝置，下次登入時再併進去
    }
  }
  local.list = mergeRecords([r], local.list)
  writeLocal(local.list)
}

/** 清除目前顯示的全部紀錄（登入時清帳號裡的） */
export async function clearRecords() {
  if (account.user) {
    await setRecords([])
    return
  }
  local.list = []
  writeLocal([])
}
