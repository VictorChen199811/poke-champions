/**
 * 遊戲內「隊伍」畫面（能力／ステータス 兩個分頁）的截圖解析。全部在瀏覽器裡計算，不上傳圖片。
 *
 * 畫面是 2 欄 × 3 列、共 6 張藍紫色卡片：
 * - 能力分頁：暱稱、特性、道具（左半），4 招（右半）
 * - 能力值分頁：HP／攻擊／防禦（左半）、特攻／特防／速度（右半），每項是「實際數值 ─ 能力點」
 *
 * 這個檔案只做影像幾何與比對（純函式、可在 Node 測試）；文字辨識（OCR）由呼叫端注入。
 * 影像一律以 { width, height, data } 表示（data 是 RGBA，與 canvas 的 ImageData 相同）。
 */
import { cleanMask, normalizeSprite, similarity } from './screenshotTeam'

/** 卡片頂端的淡紫色也要計入高度，否則所有相對於卡片的 OCR 欄位都會偏移。 */
function isCardPurple(r, g, b) {
  return b > 160 && b - r > 32 && b - g > 40 && r > 90 && r < 200
}

/** 白色文字：卡片上的字是白色，底是藍紫色 */
function isWhiteText(r, g, b) {
  return r > 185 && g > 175 && b > 195
}

/** 能力值分頁頁籤的黃綠色（選中的那一頁） */
function isLimeTab(r, g, b) {
  return r > 150 && g > 200 && b < 110 && g - b > 110
}

function runsOf(values, test) {
  const runs = []
  let start = -1
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && test(values[i], i)
    if (on && start < 0) start = i
    if (!on && start >= 0) {
      runs.push({ start, end: i - 1 })
      start = -1
    }
  }
  return runs
}

/**
 * 找 6 張卡片，並判斷是哪一個分頁。
 * @returns {{ cards: {left:number, top:number, width:number, height:number}[], screen: 'ability'|'status'|null } | null}
 */
export function detectTeamCards(image) {
  const { width: W, height: H, data } = image
  const purple = new Uint8Array(W * H)
  const colCount = new Int32Array(W)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      if (isCardPurple(data[i], data[i + 1], data[i + 2])) {
        purple[y * W + x] = 1
        colCount[x]++
      }
    }
  }
  // 兩欄卡片：底色占整欄 15% 以上、寬度夠的連續欄位，取最寬的兩段
  const colRuns = runsOf(colCount, (c) => c > 0.15 * H)
    .filter((r) => r.end - r.start + 1 > W * 0.12)
    .sort((a, b) => (b.end - b.start) - (a.end - a.start))
    .slice(0, 2)
    .sort((a, b) => a.start - b.start)
  if (colRuns.length !== 2) return null

  const rowsOf = (band) => {
    const width = band.end - band.start + 1
    const counts = new Int32Array(H)
    for (let y = 0; y < H; y++) {
      let n = 0
      for (let x = band.start; x <= band.end; x++) n += purple[y * W + x]
      counts[y] = n
    }
    const runs = runsOf(counts, (c) => c > 0.4 * width).filter((r) => r.end - r.start > 4)
    const tallest = Math.max(0, ...runs.map((r) => r.end - r.start + 1))
    // 標題列（隊伍名稱）比卡片矮很多，排除
    return runs.filter((r) => r.end - r.start + 1 >= 0.6 * tallest)
  }
  const rowsA = rowsOf(colRuns[0])
  const rowsB = rowsOf(colRuns[1])
  if (rowsA.length < 3 || rowsB.length < 3) return null
  const rows = rowsA.slice(-3)
  const cards = []
  for (const row of rows) {
    for (const band of colRuns) {
      cards.push({ left: band.start, top: row.start, width: band.end - band.start + 1, height: row.end - row.start + 1 })
    }
  }
  const h0 = cards[0].height
  const w0 = cards[0].width
  // 卡片寬約為高的 4 倍，6 張大小要一致
  if (w0 / h0 < 2.5 || w0 / h0 > 6) return null
  if (cards.some((c) => Math.abs(c.height - h0) > h0 * 0.2 || Math.abs(c.width - w0) > w0 * 0.1)) return null
  return { cards, screen: detectScreen(image, cards) }
}

/** 黃綠色頁籤在卡片中線左邊 → 能力分頁；右邊 → 能力值分頁 */
function detectScreen(image, cards) {
  const { width: W, data } = image
  const top = Math.max(0, cards[0].top - Math.round(cards[0].height * 0.9))
  const bottom = cards[0].top
  const mid = (cards[0].left + cards[1].left + cards[1].width) / 2
  let left = 0
  let right = 0
  for (let y = top; y < bottom; y++) {
    for (let x = cards[0].left; x < cards[1].left + cards[1].width; x++) {
      const i = (y * W + x) * 4
      if (!isLimeTab(data[i], data[i + 1], data[i + 2])) continue
      if (x < mid) left++
      else right++
    }
  }
  if (left + right < 50) return null
  return left > right ? 'ability' : 'status'
}

/* ═══ 要讀字的區塊（相對卡片的比例，依實際截圖量測） ═══ */

const ABILITY_FIELDS = {
  ability: [0.11, 0.30, 0.50, 0.48],
  item: [0.11, 0.53, 0.50, 0.72],
  move1: [0.66, 0.05, 0.95, 0.245],
  move2: [0.66, 0.285, 0.95, 0.485],
  move3: [0.66, 0.52, 0.95, 0.72],
  move4: [0.66, 0.755, 0.95, 0.955],
}

export const STAT_ORDER = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
const STAT_ROWS = [0.367, 0.6, 0.837]
const STAT_COLS = {
  left: { value: [0.28, 0.37], points: [0.42, 0.49] },
  right: { value: [0.765, 0.845], points: [0.885, 0.96] },
}

function statFields() {
  const out = {}
  STAT_ORDER.forEach((key, i) => {
    const col = i < 3 ? STAT_COLS.left : STAT_COLS.right
    const yc = STAT_ROWS[i % 3]
    out[`${key}Value`] = [col.value[0], yc - 0.095, col.value[1], yc + 0.095]
    out[`${key}Points`] = [col.points[0], yc - 0.095, col.points[1], yc + 0.095]
  })
  return out
}
const STATUS_FIELDS = statFields()

/**
 * 裁出一塊並轉成「白底黑字」，放大到約 targetHeight 像素高（雙線性取樣，小圖也讀得到），給 OCR 用。
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function binarizeCrop(image, card, [x0, y0, x1, y1], targetHeight = 64) {
  const left = card.left + x0 * card.width
  const top = card.top + y0 * card.height
  const w = Math.max(1, (x1 - x0) * card.width)
  const h = Math.max(1, (y1 - y0) * card.height)
  const scale = Math.max(1, targetHeight / h)
  const W = Math.max(1, Math.round(w * scale))
  const H = Math.max(1, Math.round(h * scale))
  const out = new Uint8ClampedArray(W * H * 4)
  const px = (x, y, c) => image.data[(y * image.width + x) * 4 + c]
  for (let y = 0; y < H; y++) {
    const fy = Math.min(image.height - 1, Math.max(0, top + (y + 0.5) / scale - 0.5))
    const y0i = Math.floor(fy)
    const y1i = Math.min(image.height - 1, y0i + 1)
    const ty = fy - y0i
    for (let x = 0; x < W; x++) {
      const fx = Math.min(image.width - 1, Math.max(0, left + (x + 0.5) / scale - 0.5))
      const x0i = Math.floor(fx)
      const x1i = Math.min(image.width - 1, x0i + 1)
      const tx = fx - x0i
      const rgb = [0, 1, 2].map((c) =>
        (px(x0i, y0i, c) * (1 - tx) + px(x1i, y0i, c) * tx) * (1 - ty) +
        (px(x0i, y1i, c) * (1 - tx) + px(x1i, y1i, c) * tx) * ty)
      const v = isWhiteText(rgb[0], rgb[1], rgb[2]) ? 0 : 255
      const d = (y * W + x) * 4
      out[d] = out[d + 1] = out[d + 2] = v
      out[d + 3] = 255
    }
  }
  return { width: W, height: H, data: out }
}

/** 某一分頁、某一張卡要讀的所有區塊 */
export function fieldCrops(image, card, screen) {
  const fields = screen === 'status' ? STATUS_FIELDS : ABILITY_FIELDS
  const target = screen === 'status' ? 96 : 64
  return Object.fromEntries(Object.entries(fields).map(([name, box]) => [name, binarizeCrop(image, card, box, target)]))
}

/* ═══ 寶可夢圖示（卡片左上角，一半壓在卡片外） ═══ */

/** 卡片外的米黃色背景、卡片本身的藍紫色（含較淡的外框） */
function isScreenBackground(r, g, b) {
  return (r > 200 && g > 185 && b < 245 && r >= b - 12) || (b - r > 35 && b - g > 45 && b > 140 && r < 200)
}

/**
 * 從邊緣往內灌水，只去掉和外框相連的背景色，圖示內部的淺色（例如白色身體）會留下。
 */
export function teamCardIconFeature(image, card) {
  const left = card.left - Math.round(card.width * 0.012)
  const top = card.top - Math.round(card.height * 0.16)
  const w = Math.round(card.width * 0.13)
  const h = Math.round(card.height * 0.45)
  const data = new Uint8ClampedArray(w * h * 4)
  const bg = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(image.width - 1, Math.max(0, left + x))
      const sy = Math.min(image.height - 1, Math.max(0, top + y))
      const s = (sy * image.width + sx) * 4
      const d = (y * w + x) * 4
      for (let c = 0; c < 4; c++) data[d + c] = image.data[s + c]
      bg[y * w + x] = isScreenBackground(image.data[s], image.data[s + 1], image.data[s + 2]) ? 1 : 0
    }
  }
  const reached = new Uint8Array(w * h)
  const stack = []
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1)
  while (stack.length) {
    const p = stack.pop()
    if (reached[p] || !bg[p]) continue
    reached[p] = 1
    const x = p % w
    if (x > 0) stack.push(p - 1)
    if (x < w - 1) stack.push(p + 1)
    if (p >= w) stack.push(p - w)
    if (p < w * (h - 1)) stack.push(p + w)
  }
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) mask[i] = reached[i] ? 0 : 1
  return normalizeSprite({ width: w, height: h, data }, cleanMask(mask, w, h, 1))
}

/** 圖示相似度：{ apiName → 分數 }，只算 allowedIds 裡的 */
export function iconScores(feature, library, allowedIds = null) {
  const out = new Map()
  if (!feature) return out
  for (const ref of library) {
    if (allowedIds && !allowedIds.has(ref.id)) continue
    const score = similarity(feature, ref.feature.near)
    if (!out.has(ref.id) || out.get(ref.id) < score) out.set(ref.id, score)
  }
  return out
}

/* ═══ 文字比對 ═══ */

/** 比對用的正規化：全半形、平假名→片假名、大小寫、去掉空白與符號 */
export function normalizeText(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .toLowerCase()
    .replace(/[\s・·\-_.,'’"`|()（）[\]{}<>「」『』:;!?！？。、~〜=+*/\\]/g, '')
}

function levenshtein(a, b) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/** 0～1，1 表示完全相同 */
export function textSimilarity(a, b) {
  const x = normalizeText(a)
  const y = normalizeText(b)
  if (!x || !y) return 0
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length)
}

function namesOf(entry) {
  return [entry?.japaneseName, entry?.chineseName, entry?.displayName, entry?.name].filter(Boolean)
}

/** 在候選清單裡找最像 OCR 文字的一個；太不像就回傳 null */
export function bestTextMatch(text, candidates, minScore = 0.45) {
  let best = null
  let bestScore = 0
  for (const entry of candidates || []) {
    for (const name of namesOf(entry)) {
      const score = textSimilarity(text, name)
      if (score > bestScore) {
        bestScore = score
        best = entry
      }
    }
  }
  return bestScore >= minScore ? { entry: best, score: bestScore } : null
}

/** 4 招一起比對：分數高的先選，同一招不重複 */
export function matchMoves(texts, learnable, minScore = 0.45) {
  const pairs = []
  texts.forEach((text, slot) => {
    for (const move of learnable || []) {
      let score = 0
      for (const name of namesOf(move)) score = Math.max(score, textSimilarity(text, name))
      if (score >= minScore) pairs.push({ slot, move, score })
    }
  })
  pairs.sort((a, b) => b.score - a.score)
  const out = texts.map(() => null)
  const used = new Set()
  for (const p of pairs) {
    if (out[p.slot] || used.has(p.move.name)) continue
    out[p.slot] = p.move
    used.add(p.move.name)
  }
  return out
}

/* ═══ 能力值：反推種族與性格 ═══ */

/** OCR 讀到的數字字串 → 整數；空白當作 null。多讀一位（被數值條干擾）時另外列出少一位的候選 */
export function parseNumber(text) {
  const digits = String(text || '').replace(/\D/g, '')
  if (!digits) return null
  return Number(digits)
}

function numberVariants(value) {
  if (value == null) return []
  const s = String(value)
  const out = [value]
  if (s.length >= 3) {
    for (let i = 0; i < s.length; i++) out.push(Number(s.slice(0, i) + s.slice(i + 1)))
  }
  return [...new Set(out)]
}

const MULTS = [1, 1.1, 0.9]

function statValue(key, base, points, mult) {
  if (key === 'hp') return base + 75 + points
  return Math.floor((base + 20 + points) * mult)
}

/**
 * 某一隻的某一項能力，找出符合讀到數值的（能力點, 倍率）。優先採用 OCR 讀到的能力點。
 * @returns {{ points: number, mult: number } | null}
 */
function solveStat(key, base, read) {
  const values = numberVariants(read.value)
  const mults = key === 'hp' ? [1] : MULTS
  let fallback = null
  for (const value of values) {
    for (const mult of mults) {
      if (read.points != null && read.points <= 32 && statValue(key, base, read.points, mult) === value) {
        return { points: read.points, mult, exact: true }
      }
    }
    if (!fallback) {
      for (const mult of mults) {
        for (let p = 0; p <= 32; p++) {
          if (statValue(key, base, p, mult) === value) {
            fallback = { points: p, mult, exact: false }
            break
          }
        }
        if (fallback) break
      }
    }
  }
  return fallback
}

/**
 * 用 6 項能力值找出是哪一隻：每項都能用合理的能力點／性格算出來的才算符合。
 * @param reads { hp: { value, points }, attack: ..., ... }
 * @param roster 寶可夢清單（要有 hp/attack/defense/specialAttack/specialDefense/speed 種族值）
 * @returns {{ pokemon: object, score: number, solved: object }[]} 依分數排序
 */
export function rankSpeciesByStats(reads, roster) {
  const out = []
  for (const p of roster || []) {
    let score = 0
    const solved = {}
    let ups = 0
    let downs = 0
    for (const key of STAT_ORDER) {
      const read = reads[key]
      const base = Number(p[key])
      if (!read || read.value == null || !Number.isFinite(base)) continue
      const s = solveStat(key, base, read)
      if (!s) continue
      solved[key] = s
      score += s.exact ? 1 : 0.6
      if (s.mult > 1) ups++
      if (s.mult < 1) downs++
    }
    if (ups > 1 || downs > 1) score -= 1
    const total = Object.values(solved).reduce((n, s) => n + s.points, 0)
    if (total > 66) score -= 1
    if (score > 0) out.push({ pokemon: p, score, solved })
  }
  return out.sort((a, b) => b.score - a.score)
}

const NATURE_TABLE = {
  attack: { defense: 'lonely', specialAttack: 'adamant', specialDefense: 'naughty', speed: 'brave' },
  defense: { attack: 'bold', specialAttack: 'impish', specialDefense: 'lax', speed: 'relaxed' },
  specialAttack: { attack: 'modest', defense: 'mild', specialDefense: 'rash', speed: 'quiet' },
  specialDefense: { attack: 'calm', defense: 'gentle', specialAttack: 'careful', speed: 'sassy' },
  speed: { attack: 'timid', defense: 'hasty', specialAttack: 'jolly', specialDefense: 'naive' },
}

/** 由各項的倍率推出性格；沒有升降就是認真 */
export function natureFromSolved(solved) {
  const up = STAT_ORDER.find((k) => solved[k]?.mult > 1)
  const down = STAT_ORDER.find((k) => solved[k]?.mult < 1)
  if (up && down) return NATURE_TABLE[up]?.[down] || 'serious'
  return 'serious'
}

export function pointsFromSolved(solved) {
  return Object.fromEntries(STAT_ORDER.map((k) => [k, Math.min(32, Math.max(0, solved[k]?.points ?? 0))]))
}
