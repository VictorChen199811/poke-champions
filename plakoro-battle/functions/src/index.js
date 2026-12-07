// PLAKORO 好友對戰：把房間邏輯（server/room.js）接到 Realtime Database。
//
// 只有一支可呼叫的函式 plakoroRoom，用 op 區分操作，這樣只需要維持一個執行個體。
// 資料庫裡每個房間長這樣（路徑 plakoro/rooms/<房間代碼>）：
//   createdAt  建立時間
//   updatedAt  最後活動時間（和 pub 裡的 updatedAt 同步），清理舊房間用
//   pub        公開部分的 JSON 字串：拿到房間代碼的人可以讀
//   priv       伺服器專用部分的 JSON 字串：誰都讀不到
// 存成 JSON 字串是因為 Realtime Database 會丟掉空陣列與 null，對戰狀態直接存進去再讀出來會變形。
// 所有寫入都經過這支函式；資料庫規則不允許玩家端寫入任何東西。
//
// 好友與對戰邀請（op 是 friends.*，邏輯在 server/friends.js）也走這支函式，資料放在 plakoro/social 與 plakoro/friendCodes。
// 這些操作要登入：是誰送的看登入憑證，不看請求內容。
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { initializeApp } from 'firebase-admin/app'
import { getDatabase } from 'firebase-admin/database'
import { randomInt } from 'node:crypto'
import cards from '../../src/data/cards.json'
import { buildDb, createRoller } from '../../src/engine/engine.js'
import { CODE_RE, DEFAULT_FORMAT, OPS, ROOM_TTL_MS, RoomError, createRoom, isExpired, joinRoom, randomCode, seatOf } from '../../server/room.js'
import { FRIEND_OPS } from '../../server/friends.js'

// 本機模擬器裡要指到和網頁同一個資料庫名稱，資料庫規則才會套用；正式環境用專案預設的資料庫
initializeApp(
  process.env.FUNCTIONS_EMULATOR === 'true'
    ? { databaseURL: `http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}/?ns=${process.env.GCLOUD_PROJECT}-default-rtdb` }
    : undefined,
)

// 和資料庫放在同一個地區，來回最快
const REGION = 'asia-southeast1'
const ALLOWED_ORIGINS = [
  'https://victorpoke-champions.com',
  'https://www.victorpoke-champions.com',
  'https://poke-champions.web.app',
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/,
]

// 擲骰用作業系統的亂數來源
const rng = () => randomInt(0, 2 ** 32) / 2 ** 32
const ctx = { db: buildDb(cards), rng, roller: createRoller(rng) }

const roomRef = (code) => getDatabase().ref(`plakoro/rooms/${code}`)
const encode = (room) => ({ createdAt: room.createdAt, updatedAt: room.pub.updatedAt, pub: JSON.stringify(room.pub), priv: JSON.stringify(room.priv) })
const decode = (raw) => ({ createdAt: raw.createdAt, pub: JSON.parse(raw.pub), priv: JSON.parse(raw.priv) })

const reject = (e) => new HttpsError('failed-precondition', e.message, { code: e.code })

/**
 * 讀出房間、套用 change、寫回去，整個過程不會被另一個同時進來的請求插隊。
 * change 收到房間資料，回傳 { room, result }；丟出 RoomError 表示拒絕這次操作。
 */
async function mutate(code, change) {
  let error = null
  let result
  let found = false
  const { snapshot } = await roomRef(code).transaction((raw) => {
    error = null
    // 第一次執行時本機可能還沒有資料，會拿到 null；原樣交回去，伺服器發現不一致會帶著真正的資料再跑一次
    if (raw === null) return null
    found = true
    try {
      const out = change(decode(raw))
      result = out.result
      return encode(out.room)
    } catch (e) {
      if (!(e instanceof RoomError)) throw e
      error = e
      return undefined // 放棄這次寫入
    }
  })
  if (error) throw reject(error)
  if (!found || !snapshot.exists()) throw reject(new RoomError('room-not-found'))
  return result
}

/**
 * 順手清掉太久沒有動靜的房間，不另外開排程。
 * 改版前建立的房間沒有 updatedAt，排序時會排在最前面；這種房間改看建立時間，等它下次有動作就會補上 updatedAt。
 */
async function sweep(now) {
  const cutoff = now - ROOM_TTL_MS
  const old = await getDatabase().ref('plakoro/rooms').orderByChild('updatedAt').endAt(cutoff).limitToFirst(20).get()
  const removals = []
  old.forEach((child) => {
    const { updatedAt, createdAt } = child.val()
    if ((updatedAt ?? createdAt ?? 0) <= cutoff) removals.push(child.ref.remove())
  })
  await Promise.all(removals)
}

async function create(input, now) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = randomCode(rng)
    const room = createRoom({ ...input, now })
    // 代碼剛好被用掉就換一個
    const { committed } = await roomRef(code).transaction((raw) => (raw === null ? encode(room) : undefined))
    if (committed) {
      sweep(now).catch((e) => console.warn('清理舊房間失敗', e))
      return { code, seat: 0, format: room.pub.format }
    }
  }
  throw new HttpsError('unavailable', '暫時無法建立房間')
}

// 好友邏輯讀寫資料庫的方式（server/friends.js 開頭有說明）
const store = {
  get: async (path) => (await getDatabase().ref(`plakoro/${path}`).get()).val(),
  update: (changes) => getDatabase().ref('plakoro').update(changes),
  claim: async (path, value) => (await getDatabase().ref(`plakoro/${path}`).transaction((raw) => (raw === null ? value : undefined))).committed,
}
/** 邀請裡只標出一局決勝以外的賽制 */
const seriesFormat = (format) => (format && format !== DEFAULT_FORMAT ? format : undefined)
const rooms = (now) => ({
  create: async (input) => {
    const made = await create(input, now)
    return { code: made.code, expiresAt: now + ROOM_TTL_MS, format: seriesFormat(made.format) }
  },
  /** 邀請好友進現有的房間：自己要在裡面，而且還在等人 */
  check: async (code, token) => {
    const snap = await roomRef(code).get()
    if (!snap.exists()) throw new RoomError('room-not-found')
    const room = decode(snap.val())
    if (isExpired(room, now)) throw new RoomError('room-not-found')
    if (seatOf(room, token) < 0) throw new RoomError('not-in-room')
    if (room.pub.status !== 'waiting') throw new RoomError('wrong-phase')
    return { expiresAt: room.pub.expiresAt ?? now + ROOM_TTL_MS, format: seriesFormat(room.pub.format) }
  },
})

export const plakoroRoom = onCall(
  { region: REGION, cors: ALLOWED_ORIGINS, maxInstances: 5, memory: '256MiB', timeoutSeconds: 20 },
  async (request) => {
    const { op, code, ...input } = request.data ?? {}
    const now = Date.now()
    try {
      if (Object.hasOwn(FRIEND_OPS, op)) {
        const uid = request.auth?.uid
        if (!uid) throw new RoomError('sign-in-required')
        // uid 與登入名稱一律用憑證裡的，蓋掉請求內容裡同名的欄位
        return await FRIEND_OPS[op](store, { ...input, code, uid, authName: request.auth.token.name, now }, { rng, rooms: rooms(now) })
      }
      if (op === 'create') return await create(input, now)
      if (typeof code !== 'string' || !CODE_RE.test(code)) throw new RoomError('room-not-found')
      if (op === 'join') {
        const seat = await mutate(code, (room) => {
          const out = joinRoom(room, { ...input, now })
          return { room: out.room, result: out.seat }
        })
        return { code, seat }
      }
      if (!Object.hasOwn(OPS, op)) throw new RoomError('bad-request')
      await mutate(code, (room) => ({ room: OPS[op](room, { ...input, now }, ctx) }))
      return { ok: true }
    } catch (e) {
      if (e instanceof RoomError) throw reject(e)
      throw e
    }
  },
)
