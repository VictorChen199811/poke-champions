// 好友與對戰邀請的邏輯（伺服器端）。
//
// 和房間不同，好友需要登入：uid 由 Cloud Functions 從登入憑證取得，不採信玩家端送來的。
// 這裡不直接碰資料庫，讀寫都經過 store（Cloud Functions 接到 Realtime Database，測試用記憶體）：
//   store.get(path)            讀一個路徑，沒有資料回傳 null
//   store.update(changes)      一次寫入多個路徑（值是 null 表示刪除），全部成功或全部失敗
//   store.claim(path, value)   路徑是空的才寫入，回傳有沒有寫成功
// 路徑都在 plakoro/ 底下：
//   friendCodes/<好友代碼>             → uid（玩家端讀不到，只能經由這裡查）
//   social/<uid>/profile               { code, name }
//   social/<uid>/friends/<好友 uid>    { name, since }
//   social/<uid>/requests/<對方 uid>   { name, at }   別人寄來、還沒處理的好友邀請
//   social/<uid>/sent/<對方 uid>       { name, at }   自己寄出、對方還沒處理的好友邀請
//   social/<uid>/invites/<對方 uid>    { name, room, at, expiresAt }   好友寄來的對戰邀請
// social/<uid> 只有本人讀得到，而且玩家端不能寫（database.rules.json）。

import { CODE_RE, RoomError, cleanName, randomCode } from './room.js'

/** 好友代碼 8 碼，和 6 碼的房間代碼用同一組不容易看錯的字 */
export const FRIEND_CODE_LENGTH = 8
export const FRIEND_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/
export const MAX_FRIENDS = 100
/** 還沒處理的好友邀請上限（寄出、收到各算各的） */
export const MAX_PENDING = 50

const validUid = (uid) => typeof uid === 'string' && /^[A-Za-z0-9_:-]{1,128}$/.test(uid)
const count = (obj) => (obj ? Object.keys(obj).length : 0)
const social = (uid, rest = '') => `social/${uid}${rest ? `/${rest}` : ''}`

export function randomFriendCode(rng = Math.random) {
  return randomCode(rng) + randomCode(rng).slice(0, FRIEND_CODE_LENGTH - 6)
}

/** 取得自己的個人資料；第一次用好友功能時在這裡領一組好友代碼 */
async function ensureProfile(store, { uid, authName }, rng) {
  const existing = await store.get(social(uid, 'profile'))
  if (existing) return existing
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = randomFriendCode(rng)
    // 代碼剛好被用掉就換一個
    if (!(await store.claim(`friendCodes/${code}`, uid))) continue
    // 同一個人同時開兩個分頁：只留先寫進去的那一組
    if (await store.claim(social(uid, 'profile'), { code, name: cleanName(authName) })) return { code, name: cleanName(authName) }
    await store.update({ [`friendCodes/${code}`]: null })
    return store.get(social(uid, 'profile'))
  }
  throw new RoomError('unknown')
}

function target(input) {
  if (!validUid(input.target) || input.target === input.uid) throw new RoomError('bad-request')
  return input.target
}

/** 讀出自己的資料（好友代碼、暱稱）；有帶 name 而且和原本不同就改暱稱，好友名單上的名字跟著改 */
export async function me(store, input, rng) {
  const profile = await ensureProfile(store, input, rng)
  const name = cleanName(input.name)
  if (!name || name === profile.name) return profile
  const mine = (await store.get(social(input.uid))) ?? {}
  const changes = { [social(input.uid, 'profile/name')]: name }
  for (const other of Object.keys(mine.friends ?? {})) changes[social(other, `friends/${input.uid}/name`)] = name
  for (const other of Object.keys(mine.sent ?? {})) changes[social(other, `requests/${input.uid}/name`)] = name
  await store.update(changes)
  return { ...profile, name }
}

/** 互相加進好友名單，並清掉兩人之間還沒處理的好友邀請 */
function befriend(a, aName, b, bName, now) {
  return {
    [social(a, `friends/${b}`)]: { name: bName, since: now },
    [social(b, `friends/${a}`)]: { name: aName, since: now },
    [social(a, `requests/${b}`)]: null,
    [social(a, `sent/${b}`)]: null,
    [social(b, `requests/${a}`)]: null,
    [social(b, `sent/${a}`)]: null,
  }
}

/**
 * 用好友代碼寄出好友邀請。對方剛好也寄給我了，就直接成為好友。
 * @returns {{ status: 'sent' | 'friends', name: string }}
 */
export async function request(store, input, rng) {
  const profile = await ensureProfile(store, input, rng)
  const code = typeof input.friendCode === 'string' ? input.friendCode.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
  if (!FRIEND_CODE_RE.test(code)) throw new RoomError('friend-not-found')
  const other = await store.get(`friendCodes/${code}`)
  if (!other) throw new RoomError('friend-not-found')
  if (other === input.uid) throw new RoomError('friend-self')
  const [mine, theirs] = await Promise.all([store.get(social(input.uid)), store.get(social(other))])
  const name = theirs?.profile?.name ?? ''
  if (mine.friends?.[other]) throw new RoomError('already-friends')
  if (mine.sent?.[other]) return { status: 'sent', name }
  if (count(mine.friends) >= MAX_FRIENDS) throw new RoomError('friends-full')
  if (mine.requests?.[other]) {
    if (count(theirs.friends) >= MAX_FRIENDS) throw new RoomError('friends-full')
    await store.update(befriend(input.uid, profile.name, other, name, input.now))
    return { status: 'friends', name }
  }
  if (count(mine.sent) >= MAX_PENDING || count(theirs.requests) >= MAX_PENDING) throw new RoomError('requests-full')
  await store.update({
    [social(other, `requests/${input.uid}`)]: { name: profile.name, at: input.now },
    [social(input.uid, `sent/${other}`)]: { name, at: input.now },
  })
  return { status: 'sent', name }
}

/** 接受別人寄來的好友邀請 */
export async function accept(store, input) {
  const other = target(input)
  const [mine, theirs] = await Promise.all([store.get(social(input.uid)), store.get(social(other))])
  if (!mine?.requests?.[other] || !theirs?.profile) throw new RoomError('request-not-found')
  if (count(mine.friends) >= MAX_FRIENDS || count(theirs.friends) >= MAX_FRIENDS) throw new RoomError('friends-full')
  await store.update(befriend(input.uid, mine.profile?.name ?? '', other, theirs.profile.name, input.now))
  return { ok: true }
}

/** 拒絕別人寄來的好友邀請 */
export async function decline(store, input) {
  const other = target(input)
  await store.update({ [social(input.uid, `requests/${other}`)]: null, [social(other, `sent/${input.uid}`)]: null })
  return { ok: true }
}

/** 收回自己寄出的好友邀請 */
export async function cancel(store, input) {
  const other = target(input)
  await store.update({ [social(input.uid, `sent/${other}`)]: null, [social(other, `requests/${input.uid}`)]: null })
  return { ok: true }
}

/** 移除好友：雙方的名單都拿掉，彼此的對戰邀請也一起清掉 */
export async function remove(store, input) {
  const other = target(input)
  await store.update({
    [social(input.uid, `friends/${other}`)]: null,
    [social(other, `friends/${input.uid}`)]: null,
    [social(input.uid, `invites/${other}`)]: null,
    [social(other, `invites/${input.uid}`)]: null,
  })
  return { ok: true }
}

/**
 * 邀請好友對戰。有帶房間代碼就邀請進那個房間（自己要在裡面、還在等人）；沒帶就先開一個新房間。
 * 開新房間時可以帶賽制（format）；一局決勝以外的賽制會寫進邀請，讓對方接受前就知道。
 * 邀請和房間一起過期。同一位好友只留最新的一筆邀請。
 * @param {{ create(input): Promise<{ code: string, expiresAt: number, format?: string }>, check(code: string, token: string): Promise<{ expiresAt: number, format?: string }> }} rooms
 * @returns {{ code: string, seat: 0 }}
 */
export async function invite(store, input, rooms) {
  const other = target(input)
  const mine = await store.get(social(input.uid))
  if (!mine?.friends?.[other]) throw new RoomError('not-friends')
  let room
  if (input.code != null) {
    if (typeof input.code !== 'string' || !CODE_RE.test(input.code)) throw new RoomError('room-not-found')
    room = { code: input.code, ...(await rooms.check(input.code, input.token)) }
  } else {
    room = await rooms.create({ token: input.token, name: input.name ?? mine.profile?.name, ...(input.format != null ? { format: input.format } : {}) })
  }
  await store.update({
    [social(other, `invites/${input.uid}`)]: { name: mine.profile?.name ?? '', room: room.code, at: input.now, expiresAt: room.expiresAt, ...(room.format ? { format: room.format } : {}) },
  })
  return { code: room.code, seat: 0 }
}

/** 收回自己寄出的對戰邀請（離開還在等人的房間時） */
export async function uninvite(store, input) {
  const other = target(input)
  await store.update({ [social(other, `invites/${input.uid}`)]: null })
  return { ok: true }
}

/** 處理掉別人寄來的對戰邀請（接受後進房間，或拒絕） */
export async function dismiss(store, input) {
  const other = target(input)
  await store.update({ [social(input.uid, `invites/${other}`)]: null })
  return { ok: true }
}

/** 操作名稱 → 處理函式；Cloud Functions 與測試共用這張表。ctx: { rng, rooms } */
export const FRIEND_OPS = {
  'friends.me': (store, input, ctx) => me(store, input, ctx.rng),
  'friends.request': (store, input, ctx) => request(store, input, ctx.rng),
  'friends.accept': (store, input) => accept(store, input),
  'friends.decline': (store, input) => decline(store, input),
  'friends.cancel': (store, input) => cancel(store, input),
  'friends.remove': (store, input) => remove(store, input),
  'friends.invite': (store, input, ctx) => invite(store, input, ctx.rooms),
  'friends.uninvite': (store, input) => uninvite(store, input),
  'friends.dismiss': (store, input) => dismiss(store, input),
}
