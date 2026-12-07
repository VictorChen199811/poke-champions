// 構築：一組存起來的對戰配置（寶可夢、4 張招式卡、能量骰的晶片，加上進化後各階段的招式卡與追加的能量骰）。
// 「構築」是日本玩家社群對這種配置的稱呼；這個遊戲沒有牌組。
// 這裡只有檢查與轉換，不碰網路，對戰準備畫面的本機存檔也用同一套檢查。
import { playablePokemon, validateDie } from '../../engine/index.js'
import { isRealDoubleChip } from '../chips.js'

export const MAX_BUILDS = 20
export const BUILD_NAME_MAX = 24

const byId = new Map(playablePokemon().map((p) => [p.id, p]))
const copy = (v) => JSON.parse(JSON.stringify(v))
const isIdList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')

/**
 * 檢查一份配置還合不合法（規則或資料改過之後，舊的存檔可能已經不能用）。
 * @returns 整理過的 { pokemonId, moves, dice, diceManual, stageMoves, extraDice }；不合法回傳 null
 */
export function checkSetup(saved) {
  try {
    const p = saved && byId.get(saved.pokemonId)
    if (!p) return null
    const ids = new Set(p.moves.map((m) => m.id))
    if (!isIdList(saved.moves) || !saved.moves.every((id) => ids.has(id))) return null
    if (!Array.isArray(saved.dice) || saved.dice.length !== 3) return null
    saved.dice.forEach(validateDie)
    let extraDice = Array.isArray(saved.extraDice) ? saved.extraDice : []
    // 雙能量晶片只能是實際出過的組合
    if (![...saved.dice, ...extraDice].every((die) => die?.double?.every(isRealDoubleChip))) return null
    try {
      extraDice.forEach(validateDie)
    } catch {
      extraDice = []
    }
    const stageMoves = {}
    if (saved.stageMoves && typeof saved.stageMoves === 'object') {
      for (const [id, moves] of Object.entries(saved.stageMoves)) if (isIdList(moves)) stageMoves[id] = [...moves]
    }
    return copy({ pokemonId: p.id, moves: [...new Set(saved.moves)], dice: saved.dice, diceManual: !!saved.diceManual, stageMoves, extraDice })
  } catch {
    return null
  }
}

/** 把開戰用的玩家配置（進化階段是陣列）轉成存檔的形狀 */
export function setupFromPlayer(player) {
  return {
    pokemonId: player.pokemonId,
    moves: [...player.moves],
    dice: copy(player.dice),
    // 存起來的構築就是玩家決定的樣子，之後換招式不要自動重配骰子
    diceManual: true,
    stageMoves: Object.fromEntries((player.stages ?? []).map((s) => [s.pokemonId, [...s.moves]])),
    extraDice: copy(player.extraDice ?? []),
  }
}

export const cleanName = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, BUILD_NAME_MAX)
export const newBuildId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** 讀出存在帳號裡的構築清單；壞掉或已經不合法的略過 */
export function parseBuilds(json) {
  let list
  try {
    list = JSON.parse(json || '[]')
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const b of list) {
    const setup = checkSetup(b?.setup)
    const name = cleanName(b?.name)
    if (!setup || !name || typeof b.id !== 'string' || seen.has(b.id)) continue
    seen.add(b.id)
    out.push({ id: b.id, name, setup, updatedAt: Number(b.updatedAt) || 0 })
  }
  return out.slice(0, MAX_BUILDS)
}

/**
 * 存一組構築：id 已存在就更新，否則加在最前面。
 * @returns 新的清單；超過上限丟出 Error('limit')，名稱空白丟出 Error('name')
 */
export function upsertBuild(list, { id, name, setup }, now = Date.now()) {
  const clean = cleanName(name)
  const checked = checkSetup(setup)
  if (!clean) throw new Error('name')
  if (!checked) throw new Error('invalid')
  const build = { id: id ?? newBuildId(), name: clean, setup: checked, updatedAt: now }
  if (list.some((b) => b.id === build.id)) return list.map((b) => (b.id === build.id ? build : b))
  if (list.length >= MAX_BUILDS) throw new Error('limit')
  return [build, ...list]
}

/** 讀出收藏的骰子清單，只留下圖鑑裡真的有的 */
export function parseOwned(json, validIds) {
  try {
    const list = JSON.parse(json || '[]')
    return Array.isArray(list) ? [...new Set(list)].filter((id) => validIds.has(id)) : []
  } catch {
    return []
  }
}
