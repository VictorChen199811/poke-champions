// 個人戰績的資料檢查與統計（不碰網路，方便測試）。存取在 record.js。
import cards from '../../data/cards.json'

export const MAX_RECORDS = 250
export const FOE_NAME_MAX = 24
const POKEMON = new Set(cards.pokemon.map((p) => p.id))
const LEVELS = ['easy', 'normal', 'hard']

/** 檢查並整理一筆紀錄；不合法回傳 null */
export function cleanRecord(r) {
  if (!r || typeof r !== 'object') return null
  const { id, at, mode, me, foe } = r
  if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id)) return null
  if (!Number.isFinite(at) || at <= 0) return null
  if (mode !== 'cpu' && mode !== 'pvp') return null
  if (!POKEMON.has(me) || !POKEMON.has(foe)) return null
  const out = { id, at: Math.floor(at), mode, me, foe, win: !!r.win, first: !!r.first }
  if (Number.isInteger(r.turns) && r.turns > 0 && r.turns < 1000) out.turns = r.turns
  if (mode === 'cpu' && LEVELS.includes(r.level)) out.level = r.level
  if (mode === 'pvp' && typeof r.foeName === 'string' && r.foeName.trim()) out.foeName = r.foeName.trim().slice(0, FOE_NAME_MAX)
  return out
}

/** 讀出存起來的紀錄（JSON 字串）；壞掉的略過，新的在前，最多 MAX_RECORDS 筆 */
export function parseRecords(json) {
  let list
  try {
    list = JSON.parse(json || '[]')
  } catch {
    return []
  }
  return Array.isArray(list) ? mergeRecords(list) : []
}

/** 合併幾份紀錄：同一個 id 只留一筆，依時間新到舊，最多 MAX_RECORDS 筆 */
export function mergeRecords(...lists) {
  const byId = new Map()
  for (const list of lists) for (const r of list ?? []) {
    const c = cleanRecord(r)
    if (c && !byId.has(c.id)) byId.set(c.id, c)
  }
  return [...byId.values()].sort((a, b) => b.at - a.at).slice(0, MAX_RECORDS)
}

const tally = () => ({ games: 0, wins: 0 })
const add = (t, r) => { t.games++; if (r.win) t.wins++ }

/**
 * 統計：總計、依對戰方式（電腦各難度、好友）、依先後攻、依自己用的寶可夢、目前連勝或連敗。
 * byPokemon 依場數多到少排序。
 */
export function summarize(records) {
  const total = tally()
  const byMode = { easy: tally(), normal: tally(), hard: tally(), pvp: tally() }
  const byOrder = { first: tally(), second: tally() }
  const byPokemon = new Map()
  for (const r of records) {
    add(total, r)
    const key = r.mode === 'pvp' ? 'pvp' : r.level
    if (byMode[key]) add(byMode[key], r)
    add(byOrder[r.first ? 'first' : 'second'], r)
    if (!byPokemon.has(r.me)) byPokemon.set(r.me, tally())
    add(byPokemon.get(r.me), r)
  }
  // 連勝或連敗：從最新一場往回數
  let streak = 0
  for (const r of records) {
    if (streak === 0) streak = r.win ? 1 : -1
    else if (r.win === streak > 0) streak += streak > 0 ? 1 : -1
    else break
  }
  return {
    total,
    byMode,
    byOrder,
    byPokemon: [...byPokemon.entries()].map(([id, t]) => ({ id, ...t })).sort((a, b) => b.games - a.games || b.wins - a.wins),
    streak,
  }
}

export const winRate = (t) => (t.games ? t.wins / t.games : 0)
export const newRecordId = () => `${Date.now().toString(36)}-${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
