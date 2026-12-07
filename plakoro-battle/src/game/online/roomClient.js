// 好友對戰和伺服器之間的連線：呼叫房間操作、監看房間資料。
// Firebase 的程式只在進到好友對戰頁時才載入，其他頁面不會多下載。
import { FIREBASE_CONFIG, FUNCTIONS_REGION, USE_EMULATOR, EMULATOR } from './config.js'

const TOKEN_KEY = 'plakoro-pvp-id'
const NAME_KEY = 'plakoro-pvp-name'

/** 伺服器拒絕了操作。code 對應 pvp.errors 裡的說明；'rule' 時 message 是規則引擎的原文 */
export class RoomClientError extends Error {
  constructor(code, message) {
    super(message || code)
    this.code = code
  }
}

/** 這個瀏覽器的身分碼：不用登入，靠它讓伺服器認得「同一個人」，重新整理後還能回到座位 */
export function guestToken() {
  try {
    const saved = localStorage.getItem(TOKEN_KEY)
    if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved
  } catch {
    // 讀不到就每次重新產生
  }
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // 無痕模式等寫不進去時，重新整理後會回不到原本的座位
  }
  return token
}

export function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) || ''
  } catch {
    return ''
  }
}
export function saveName(name) {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // 不記住也沒關係
  }
}

let loading = null
function connect() {
  loading ??= (async () => {
    const [{ initializeApp }, db, fn] = await Promise.all([
      import('firebase/app'),
      import('firebase/database'),
      import('firebase/functions'),
    ])
    const config = USE_EMULATOR
      ? { ...FIREBASE_CONFIG, projectId: EMULATOR.project, databaseURL: `http://${EMULATOR.host}:${EMULATOR.databasePort}/?ns=${EMULATOR.project}-default-rtdb` }
      : FIREBASE_CONFIG
    const app = initializeApp(config, 'plakoro-pvp')
    const database = db.getDatabase(app)
    const functions = fn.getFunctions(app, FUNCTIONS_REGION)
    if (USE_EMULATOR) {
      db.connectDatabaseEmulator(database, EMULATOR.host, EMULATOR.databasePort)
      fn.connectFunctionsEmulator(functions, EMULATOR.host, EMULATOR.functionsPort)
    }
    return { db, database, call: fn.httpsCallable(functions, 'plakoroRoom') }
  })()
  // 載入失敗（斷網）時下次重試
  loading.catch(() => { loading = null })
  return loading
}

/** 呼叫房間操作。身分碼自動帶上。 */
export async function callRoom(op, payload = {}) {
  let call
  try {
    ({ call } = await connect())
  } catch {
    throw new RoomClientError('offline')
  }
  try {
    const { data } = await call({ op, token: guestToken(), ...payload })
    return data
  } catch (e) {
    const code = e?.details?.code
    if (code) throw new RoomClientError(code, e.message)
    throw new RoomClientError('offline', e?.message)
  }
}

/**
 * 監看房間的公開資料。fn 收到解析好的資料；房間不存在時收到 null。
 * @returns {Promise<() => void>} 停止監看
 */
export async function watchRoom(code, fn, onError) {
  const { db, database } = await connect()
  return db.onValue(
    db.ref(database, `plakoro/rooms/${code}/pub`),
    (snap) => fn(snap.exists() ? JSON.parse(snap.val()) : null),
    (err) => onError?.(err),
  )
}

/**
 * 伺服器時間和本機時間差多少毫秒（用來算倒數，避免兩邊時鐘不一樣）。
 * @returns {Promise<() => number>} 呼叫它取得目前的伺服器時間
 */
export async function serverClock() {
  const { db, database } = await connect()
  let offset = 0
  db.onValue(db.ref(database, '.info/serverTimeOffset'), (snap) => { offset = snap.val() || 0 })
  return () => Date.now() + offset
}
