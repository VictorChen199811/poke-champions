// 整個站共用的 Firebase 連線：登入狀態、好友對戰的房間、帳號資料都走同一個 app。
// 用預設名稱建立，和主站（同一個網域、同一個專案）共用登入狀態：在主站登入過，這裡也是登入的。
// Firebase 的程式都是用到時才載入。
import { FIREBASE_CONFIG, USE_EMULATOR, EMULATOR } from './config.js'

const lazy = (load) => {
  let loading = null
  return () => {
    if (!loading) {
      loading = load()
      // 載入失敗（斷網）時下次重試
      loading.catch(() => { loading = null })
    }
    return loading
  }
}

export const firebaseApp = lazy(async () => {
  const { initializeApp } = await import('firebase/app')
  return initializeApp(USE_EMULATOR
    ? { ...FIREBASE_CONFIG, projectId: EMULATOR.project, databaseURL: `http://${EMULATOR.host}:${EMULATOR.databasePort}/?ns=${EMULATOR.project}-default-rtdb` }
    : FIREBASE_CONFIG)
})

/** @returns {Promise<{ db: typeof import('firebase/database'), database: import('firebase/database').Database }>} */
export const firebaseDatabase = lazy(async () => {
  const [app, db] = await Promise.all([firebaseApp(), import('firebase/database')])
  const database = db.getDatabase(app)
  if (USE_EMULATOR) db.connectDatabaseEmulator(database, EMULATOR.host, EMULATOR.databasePort)
  return { db, database }
})
