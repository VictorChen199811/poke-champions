// 好友名單、好友邀請、對戰邀請（登入後才有）。
// 資料在 Realtime Database 的 plakoro/social/<uid>，只有本人讀得到；寫入都經過伺服器（server/friends.js）。
// 好友是否在線看 plakoro/presence/<uid>：每個開著的分頁在底下掛一筆，斷線時由資料庫自動拿掉。
import { computed, reactive, ref, watch } from 'vue'
import { account, onBeforeSignOut } from './auth.js'
import { firebaseDatabase } from '../online/firebase.js'
import { callRoom, savedName, saveName } from '../online/roomClient.js'

export const FRIEND_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/
/** 把輸入整理成好友代碼的樣子：大寫英數字，最多 8 碼 */
export const cleanFriendCode = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)

/**
 * loaded：這個帳號的好友資料已經讀到；code：自己的好友代碼；name：好友看到的暱稱
 * friends / requests（別人寄來的）/ sent（自己寄出的）：[{ uid, name, at }]
 * invites：好友寄來的對戰邀請 [{ uid, name, room, at, expiresAt }]；online：{ uid: 是否在線 }
 */
export const friends = reactive({ loaded: false, code: '', name: '', friends: [], requests: [], sent: [], invites: [], online: {} })

const now = ref(Date.now())
setInterval(() => { now.value = Date.now() }, 15_000)
/** 還沒過期的對戰邀請，新的在前面 */
export const liveInvites = computed(() => friends.invites.filter((i) => i.expiresAt > now.value).sort((a, b) => b.at - a.at))
/** 等著自己處理的事有幾件（導覽列的數字） */
export const pendingCount = computed(() => friends.requests.length + liveInvites.value.length)

const list = (obj, time) => Object.entries(obj ?? {})
  .map(([uid, v]) => ({ uid, ...v, name: v.name || '' }))
  .sort((a, b) => (b[time] ?? 0) - (a[time] ?? 0))

function apply(snap) {
  const v = snap.val() ?? {}
  friends.code = v.profile?.code ?? ''
  friends.name = v.profile?.name ?? ''
  friends.friends = list(v.friends, 'since').sort((a, b) => a.name.localeCompare(b.name))
  friends.requests = list(v.requests, 'at')
  friends.sent = list(v.sent, 'at')
  friends.invites = list(v.invites, 'at')
  now.value = Date.now()
  friends.loaded = true
}

// ── 讀自己的好友資料 ──
let stop = null
watch(() => account.user?.uid, async (uid) => {
  stop?.()
  stop = null
  Object.assign(friends, { loaded: false, code: '', name: '', friends: [], requests: [], sent: [], invites: [], online: {} })
  if (!uid) return
  try {
    const { db, database } = await firebaseDatabase()
    if (account.user?.uid !== uid) return // 等待期間已經登出或換帳號
    const stops = [
      db.onValue(db.ref(database, `plakoro/social/${uid}`), apply, () => {}),
      trackPresence(db, database, uid),
    ]
    stop = () => stops.forEach((fn) => fn())
    // 第一次使用時向伺服器領好友代碼；之後這一步只是確認
    callRoom('friends.me', { name: savedName() }).catch(() => {})
  } catch {
    // 連不上時維持「還沒讀到」
  }
}, { immediate: true })

// ── 自己的在線狀態 ──
let myPresence = null
function trackPresence(db, database, uid) {
  const off = db.onValue(db.ref(database, '.info/connected'), (snap) => {
    if (!snap.val()) return
    const mine = db.push(db.ref(database, `plakoro/presence/${uid}`))
    myPresence = { db, ref: mine }
    db.onDisconnect(mine).remove().then(() => db.set(mine, true)).catch(() => {})
  })
  return () => {
    off()
    clearPresence()
  }
}
function clearPresence() {
  const p = myPresence
  myPresence = null
  return p ? p.db.remove(p.ref).catch(() => {}) : Promise.resolve()
}
// 登出後就沒有權限寫了，要趁登出前拿掉
onBeforeSignOut(clearPresence)

// ── 好友的在線狀態：名單上有誰就看誰 ──
const watching = new Map()
watch(() => friends.friends.map((f) => f.uid).join(' '), async () => {
  const wanted = new Set(friends.friends.map((f) => f.uid))
  for (const [uid, off] of watching) {
    if (wanted.has(uid)) continue
    off()
    watching.delete(uid)
    delete friends.online[uid]
  }
  if (!wanted.size) return
  const { db, database } = await firebaseDatabase()
  for (const uid of wanted) {
    if (watching.has(uid) || !friends.friends.some((f) => f.uid === uid)) continue
    watching.set(uid, db.onValue(db.ref(database, `plakoro/presence/${uid}`), (snap) => { friends.online[uid] = snap.exists() }, () => {}))
  }
})

// ── 操作：失敗時丟出 RoomClientError，code 對應 friends.errors（或 pvp.errors）裡的說明 ──

/** 改好友看到的暱稱（好友對戰的暱稱也一起改） */
export async function renameSelf(name) {
  saveName(name.trim())
  await callRoom('friends.me', { name })
}
/** @returns {Promise<{ status: 'sent' | 'friends', name: string }>} */
export const sendRequest = (friendCode) => callRoom('friends.request', { friendCode })
export const acceptRequest = (uid) => callRoom('friends.accept', { target: uid })
export const declineRequest = (uid) => callRoom('friends.decline', { target: uid })
export const cancelRequest = (uid) => callRoom('friends.cancel', { target: uid })
export const removeFriend = (uid) => callRoom('friends.remove', { target: uid })

/** 自己寄出、對方還沒回應的對戰邀請：{ uid, code }。離開還在等人的房間時要收回 */
const outgoing = ref([])
/**
 * 邀請好友對戰。沒帶房間代碼就開一個新房間，賽制用 format（沒給就是一局決勝）。
 * @returns {Promise<string>} 房間代碼
 */
export async function inviteFriend(uid, code, format) {
  // 進房間要有暱稱，否則會先被問一次
  if (!savedName() && friends.name) saveName(friends.name)
  const res = await callRoom('friends.invite', { target: uid, name: savedName(), ...(code ? { code } : format ? { format } : {}) })
  outgoing.value = [...outgoing.value.filter((o) => o.uid !== uid), { uid, code: res.code }]
  return res.code
}
/** 離開房間時：朋友還沒進來的話，把這個房間寄出去的邀請收回 */
export function withdrawInvites(code) {
  const mine = outgoing.value.filter((o) => o.code === code)
  outgoing.value = outgoing.value.filter((o) => o.code !== code)
  for (const o of mine) callRoom('friends.uninvite', { target: o.uid }).catch(() => {})
}
/** 朋友進房間了：邀請已經用掉，不必再收回 */
export function settleInvites(code) {
  outgoing.value = outgoing.value.filter((o) => o.code !== code)
}
/** 這個房間已經邀請過哪些好友 */
export const invitedTo = (code) => outgoing.value.filter((o) => o.code === code).map((o) => o.uid)

/** 拒絕（或接受後清掉）好友寄來的對戰邀請 */
export function dismissInvite(uid) {
  friends.invites = friends.invites.filter((i) => i.uid !== uid)
  return callRoom('friends.dismiss', { target: uid }).catch(() => {})
}
/** 接受對戰邀請：回傳要進的房間代碼 */
export function takeInvite(invite) {
  if (!savedName() && friends.name) saveName(friends.name)
  dismissInvite(invite.uid)
  return invite.room
}

/** 把伺服器的錯誤代碼換成看得懂的說明（好友的說明找不到就用好友對戰的） */
export function friendErrorText(t, te, e) {
  for (const key of [`friends.errors.${e?.code}`, `pvp.errors.${e?.code}`]) if (te(key)) return t(key)
  return t('pvp.errors.unknown')
}
