/**
 * 選出推薦的對手輸入：貼上名單的解析，以及對手隊伍與網址參數的互轉（純函式）。
 */
import { findSpecies, normalizeName, parseShowdownPaste } from './showdownTeamImport'
import { isMegaPokemon } from './battleRules'

export const MAX_OPPONENTS = 6
const SEPARATORS = /[\n\r\t,，、;；|/]+/

/** 看起來是多隻寶可夢的名單（有分隔符號或換行） */
export function isNameList(text) {
  return SEPARATORS.test(String(text || '').trim())
}

function splitNames(text) {
  const raw = String(text || '')
  // Showdown 格式有「Ability:」「- 招式」等行，交給專用解析器只取種族
  if (/^(ability:|evs:|- )/im.test(raw) || / @ /.test(raw)) return parseShowdownPaste(raw).map((x) => x.species)
  return raw.split(SEPARATORS).map((s) => s.replace(/^\s*(?:\d+\s*[.)、:]|[-*•])\s*/, '').trim()).filter(Boolean)
}

/** 完整名稱優先；否則接受只符合一種寶可夢的開頭（例：「幽尾玄魚」→ 第一個型態） */
function findByPrefix(roster, name) {
  const target = normalizeName(name)
  if (target.length < 2) return null
  const hits = roster.filter((p) => !isMegaPokemon(p) &&
    [p.chineseName, p.japaneseName, p.displayName, p.apiName].some((n) => normalizeName(n).startsWith(target)))
  const dex = new Set(hits.map((p) => p.nationalDexNumber))
  return dex.size === 1 ? hits[0] : null
}

/**
 * @param {string} text 貼上的名單（Showdown 格式，或用頓號、逗號、換行分隔的名稱）
 * @param {object[]} roster 寶可夢名冊
 * @returns {{ found: object[], unknown: string[] }} found 已依全國圖鑑編號去除重複
 */
export function parseOpponentNames(text, roster) {
  const found = []
  const unknown = []
  const seen = new Set()
  for (const name of splitNames(text)) {
    const p = findSpecies(roster, name) || findByPrefix(roster, name)
    if (!p) {
      unknown.push(name)
      continue
    }
    if (seen.has(p.nationalDexNumber)) continue
    seen.add(p.nationalDexNumber)
    found.push(p)
  }
  return { found, unknown }
}

/** 分享時明確指定賽制，避免被接收者的單雙打偏好改變 */
export function toAdvisorQuery({ format, opponents }) {
  const names = opponents.map((p) => p?.apiName).filter(Boolean)
  return {
    f: format === 'doubles' ? 'doubles' : 'singles',
    ...(names.length ? { opp: names.join(',') } : {}),
  }
}

/** 網址參數 → 賽制與對手；忽略不認識的名稱、重複的種族與第 7 隻之後 */
export function fromAdvisorQuery(query, roster) {
  const first = (v) => String(Array.isArray(v) ? v[0] : v ?? '')
  const seen = new Set()
  const opponents = []
  for (const apiName of first(query?.opp).toLowerCase().split(',')) {
    const p = roster.find((x) => !isMegaPokemon(x) && String(x.apiName).toLowerCase() === apiName.trim())
    if (!p || seen.has(p.nationalDexNumber) || opponents.length >= MAX_OPPONENTS) continue
    seen.add(p.nationalDexNumber)
    opponents.push(p)
  }
  return { format: first(query?.f) === 'doubles' ? 'doubles' : 'singles', opponents }
}
