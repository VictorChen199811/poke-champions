// 登入玩家存在帳號裡的資料：收藏的角色骰、自己的構築、個人戰績、天梯進度。
// 存在 Realtime Database 的 plakoro/users/<uid>，只有本人讀寫得到（database.rules.json）。
// 都存成 JSON 字串：Realtime Database 會丟掉空陣列，直接存物件再讀出來會變形。
import { reactive, watch } from 'vue'
import { account } from './auth.js'
import { firebaseDatabase } from '../online/firebase.js'
import { parseBuilds, parseOwned, upsertBuild } from './builds.js'
import { parseRecords } from './recordData.js'
import dice from '../../data/dice.json'

const DICE_IDS = new Set(dice.dice.map((d) => d.id))

/** loaded：這個帳號的資料已經讀到；dice：擁有的角色骰 id；builds：構築清單；record：戰績（新的在前）；rank：天梯進度（JSON 字串，rank/progress.js 解析） */
export const userData = reactive({ loaded: false, dice: [], builds: [], record: [], rank: null })

const userPath = (uid) => `plakoro/users/${uid}`
function apply(snap) {
  const v = snap.val() ?? {}
  userData.dice = parseOwned(v.dice, DICE_IDS)
  userData.builds = parseBuilds(v.builds)
  userData.record = parseRecords(v.record)
  userData.rank = typeof v.rank === 'string' ? v.rank : null
  userData.loaded = true
}

let stop = null
watch(() => account.user?.uid, async (uid) => {
  stop?.()
  stop = null
  Object.assign(userData, { loaded: false, dice: [], builds: [], record: [], rank: null })
  if (!uid) return
  try {
    const { db, database } = await firebaseDatabase()
    if (account.user?.uid !== uid) return // 等待期間已經登出或換帳號
    stop = db.onValue(db.ref(database, userPath(uid)), apply, () => {})
  } catch {
    // 連不上時維持「還沒讀到」，畫面會停在讀取中
  }
}, { immediate: true })

/**
 * 寫入一份資料。畫面先照新的內容顯示，再送到伺服器：
 * 連續操作（一口氣點好幾顆骰子）時，每一次都要接在上一次的結果後面，不能等伺服器回應。
 * 寫入失敗時改回伺服器上的內容，並把錯誤丟出去讓畫面提示。
 */
async function write(key, value) {
  const uid = account.user?.uid
  if (!uid || !userData.loaded) throw new Error('not-ready')
  userData[key] = value
  const { db, database } = await firebaseDatabase()
  try {
    await db.set(db.ref(database, `${userPath(uid)}/${key}`), JSON.stringify(value))
  } catch (e) {
    if (account.user?.uid === uid) await db.get(db.ref(database, userPath(uid))).then(apply, () => {})
    throw e
  }
}

export function setDieOwned(id, owned) {
  const next = userData.dice.filter((x) => x !== id)
  if (owned) next.push(id)
  return write('dice', next)
}

/** 存一組構築（有 id 是更新）。超過上限丟出 Error('limit') */
export async function saveBuild(build) {
  await write('builds', upsertBuild(userData.builds, build))
}
export function deleteBuild(id) {
  return write('builds', userData.builds.filter((b) => b.id !== id))
}

/** 整份換掉戰績（record.js 負責合併與上限） */
export function setRecords(list) {
  return write('record', list)
}

/** 存天梯進度（整份換掉） */
export async function setRank(progress) {
  const uid = account.user?.uid
  if (!uid || !userData.loaded) throw new Error('not-ready')
  const json = JSON.stringify(progress)
  userData.rank = json
  const { db, database } = await firebaseDatabase()
  await db.set(db.ref(database, `${userPath(uid)}/rank`), json)
}
