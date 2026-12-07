// 登入狀態。用 Google 帳號登入（Firebase Authentication），和主站是同一個帳號。
// 不登入也能用全站的功能；登入後多了收藏進度和自己的構築。
import { reactive } from 'vue'
import { firebaseApp } from '../online/firebase.js'
import { USE_EMULATOR, EMULATOR } from '../online/config.js'

/** ready：已經知道有沒有登入；user：{ uid, name, email, photo } 或 null */
export const account = reactive({ ready: false, user: null })

let loading = null
function connect() {
  if (!loading) {
    loading = (async () => {
      const [app, mod] = await Promise.all([firebaseApp(), import('firebase/auth')])
      const auth = mod.getAuth(app)
      if (USE_EMULATOR) mod.connectAuthEmulator(auth, `http://${EMULATOR.host}:${EMULATOR.authPort}`, { disableWarnings: true })
      mod.onAuthStateChanged(auth, (u) => {
        account.user = u ? { uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' } : null
        account.ready = true
      })
      return { auth, mod }
    })()
    loading.catch(() => { loading = null })
  }
  return loading
}

/** 頁面載入後在背景確認登入狀態；連不上就當作沒登入 */
export function initAuth() {
  connect().catch(() => { account.ready = true })
}

/** 使用者自己關掉登入視窗不算錯誤 */
const CANCELLED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']

/** @returns {Promise<boolean>} 是否登入成功；使用者取消回傳 false，其他失敗丟出錯誤 */
export async function signIn() {
  const { auth, mod } = await connect()
  try {
    await mod.signInWithPopup(auth, new mod.GoogleAuthProvider())
    return true
  } catch (e) {
    if (CANCELLED.includes(e?.code)) return false
    throw e
  }
}

const beforeSignOut = []
/** 登出前要先做的事（還有權限時把自己的在線狀態清掉） */
export function onBeforeSignOut(fn) {
  beforeSignOut.push(fn)
}

export async function signOut() {
  const { auth, mod } = await connect()
  await Promise.all(beforeSignOut.map((fn) => Promise.resolve().then(fn).catch(() => {})))
  await mod.signOut(auth)
}
