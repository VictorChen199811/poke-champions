// 好友對戰的房間邏輯（伺服器端）。
//
// 這裡是純邏輯：每個操作收進目前的房間資料，回傳新的房間資料，不碰資料庫也不碰網路。
// Cloud Functions（functions/src/index.js）負責把它接到 Realtime Database；測試則直接呼叫。
//
// 房間資料分兩半：
//   pub   雙方（以及任何拿到房間代碼的人）都看得到：座位、進度、對戰狀態、最近一步的事件
//   priv  只有伺服器看得到：玩家身分碼的雜湊、還沒公開的配置
//
// 身分：不用登入。瀏覽器自己產生一組隨機身分碼，伺服器只存雜湊，用來辨認「這個請求是哪個座位送的」。

import { createHash } from 'node:crypto'
import { createBattle, applyAction, deciderOf } from '../src/engine/engine.js'

export const ROOM_VERSION = 1
/** 每次做決定的時限（毫秒）。超過之後對手可以宣告勝利，不會自動判負。 */
export const TURN_MS = 90_000
/** 配置階段的時限（毫秒）。時間到了，玩家端會自動送出當下的配置。 */
export const SETUP_MS = 90_000
/**
 * 每一輪猜拳的時限（毫秒）。時間到了還沒出拳，玩家端會自動隨機出；人不在時對手可以請伺服器替他隨機出。
 * 猜贏的人選先攻或後攻也用同一個時限，超時就當作選先攻。
 */
export const RPS_MS = 30_000
export const HANDS = ['rock', 'paper', 'scissors']
/** a 贏 b 回傳 1，輸回傳 -1，平手 0 */
export const compareHands = (a, b) => (a === b ? 0 : (HANDS.indexOf(a) - HANDS.indexOf(b) + 3) % 3 === 1 ? 1 : -1)
/** 房間沒有任何動靜之後還保留多久（毫秒），超過就可以清掉 */
export const ROOM_TTL_MS = 10 * 60 * 1000
const NAME_MAX = 16
// 房間代碼不用容易看錯的字（0/O、1/I）
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6
export const CODE_RE = new RegExp(`^[${CODE_CHARS}]{${CODE_LENGTH}}$`)

/** 操作被拒絕。code 給畫面對應各語言的說明；規則引擎的錯誤是 'rule'，message 是引擎的原文。 */
export class RoomError extends Error {
  constructor(code, message = code) {
    super(message)
    this.code = code
  }
}

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex')
const validToken = (token) => typeof token === 'string' && /^[0-9a-f]{32,64}$/.test(token)

export function randomCode(rng = Math.random) {
  let code = ''
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)]
  return code
}

export function cleanName(name) {
  // 去掉控制字元與前後空白；空的就交給畫面顯示預設稱呼
  const s = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX) : ''
  return s
}

/** 這個身分碼坐在哪個座位；不在房間裡回傳 -1 */
export function seatOf(room, token) {
  if (!validToken(token)) return -1
  return room.priv.tokens.indexOf(hashToken(token))
}

function requireSeat(room, token) {
  const seat = seatOf(room, token)
  if (seat < 0) throw new RoomError('not-in-room')
  return seat
}

const touch = (room, now) => {
  room.pub.updatedAt = now
  // 給畫面看的：到這個時間還沒有新的動靜，房間就過期了
  room.pub.expiresAt = now + ROOM_TTL_MS
  room.pub.seq += 1
  return room
}

/** 建立房間，建立的人坐 0 號座位 */
export function createRoom({ token, name, now }) {
  if (!validToken(token)) throw new RoomError('bad-request')
  return {
    createdAt: now,
    pub: {
      version: ROOM_VERSION,
      status: 'waiting', // waiting（等朋友加入）→ setup（各自配置）→ rps（猜拳，贏的人選先後攻）→ playing → finished
      seats: [{ name: cleanName(name), ready: false }, null],
      state: null,
      batch: null, // 最近一步：{ no（這場的第幾步，開場是 0）, actor, events }
      deadline: null,
      // 猜拳：{ round, picked: [是否已出拳], last: 上一輪平手時雙方出的拳, hands: 分出勝負那一輪雙方出的拳, winner,
      //         first: 猜贏的人選完之後，先攻的座位（還沒選是 null） }
      rps: null,
      endReason: null, // ko | timeout | forfeit
      rematch: [false, false],
      seq: 0,
      updatedAt: now,
      expiresAt: now + ROOM_TTL_MS,
    },
    priv: { tokens: [hashToken(token), null], setups: [null, null], hands: [null, null] },
  }
}

/** 房間是不是已經過期（太久沒有動靜），過期的房間隨時會被清掉 */
export const isExpired = (room, now) => now - room.pub.updatedAt >= ROOM_TTL_MS

/**
 * 加入房間。已經在房間裡的人再呼叫一次（重新整理、斷線重連）會回到原本的座位。
 * 過期的房間不管是新加入還是回來的人都當作不存在。
 */
export function joinRoom(room, { token, name, now }) {
  if (!validToken(token)) throw new RoomError('bad-request')
  if (isExpired(room, now)) throw new RoomError('room-not-found')
  const existing = seatOf(room, token)
  if (existing >= 0) return { room, seat: existing }
  if (room.priv.tokens[1]) throw new RoomError('room-full')
  room.priv.tokens[1] = hashToken(token)
  room.pub.seats[1] = { name: cleanName(name), ready: false }
  room.pub.status = 'setup'
  room.pub.deadline = now + SETUP_MS
  return { room: touch(room, now), seat: 1 }
}

/** 單獨檢查一個人的配置合不合規則：拿同一份配置當兩邊開一場，引擎不報錯就是合法 */
function validateSetup(db, setup) {
  if (!setup || typeof setup !== 'object' || JSON.stringify(setup).length > 8000) throw new RoomError('bad-request')
  const clean = {
    pokemonId: setup.pokemonId,
    moves: setup.moves,
    dice: setup.dice,
    stages: setup.stages ?? [],
    extraDice: setup.extraDice ?? [],
  }
  try {
    createBattle(db, { players: [clean, clean], firstPlayer: 0 })
  } catch (e) {
    throw new RoomError('rule', e.message)
  }
  return clean
}

/**
 * 送出配置（準備完成）。雙方都送出後進入猜拳；配置要等猜拳完、決定先後攻、開戰時才一起公開。
 */
export function submitSetup(room, { token, setup, now }, db) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'setup') throw new RoomError('wrong-phase')
  room.priv.setups[seat] = validateSetup(db, setup)
  room.pub.seats[seat].ready = true
  if (room.priv.setups[0] && room.priv.setups[1]) {
    room.pub.status = 'rps'
    room.pub.rps = { round: 1, picked: [false, false], last: null, hands: null, winner: null }
    room.priv.hands = [null, null]
    room.pub.deadline = now + RPS_MS
  }
  return touch(room, now)
}

/** 先後攻決定了：公開雙方配置，開始對戰 */
function startBattle(room, first, now, db) {
  room.pub.rps = { ...room.pub.rps, first }
  room.pub.status = 'playing'
  room.pub.state = createBattle(db, { players: room.priv.setups, firstPlayer: first })
  room.pub.batch = { no: 0, actor: null, events: [] }
  room.pub.deadline = now + TURN_MS
  room.pub.endReason = null
  room.pub.rematch = [false, false]
  room.priv.setups = [null, null]
}

/** 雙方都出拳了：平手就再來一輪，分出勝負就等贏的人選先攻或後攻 */
function resolveHands(room, now) {
  const [a, b] = room.priv.hands
  if (!a || !b) return
  const result = compareHands(a, b)
  room.priv.hands = [null, null]
  room.pub.deadline = now + RPS_MS
  if (result === 0) {
    room.pub.rps = { round: room.pub.rps.round + 1, picked: [false, false], last: [a, b], hands: null, winner: null }
    return
  }
  const winner = result > 0 ? 0 : 1
  room.pub.rps = { ...room.pub.rps, picked: [true, true], hands: [a, b], winner, first: null }
}

/** 猜拳出拳。出了就不能改；對手只看得到「已經出了」，看不到出什麼。 */
export function pickHand(room, { token, hand, now }) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'rps' || room.pub.rps.winner != null) throw new RoomError('wrong-phase')
  if (!HANDS.includes(hand)) throw new RoomError('bad-request')
  if (room.priv.hands[seat]) throw new RoomError('already-picked')
  room.priv.hands[seat] = hand
  room.pub.rps.picked[seat] = true
  resolveHands(room, now)
  return touch(room, now)
}

/** 猜贏的人選先攻（first: true）或後攻（first: false），選完就開始對戰 */
export function chooseOrder(room, { token, first, now }, db) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'rps' || room.pub.rps.winner !== seat) throw new RoomError('wrong-phase')
  if (typeof first !== 'boolean') throw new RoomError('bad-request')
  startBattle(room, first ? seat : 1 - seat, now, db)
  return touch(room, now)
}

/** 取消準備，回去改配置（對手還沒準備好之前才有意義） */
export function cancelSetup(room, { token, now }) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'setup') throw new RoomError('wrong-phase')
  room.priv.setups[seat] = null
  room.pub.seats[seat].ready = false
  return touch(room, now)
}

function finish(room, winner, reason, now) {
  room.pub.status = 'finished'
  room.pub.deadline = null
  room.pub.endReason = reason
  if (room.pub.state.phase !== 'finished') {
    // 不是打到 HP 歸零（超時、認輸）：由伺服器直接結束，並補一個結束事件讓畫面播
    room.pub.state = { ...room.pub.state, phase: 'finished', winner, pending: null }
    room.pub.batch = { no: room.pub.batch.no + 1, actor: 1 - winner, events: [{ type: 'battleEnded', winner, reason }] }
  }
  return touch(room, now)
}

/**
 * 對戰中的動作。擲骰在這裡（伺服器）進行，玩家端只送「我要做什麼」。
 * @param {object} roller 引擎的擲骰器
 */
export function act(room, { token, action, now }, db, roller) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'playing') throw new RoomError('wrong-phase')
  if (!action || typeof action !== 'object' || JSON.stringify(action).length > 2000) throw new RoomError('bad-request')
  let result
  try {
    // 動作是誰做的一律以座位為準，不採信玩家端送來的 player
    result = applyAction(db, room.pub.state, { ...action, player: seat }, roller)
  } catch (e) {
    throw new RoomError('rule', e.message)
  }
  room.pub.state = result.state
  room.pub.batch = { no: room.pub.batch.no + 1, actor: seat, events: result.events }
  if (result.state.phase === 'finished') return finish(room, result.state.winner, 'ko', now)
  room.pub.deadline = now + TURN_MS
  return touch(room, now)
}

/**
 * 對手超過時限還沒做決定：等待的一方可以宣告勝利。
 * 猜拳時不判勝負：自己已經出拳、對手超時還沒出，就由伺服器替對手隨機出一拳；
 * 對手猜贏了卻超時沒選先後攻，就當作他選先攻。
 */
export function claimTimeout(room, { token, now }, db, rng = Math.random) {
  const seat = requireSeat(room, token)
  if (room.pub.status === 'rps') {
    const { winner } = room.pub.rps
    if (winner != null) {
      if (winner === seat) throw new RoomError('your-turn')
      if (now < room.pub.deadline) throw new RoomError('not-yet')
      startBattle(room, winner, now, db)
      return touch(room, now)
    }
    if (!room.priv.hands[seat]) throw new RoomError('your-turn')
    if (now < room.pub.deadline) throw new RoomError('not-yet')
    room.priv.hands[1 - seat] = HANDS[Math.floor(rng() * HANDS.length)]
    room.pub.rps.picked[1 - seat] = true
    resolveHands(room, now)
    return touch(room, now)
  }
  if (room.pub.status !== 'playing') throw new RoomError('wrong-phase')
  if (deciderOf(room.pub.state) === seat) throw new RoomError('your-turn')
  if (now < room.pub.deadline) throw new RoomError('not-yet')
  return finish(room, seat, 'timeout', now)
}

/** 認輸 */
export function forfeit(room, { token, now }) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'playing') throw new RoomError('wrong-phase')
  return finish(room, 1 - seat, 'forfeit', now)
}

/** 打完之後想再來一場：雙方都按了就回到配置階段 */
export function rematch(room, { token, now }) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'finished') throw new RoomError('wrong-phase')
  room.pub.rematch[seat] = true
  if (room.pub.rematch[0] && room.pub.rematch[1]) {
    room.pub.status = 'setup'
    room.pub.deadline = now + SETUP_MS
    room.pub.rps = null
    room.pub.state = null
    room.pub.batch = null
    room.pub.endReason = null
    room.pub.rematch = [false, false]
    room.pub.seats.forEach((s) => { s.ready = false })
    room.priv.setups = [null, null]
    room.priv.hands = [null, null]
  }
  return touch(room, now)
}

/** 改暱稱 */
export function rename(room, { token, name, now }) {
  const seat = requireSeat(room, token)
  room.pub.seats[seat].name = cleanName(name)
  return touch(room, now)
}

/** 過期的房間當作不存在，任何操作都不接受（也就不會讓它重新起算） */
const live = (handler) => (room, input, ctx) => {
  if (isExpired(room, input.now)) throw new RoomError('room-not-found')
  return handler(room, input, ctx)
}

/** 操作名稱 → 處理函式；Cloud Functions 與測試共用這張表 */
export const OPS = Object.fromEntries(Object.entries({
  submitSetup: (room, input, ctx) => submitSetup(room, input, ctx.db),
  pickHand: (room, input) => pickHand(room, input),
  chooseOrder: (room, input, ctx) => chooseOrder(room, input, ctx.db),
  cancelSetup: (room, input) => cancelSetup(room, input),
  act: (room, input, ctx) => act(room, input, ctx.db, ctx.roller),
  claimTimeout: (room, input, ctx) => claimTimeout(room, input, ctx.db, ctx.rng),
  forfeit: (room, input) => forfeit(room, input),
  rematch: (room, input) => rematch(room, input),
  rename: (room, input) => rename(room, input),
}).map(([name, handler]) => [name, live(handler)]))
