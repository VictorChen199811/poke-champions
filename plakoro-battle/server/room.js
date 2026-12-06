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
/** 房間保留多久（毫秒），超過就可以清掉 */
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000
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

function cleanName(name) {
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
      status: 'waiting', // waiting（等朋友加入）→ setup（各自配置）→ playing → finished
      seats: [{ name: cleanName(name), ready: false }, null],
      state: null,
      batch: null, // 最近一步：{ no（這場的第幾步，開場是 0）, actor, events }
      deadline: null,
      endReason: null, // ko | timeout | forfeit
      rematch: [false, false],
      seq: 0,
      updatedAt: now,
    },
    priv: { tokens: [hashToken(token), null], setups: [null, null] },
  }
}

/** 加入房間。已經在房間裡的人再呼叫一次（重新整理、斷線重連）會回到原本的座位。 */
export function joinRoom(room, { token, name, now }) {
  if (!validToken(token)) throw new RoomError('bad-request')
  const existing = seatOf(room, token)
  if (existing >= 0) return { room, seat: existing }
  if (room.priv.tokens[1]) throw new RoomError('room-full')
  room.priv.tokens[1] = hashToken(token)
  room.pub.seats[1] = { name: cleanName(name), ready: false }
  room.pub.status = 'setup'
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
 * 送出配置（準備完成）。雙方都送出後才一起公開並開始對戰，先送的人的配置對手看不到。
 * @param {() => number} rng 決定先攻用
 */
export function submitSetup(room, { token, setup, now }, db, rng = Math.random) {
  const seat = requireSeat(room, token)
  if (room.pub.status !== 'setup') throw new RoomError('wrong-phase')
  room.priv.setups[seat] = validateSetup(db, setup)
  room.pub.seats[seat].ready = true
  if (room.priv.setups[0] && room.priv.setups[1]) {
    const state = createBattle(db, { players: room.priv.setups, firstPlayer: rng() < 0.5 ? 0 : 1 })
    room.pub.status = 'playing'
    room.pub.state = state
    room.pub.batch = { no: 0, actor: null, events: [] }
    room.pub.deadline = now + TURN_MS
    room.pub.endReason = null
    room.pub.rematch = [false, false]
    room.priv.setups = [null, null]
  }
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

/** 對手超過時限還沒做決定：等待的一方可以宣告勝利 */
export function claimTimeout(room, { token, now }) {
  const seat = requireSeat(room, token)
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
    room.pub.state = null
    room.pub.batch = null
    room.pub.endReason = null
    room.pub.rematch = [false, false]
    room.pub.seats.forEach((s) => { s.ready = false })
    room.priv.setups = [null, null]
  }
  return touch(room, now)
}

/** 改暱稱 */
export function rename(room, { token, name, now }) {
  const seat = requireSeat(room, token)
  room.pub.seats[seat].name = cleanName(name)
  return touch(room, now)
}

/** 操作名稱 → 處理函式；Cloud Functions 與測試共用這張表 */
export const OPS = {
  submitSetup: (room, input, ctx) => submitSetup(room, input, ctx.db, ctx.rng),
  cancelSetup: (room, input) => cancelSetup(room, input),
  act: (room, input, ctx) => act(room, input, ctx.db, ctx.roller),
  claimTimeout: (room, input) => claimTimeout(room, input),
  forfeit: (room, input) => forfeit(room, input),
  rematch: (room, input) => rematch(room, input),
  rename: (room, input) => rename(room, input),
}
