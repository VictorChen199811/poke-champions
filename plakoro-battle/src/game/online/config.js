// 好友對戰連到哪裡。
// Firebase 專案和主站是同一個；這些是網頁用的公開設定，不是密鑰。
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBT-59LIpt7fLUpORYjlNR5khEhhKL3Lus',
  authDomain: 'poke-champions.firebaseapp.com',
  projectId: 'poke-champions',
  appId: '1:878796745474:web:98088d083ef5dd4658301b',
  // Realtime Database 建在新加坡（asia-southeast1）時的網址；建在別的地區要跟著改
  databaseURL: import.meta.env.VITE_PLAKORO_DATABASE_URL || 'https://poke-champions-default-rtdb.asia-southeast1.firebasedatabase.app',
}
/** Cloud Functions 的地區，要和 functions/src/index.js 的 REGION 一致 */
export const FUNCTIONS_REGION = 'asia-southeast1'

// 本機開發一律連模擬器（npm run emulators），不會碰到正式的資料庫
export const USE_EMULATOR = import.meta.env.DEV
export const EMULATOR = { project: 'demo-plakoro', host: '127.0.0.1', functionsPort: 5001, databasePort: 9000, authPort: 9099 }
