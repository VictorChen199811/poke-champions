/**
 * Pokémon Showdown 隊伍貼上格式 → 結構化資料。
 * 與 showdownTeamExport.js 互為反向：本站匯出的文字可以原樣匯入。
 *
 * 只負責「解析文字」與「名稱比對」這類純函式；實際抓招式／特性清單由呼叫端處理。
 */

import { COSMETIC_FORM_SPECIES, SHOWDOWN_IMPORT_FALLBACKS } from '../data/showdownSpeciesMapping'
import { genderShortSlug } from './limitlessSpeciesId'
import { apiNameToShowdownSpecies } from './showdownTeamExport'

export const MAX_TEAM_SIZE = 6
export const TOTAL_STAT_POINTS = 66
export const MAX_STAT_POINTS = 32

const EV_KEYS = {
  hp: 'hp',
  atk: 'attack',
  def: 'defense',
  spa: 'specialAttack',
  spd: 'specialDefense',
  spe: 'speed',
}

/** 名稱比對用：忽略大小寫、全半形、空白與常見標點（Mr. Mime ≈ mr-mime） */
export function normalizeName(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_.:'’`()（）・]/g, '')
}

function parseEvs(text) {
  const out = {}
  for (const part of text.split('/')) {
    const m = part.trim().match(/^(\d+)\s+([A-Za-z]+)$/)
    if (!m) continue
    const key = EV_KEYS[m[2].toLowerCase()]
    if (key) out[key] = Number(m[1])
  }
  return out
}

function parseFirstLine(line) {
  const atIdx = line.indexOf(' @ ')
  const left = (atIdx >= 0 ? line.slice(0, atIdx) : line).trim()
  const item = atIdx >= 0 ? line.slice(atIdx + 3).trim() : ''
  // 去掉性別標記 (M) / (F)
  let name = left.replace(/\s*\((?:M|F)\)\s*$/, '').trim()
  // 「暱稱 (種族)」只取種族
  const nick = name.match(/^.*\(([^()]+)\)\s*$/)
  if (nick) name = nick[1].trim()
  return { species: name, item }
}

function parseBlock(block) {
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^===.*===$/.test(l))
  if (!lines.length) return null

  const { species, item } = parseFirstLine(lines[0])
  const entry = { species, item, ability: '', nature: '', evs: {}, moves: [], firstLine: lines[0] }

  for (const line of lines.slice(1)) {
    let m
    if ((m = line.match(/^Ability:\s*(.+)$/i))) entry.ability = m[1].trim()
    else if ((m = line.match(/^EVs:\s*(.+)$/i))) entry.evs = parseEvs(m[1])
    else if ((m = line.match(/^([A-Za-z]+)\s+Nature$/i))) entry.nature = m[1].toLowerCase()
    else if ((m = line.match(/^[-~]\s*(.+)$/))) entry.moves.push(m[1].trim())
    // Level、IVs、Tera Type、Shiny、Happiness 等本站不使用，略過
  }
  return entry.species ? entry : null
}

/** 整段貼上文字 → 每隻寶可夢一筆 */
export function parseShowdownPaste(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map(parseBlock)
    .filter(Boolean)
}

/**
 * Showdown 的 EV 寫法（例：252 / 252 / 4）換算成冠軍賽能力點數（合計 66、單項 32）。
 * 若數值本來就在能力點數範圍內（本站匯出的格式），原樣使用。
 */
export function evsToStatPoints(evs) {
  const keys = Object.keys(EV_KEYS).map((k) => EV_KEYS[k])
  const raw = Object.fromEntries(keys.map((k) => [k, Math.max(0, Number(evs?.[k] || 0))]))
  const total = keys.reduce((s, k) => s + raw[k], 0)
  const looksLikeEvs = keys.some((k) => raw[k] > MAX_STAT_POINTS) || total > TOTAL_STAT_POINTS

  const points = Object.fromEntries(
    keys.map((k) => [k, Math.min(MAX_STAT_POINTS, looksLikeEvs ? Math.round(raw[k] / 8) : raw[k])]),
  )
  // 換算後若超過合計上限，從數值最大的項目逐點扣回
  let sum = keys.reduce((s, k) => s + points[k], 0)
  while (sum > TOTAL_STAT_POINTS) {
    const top = keys.reduce((a, b) => (points[b] > points[a] ? b : a))
    points[top] -= 1
    sum -= 1
  }
  return { points, converted: looksLikeEvs }
}

function nameKeys(obj, extra = []) {
  return [obj?.displayName, obj?.name, obj?.apiName, obj?.chineseName, obj?.japaneseName, ...extra]
    .filter(Boolean)
    .map(normalizeName)
}

/** 在清單中找名稱相符的項目（英文／中文／日文／slug 皆可） */
export function findByName(list, name, extraKeys) {
  const target = normalizeName(name)
  if (!target) return null
  return (list || []).find((x) => nameKeys(x, extraKeys ? extraKeys(x) : []).includes(target)) || null
}

/** 名冊沒有單獨收錄的形態 → 改用哪個名稱找；不需要替換時回傳空字串 */
function fallbackSpeciesName(name) {
  const target = normalizeName(name)
  const same = Object.keys(SHOWDOWN_IMPORT_FALLBACKS).find((k) => normalizeName(k) === target)
  if (same) return SHOWDOWN_IMPORT_FALLBACKS[same]
  const lower = name.toLowerCase()
  return COSMETIC_FORM_SPECIES.find((base) => lower.startsWith(`${base.toLowerCase()}-`)) || ''
}

/**
 * 種族名稱 → 名冊中的寶可夢（只找非 Mega；Showdown 的 *-Mega 以道具表達，回退為基礎形態）
 */
export function findSpecies(roster, speciesName) {
  const nonMega = (roster || []).filter((p) => !(p.mega || p.isMega))
  // Showdown 寫法之外，也接受 Limitless 的性別短後綴（Basculegion-M）
  const extra = (p) => [apiNameToShowdownSpecies(p.apiName), genderShortSlug(p.apiName)]
  const name = String(speciesName || '').trim()
  // 超級花葉蒂由永恆之花進化，不是一般花葉蒂
  const base = /^Floette-Mega$/i.test(name) ? 'Floette-Eternal' : name.replace(/-Mega(?:-[XYZ])?$/i, '')
  return (
    findByName(nonMega, name, extra) ||
    findByName(nonMega, base, extra) ||
    findByName(nonMega, fallbackSpeciesName(name), extra)
  )
}
