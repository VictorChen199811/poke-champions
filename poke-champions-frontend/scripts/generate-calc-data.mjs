/**
 * 由 Smogon 傷害計算機（@smogon/calc）的冠軍賽資料產生傷害計算用的靜態表：
 *   src/data/moveFlags.js     招式旗標與連續攻擊次數
 *   src/data/speciesWeights.js 寶可夢體重（打草結、重磅衝撞等招式用）
 *
 * 使用方式（@smogon/calc 不列入相依套件，暫時安裝即可）：
 *   npm i --no-save @smogon/calc
 *   node scripts/generate-calc-data.mjs
 */
import { createRequire } from 'module'
import { writeFileSync } from 'fs'
import { fileURLToPath } from 'url'
const require = createRequire(import.meta.url)
let S
try { S = require('@smogon/calc') } catch {
  console.error('找不到 @smogon/calc，請先執行：npm i --no-save @smogon/calc')
  process.exit(1)
}
const gen = S.Generations.get(0)
const slugOf = (name) => name.toLowerCase().replace(/['.]/g, '').replace(/ /g, '-')
const out = (rel, body) => {
  const file = fileURLToPath(new URL(rel, import.meta.url))
  writeFileSync(file, body)
  console.log('已寫入', file)
}

/* ── 招式旗標 ── */
const FLAG_DOC = [
  ['c', '接觸類（硬爪、毛茸茸）'],
  ['s', '有追加效果（強行）'],
  ['p', '全體技（雙打命中 2 個以上目標時 ×0.75）'],
  ['P', '拳類（鐵拳）'],
  ['b', '啃咬類（強壯之顎）'],
  ['l', '切斬類（鋒銳）'],
  ['u', '波動類（超級發射器）'],
  ['S', '聲音類（龐克搖滾、隔音）'],
  ['B', '球彈類（防彈）'],
  ['r', '有反作用力或撞牆傷害（捨身）'],
  ['k', '必定擊中要害'],
  ['q', '先制招式（精神場地、女王的威嚴）'],
  ['i', '無視對手的防禦能力等級'],
]
const flags = []
const hits = []
const drops = []
for (const m of gen.moves) {
  if (m.category === 'Status' || m.name === '(No Move)') continue
  let f = ''
  if (m.flags?.contact) f += 'c'
  if (m.secondaries || m.name === 'Electro Shot') f += 's'
  if (['allAdjacent', 'allAdjacentFoes'].includes(m.target)) f += 'p'
  if (m.flags?.punch) f += 'P'
  if (m.flags?.bite) f += 'b'
  if (m.flags?.slicing) f += 'l'
  if (m.flags?.pulse) f += 'u'
  if (m.flags?.sound) f += 'S'
  if (m.flags?.bullet) f += 'B'
  if (m.recoil || m.hasCrashDamage) f += 'r'
  if (m.willCrit) f += 'k'
  if (m.priority > 0) f += 'q'
  if (m.ignoreDefensive) f += 'i'
  flags.push([slugOf(m.name), f])
  if (m.multihit) hits.push([slugOf(m.name), m.multihit])
  const dropsStats = new S.Move(gen, m.name).dropsStats
  if (dropsStats) drops.push([slugOf(m.name), dropsStats])
}
flags.sort((a, b) => (a[0] < b[0] ? -1 : 1))
hits.sort((a, b) => (a[0] < b[0] ? -1 : 1))
drops.sort((a, b) => (a[0] < b[0] ? -1 : 1))
out('../src/data/moveFlags.js', `/**
 * 攻擊招式的旗標（後端招式資料沒有這些欄位）。
 * 取自 Smogon 傷害計算機（@smogon/calc）的冠軍賽招式資料：
${FLAG_DOC.map(([k, v]) => ` *   ${k} = ${v}`).join('\n')}
 * 不在表內的招式代表資料未收錄，頁面會改由使用者確認。
 * 重新產生：node scripts/generate-calc-data.mjs
 */
export const MOVE_FLAGS = {
${flags.map(([k, f]) => `  '${k}': '${f}',`).join('\n')}
}

/** 連續攻擊招式的命中次數：數字為固定次數，[最少, 最多] 為隨機次數 */
export const MOVE_HITS = {
${hits.map(([k, h]) => `  '${k}': ${JSON.stringify(h).replace(/,/g, ', ')},`).join('\n')}
}

/**
 * 使用後降低自己攻擊（物理）或特攻（特殊）的招式與降低的等級。
 * 親子愛的第二擊會用降低後的能力等級計算。
 */
export const MOVE_SELF_DROPS = {
${drops.map(([k, n]) => `  '${k}': ${n},`).join('\n')}
}

/** 招式是否收錄在旗標表內 */
export function hasMoveFlags(slug) {
  return Object.prototype.hasOwnProperty.call(MOVE_FLAGS, slug)
}
export function moveFlagsOf(slug) {
  return hasMoveFlags(slug) ? MOVE_FLAGS[slug] : ''
}
export function isContactMove(slug) {
  return moveFlagsOf(slug).includes('c')
}
export function hasSecondaryEffect(slug) {
  return moveFlagsOf(slug).includes('s')
}
export function isSpreadMove(slug) {
  return moveFlagsOf(slug).includes('p')
}
`)

/* ── 體重 ── */
const weights = [...gen.species].map((s) => [S.toID(s.name), s.weightkg]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
out('../src/data/speciesWeights.js', `/**
 * 寶可夢體重（公斤），key 為去掉符號的小寫英文名（例：garchompmega）。
 * 取自 Smogon 傷害計算機（@smogon/calc）的冠軍賽資料。
 * 重新產生：node scripts/generate-calc-data.mjs
 */
export const SPECIES_WEIGHTS = {
${weights.map(([k, w]) => `  ${k}: ${w},`).join('\n')}
}

/**
 * 依 apiName（例：garchomp-mega、rotom-wash、tauros-paldea-combat-breed）查體重。
 * 先比對完整名稱，再逐段去掉結尾的型態後綴。
 * @returns {number | null}
 */
export function speciesWeight(apiName) {
  const parts = String(apiName || '').toLowerCase().split('-').filter(Boolean)
  while (parts.length) {
    const w = SPECIES_WEIGHTS[parts.join('').replace(/[^a-z0-9]/g, '')]
    if (w != null) return w
    parts.pop()
  }
  return null
}
`)
