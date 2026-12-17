/**
 * 從遊戲「選出畫面」截圖讀出對手的 6 隻寶可夢。全部在瀏覽器裡計算，不上傳圖片。
 *
 * 步驟：
 * 1. 找卡片：對手的 6 張卡是固定的深桃紅色，排成一直欄。統計每一欄、每一列有多少桃紅色像素，
 *    找出那條長條，再依卡片間距切成 6 張。
 * 2. 取圖示：每張卡左側約 6 成是寶可夢圖示（右側是屬性與性別標記）。把桃紅色底去掉、
 *    清掉雷射光之類的小雜點，裁到圖示的外框並縮成 N×N。
 * 3. 比對：和預先算好的遊戲內圖示特徵（public/data/champions-icon-features.json）逐一比較，
 *    分數 = 形狀重疊度（IoU）－ 顏色差。圖示庫的桃紅色像素也用同一條規則剔除，兩邊條件一致。
 *
 * 影像一律以 { width, height, data } 表示（data 是 RGBA，與 canvas 的 ImageData 相同）。
 */

/** 特徵圖的邊長 */
export const FEATURE_SIZE = 24

/** 卡片高度約為寬度的 0.385 倍；卡片間距約為卡片高度的 1.11 倍 */
const CARD_ASPECT = 0.385
const CARD_FILL = 0.9

/** 卡片底色（深桃紅）。找卡片用比較嚴格的版本，去背用比較寬鬆的版本 */
function isCardRed(r, g, b) {
  return r > 70 && g < 50 && r - g > 50 && b > 12 && b < r * 0.72
}
export function isCardBackground(r, g, b) {
  return r > 45 && r < 180 && g < 45 && b > 8 && b < r * 0.72
}
/** 疊在卡片上的桃紅色雷射光 */
function isLaser(r, g, b) {
  return r > 150 && r - g > 90 && b > 0.45 * r && b < r
}
/** 與卡片底色的 RGB 距離（三色差的總和）小於這個值就當作底色 */
const BG_DISTANCE = 70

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

/** 把間隔很小的區段併起來（雷射光會把一張卡切成兩段） */
function mergeRuns(runs, gap) {
  const out = []
  for (const run of runs) {
    const last = out[out.length - 1]
    if (last && run.start - last.end - 1 <= gap) last.end = run.end
    else out.push({ ...run })
  }
  return out
}

/**
 * 找出對手 6 張卡的位置。
 * @returns {{ left: number, top: number, width: number, height: number }[] | null}
 */
export function detectOpponentCards(image) {
  return detectCardColumn(image, { isCard: isCardRed, aspect: CARD_ASPECT, fill: CARD_FILL, side: 'right' })
}

/* 自己的卡（左側一直欄）：藍紫色底、淡紫色外框，圖示在卡片右側 */
const OWN_CARD_ASPECT = 0.21
const OWN_CARD_FILL = 0.85
function isOwnCard(r, g, b) {
  return b > 160 && b - r > 70 && b - g > 85 && r > 50 && g > 40
}
/** 去背用：卡片底色的漸層、外框與道具那條較深的底 */
function isOwnCardBackground(r, g, b) {
  return b > 110 && b - r > 55 && b - g > 65
}

/**
 * 找出自己 6 張卡的位置（選出畫面左側那一欄）。
 * @returns {{ left: number, top: number, width: number, height: number }[] | null}
 */
export function detectOwnCards(image) {
  const boxes = detectCardColumn(image, { isCard: isOwnCard, aspect: OWN_CARD_ASPECT, fill: OWN_CARD_FILL, side: 'left' })
  if (!boxes) return null
  // 圖示壓在卡片右側，那幾欄的底色比例不夠，上面找到的欄位會少掉右邊一截。
  // 每一列找最右邊的卡片底色（外框），取中位數當作卡片右緣。
  return boxes.map((box) => {
    const limit = Math.min(image.width - 1, box.left + Math.round(box.width * 1.6))
    const ends = []
    for (let y = box.top; y < box.top + box.height && y < image.height; y++) {
      for (let x = limit; x >= box.left + box.width - 1; x--) {
        const i = (y * image.width + x) * 4
        if (isOwnCard(image.data[i], image.data[i + 1], image.data[i + 2])) {
          ends.push(x)
          break
        }
      }
    }
    if (!ends.length) return box
    ends.sort((a, b) => a - b)
    const right = ends[ends.length >> 1]
    return { ...box, width: Math.max(box.width, right - box.left + 1) }
  })
}

function detectCardColumn(image, { isCard, aspect, fill, side }) {
  const CARD_ASPECT = aspect
  const CARD_FILL = fill
  const isCardRed = isCard
  const { width: W, height: H, data } = image
  const red = new Uint8Array(W * H)
  const colCount = new Int32Array(W)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      if (isCardRed(data[i], data[i + 1], data[i + 2])) {
        red[y * W + x] = 1
        colCount[x]++
      }
    }
  }

  // 卡片底色占整欄 3 成以上的連續欄位；有好幾段時取最長的（同長時對手取最右邊、自己取最左邊）
  const colRuns = mergeRuns(runsOf(colCount, (c) => c > 0.3 * H), Math.max(2, Math.round(H * 0.03)))
  if (!colRuns.length) return null
  const longest = Math.max(...colRuns.map((r) => r.end - r.start))
  const wide = colRuns.filter((r) => r.end - r.start >= 0.7 * longest)
  let band = side === 'left' ? wide[0] : wide.pop()

  const rowsIn = (b) => {
    const width = b.end - b.start + 1
    const rowCount = new Int32Array(H)
    for (let y = 0; y < H; y++) {
      let n = 0
      for (let x = b.start; x <= b.end; x++) n += red[y * W + x]
      rowCount[y] = n
    }
    const estimate = CARD_ASPECT * width
    return mergeRuns(runsOf(rowCount, (c) => c > 0.5 * width), Math.round(estimate * 0.06))
      .filter((r) => r.end - r.start + 1 >= 0.25 * estimate)
  }
  let rowRuns = rowsIn(band)
  if (rowRuns.length < 3) return null

  // 只看卡片那幾列再算一次欄位，切掉旁邊的雷射光或背景
  let rowTotal = 0
  const refined = new Int32Array(W)
  for (const run of rowRuns) {
    for (let y = run.start; y <= run.end; y++) {
      rowTotal++
      for (let x = Math.max(0, band.start - 20); x <= Math.min(W - 1, band.end + 20); x++) refined[x] += red[y * W + x]
    }
  }
  // 卡片左右邊緣在每一張卡都是底色；雷射光或背景只會占其中幾列
  const lo = Math.max(0, band.start - 20)
  const hi = Math.min(W - 1, band.end + 20)
  let left = -1
  let right = -1
  for (let x = lo; x <= hi; x++) {
    if (refined[x] <= 0.5 * rowTotal) continue
    if (left < 0) left = x
    right = x
  }
  if (left >= 0 && right - left > 20 && (left !== band.start || right !== band.end)) {
    band = { start: left, end: right }
    rowRuns = rowsIn(band)
    if (rowRuns.length < 3) return null
  }
  const x0 = band.start
  const bandWidth = band.end - band.start + 1
  if (bandWidth < 20) return null
  const cardEstimate = CARD_ASPECT * bandWidth

  const top = rowRuns[0].start
  const bottom = rowRuns[rowRuns.length - 1].end
  const pitch = (bottom - top) / (5 + CARD_FILL)
  // 6 張卡要大致符合卡片比例，否則多半不是選出畫面
  if (pitch < cardEstimate * 0.8 || pitch > cardEstimate * 1.6) return null
  const height = Math.round(pitch * CARD_FILL)
  return Array.from({ length: 6 }, (_, i) => ({
    left: x0,
    top: Math.round(top + i * pitch),
    width: bandWidth,
    height,
  }))
}

/* ═══ 圖示特徵 ═══ */

function crop(image, { left, top, width, height }) {
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.max(0, top + y))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.max(0, left + x))
      const s = (sy * image.width + sx) * 4
      out.set(image.data.subarray(s, s + 4), (y * width + x) * 4)
    }
  }
  return { width, height, data: out }
}

function erode(mask, w, h) {
  const out = new Uint8Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      out[i] = mask[i] & mask[i - 1] & mask[i + 1] & mask[i - w] & mask[i + w]
    }
  }
  return out
}

function dilate(mask, w, h) {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      out[i] = mask[i] | (x > 0 && mask[i - 1]) | (x < w - 1 && mask[i + 1]) |
        (y > 0 && mask[i - w]) | (y < h - 1 && mask[i + w])
    }
  }
  return out
}

/** 去掉細線與小雜點：開運算後只留下夠大的區塊 */
export function cleanMask(mask, w, h, iterations = 2) {
  let m = mask
  for (let k = 0; k < iterations; k++) m = erode(m, w, h)
  for (let k = 0; k < iterations; k++) m = dilate(m, w, h)
  const labels = new Int32Array(w * h)
  const sizes = [0]
  const stack = []
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || labels[i]) continue
    const id = sizes.length
    let size = 0
    labels[i] = id
    stack.push(i)
    while (stack.length) {
      const p = stack.pop()
      size++
      const x = p % w
      for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) {
        if (q >= 0 && q < w * h && m[q] && !labels[q]) {
          labels[q] = id
          stack.push(q)
        }
      }
    }
    sizes.push(size)
  }
  const biggest = Math.max(0, ...sizes)
  const out = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = labels[i] && sizes[labels[i]] >= 0.15 * biggest ? 1 : 0
  return out
}

/**
 * 依遮罩裁出外框，保持比例縮放並置中到 N×N。
 * @returns {{ rgb: Float32Array, mask: Uint8Array } | null}
 */
export function normalizeSprite(image, mask, size = FEATURE_SIZE) {
  const { width: w, height: h, data } = image
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  const bw = x1 - x0 + 1
  const bh = y1 - y0 + 1
  const scale = size / Math.max(bw, bh)
  const nw = Math.max(1, Math.round(bw * scale))
  const nh = Math.max(1, Math.round(bh * scale))
  const ox = Math.floor((size - nw) / 2)
  const oy = Math.floor((size - nh) / 2)
  const rgb = new Float32Array(size * size * 3)
  const out = new Uint8Array(size * size)
  for (let ty = 0; ty < nh; ty++) {
    const sy0 = y0 + Math.floor((ty * bh) / nh)
    const sy1 = Math.max(sy0 + 1, y0 + Math.floor(((ty + 1) * bh) / nh))
    for (let tx = 0; tx < nw; tx++) {
      const sx0 = x0 + Math.floor((tx * bw) / nw)
      const sx1 = Math.max(sx0 + 1, x0 + Math.floor(((tx + 1) * bw) / nw))
      let n = 0, on = 0, r = 0, g = 0, b = 0
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          n++
          const i = sy * w + sx
          if (!mask[i]) continue
          on++
          r += data[i * 4]
          g += data[i * 4 + 1]
          b += data[i * 4 + 2]
        }
      }
      const t = (oy + ty) * size + ox + tx
      if (on * 2 >= n) {
        out[t] = 1
        rgb[t * 3] = r / on
        rgb[t * 3 + 1] = g / on
        rgb[t * 3 + 2] = b / on
      }
    }
  }
  return { rgb, mask: out }
}

/** 卡片 → 圖示特徵 */
export function cardFeature(image, box, size = FEATURE_SIZE) {
  const sprite = crop(image, {
    left: box.left + Math.round(box.width * 0.04),
    top: box.top + Math.round(box.height * 0.03),
    width: Math.round(box.width * 0.58),
    height: Math.round(box.height * 0.94),
  })
  const { width: w, height: h, data } = sprite
  // 用外框一圈的像素估這張卡的底色（取中位數，避開壓在邊上的雷射光或圖示）
  const border = [[], [], []]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x > 2 && x < w - 3 && y > 2 && y < h - 3) continue
      const i = (y * w + x) * 4
      if (!isCardBackground(data[i], data[i + 1], data[i + 2])) continue
      for (let c = 0; c < 3; c++) border[c].push(data[i + c])
    }
  }
  const median = (list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : 0)
  const bg = border.map(median)
  // 兩種去背：
  // near：只去掉接近這張卡底色的像素，圖示本身的紅色會留下（解析度低時比較穩）
  // red：所有桃紅色都去掉，圖示庫也同樣處理（圖示本身就是紅色系時比較穩）
  const near = new Uint8Array(w * h)
  const red = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    const laser = isLaser(r, g, b)
    const dist = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2])
    near[i] = dist < BG_DISTANCE || laser ? 0 : 1
    red[i] = laser || isCardBackground(r, g, b) ? 0 : 1
  }
  // 雜點的粗細和截圖解析度成正比，卡片高約 127px 時用 2 次開運算
  const iterations = Math.max(1, Math.round(box.height / 64))
  const a = normalizeSprite(sprite, cleanMask(near, w, h, iterations), size)
  const b = normalizeSprite(sprite, cleanMask(red, w, h, iterations), size)
  return a && b ? { near: a, red: b } : null
}

/** 自己的卡 → 圖示特徵。圖示在卡片右端、約一個卡片高的正方形裡；去掉藍紫色底與外框 */
export function ownCardFeature(image, box, size = FEATURE_SIZE) {
  const h = box.height
  const right = box.left + box.width
  const sprite = crop(image, {
    left: right - Math.round(h * 1.0),
    top: box.top + Math.round(h * 0.04),
    width: Math.round(h * 0.97),
    height: Math.round(h * 0.92),
  })
  const { width: w, height: sh, data } = sprite
  const mask = new Uint8Array(w * sh)
  for (let i = 0; i < w * sh; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    mask[i] = isOwnCardBackground(r, g, b) || isLaser(r, g, b) ? 0 : 1
  }
  const iterations = Math.max(1, Math.round(h / 64))
  return normalizeSprite(sprite, cleanMask(mask, w, sh, iterations), size)
}

/** 圖示庫的圖（透明背景 RGBA）→ 特徵，同樣分成 near／red 兩種 */
export function iconFeature(icon, size = FEATURE_SIZE) {
  const { width: w, height: h, data } = icon
  const near = new Uint8Array(w * h)
  const red = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const opaque = data[i * 4 + 3] > 128
    near[i] = opaque ? 1 : 0
    red[i] = opaque && !isCardBackground(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) && !isLaser(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) ? 1 : 0
  }
  const a = normalizeSprite(icon, cleanMask(near, w, h), size)
  const b = normalizeSprite(icon, cleanMask(red, w, h), size)
  return a && b ? { near: a, red: b } : null
}

/* ═══ 屬性標記 ═══ */

// 官方屬性圖示的主色（WikiDex 的 Pokémon HOME 3.0 / 傳說 Z-A 圖示取中位數，
// 和 Champions 截圖實測的 16 種屬性誤差都在 20 以內）。
const TYPE_COLORS = {
  normal: [159, 161, 159], fire: [230, 40, 41], water: [41, 128, 239], grass: [63, 161, 41],
  electric: [250, 192, 0], ice: [63, 216, 255], fighting: [255, 128, 0], poison: [145, 65, 203],
  ground: [145, 81, 33], flying: [129, 185, 239], psychic: [239, 65, 121], bug: [145, 161, 25],
  rock: [175, 169, 129], ghost: [112, 65, 112], dragon: [80, 96, 225], dark: [80, 65, 63],
  steel: [96, 161, 184], fairy: [239, 112, 239],
}
const TYPE_DISTANCE = 60

/**
 * 卡片右上角最多兩個屬性標記（只有一個屬性時放在右邊那格）。
 * 每格取非白色像素的中位數顏色，對照屬性色表。
 * @returns {string[]} 讀到的屬性（英文小寫），讀不到時為空陣列
 */
export function readCardTypes(image, box) {
  const size = Math.round(box.width * 0.15)
  const types = []
  for (const cx of [0.71, 0.89]) {
    const x0 = Math.round(box.left + box.width * cx - size / 2)
    const y0 = Math.round(box.top + box.height * 0.32 - size / 2)
    const channels = [[], [], []]
    for (let y = y0 + 2; y < y0 + size - 2; y++) {
      for (let x = x0 + 2; x < x0 + size - 2; x++) {
        if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue
        const i = (y * image.width + x) * 4
        const r = image.data[i], g = image.data[i + 1], b = image.data[i + 2]
        if (Math.min(r, g, b) > 200) continue
        channels[0].push(r)
        channels[1].push(g)
        channels[2].push(b)
      }
    }
    if (!channels[0].length) continue
    const color = channels.map((list) => list.sort((a, b) => a - b)[list.length >> 1])
    let best = null
    let bestDist = Infinity
    for (const [type, ref] of Object.entries(TYPE_COLORS)) {
      const dist = Math.abs(color[0] - ref[0]) + Math.abs(color[1] - ref[1]) + Math.abs(color[2] - ref[2])
      if (dist < bestDist) {
        bestDist = dist
        best = type
      }
    }
    if (bestDist < TYPE_DISTANCE) types.push(best)
  }
  return types
}

/** 屬性加減分：完全相同加分、有讀到卻對不上扣分（讀錯一格時只扣一點） */
function typeBonus(cardTypes, candidateTypes) {
  if (!cardTypes.length || !candidateTypes?.length) return 0
  const same = cardTypes.length === candidateTypes.length && cardTypes.every((t) => candidateTypes.includes(t))
  if (same) return 0.15
  const overlap = cardTypes.filter((t) => candidateTypes.includes(t)).length
  return overlap ? -0.1 : -0.3
}

export function similarity(a, b) {
  let inter = 0, union = 0, diff = 0
  for (let i = 0; i < a.mask.length; i++) {
    const ma = a.mask[i], mb = b.mask[i]
    if (ma | mb) union++
    if (ma & mb) {
      inter++
      diff += Math.abs(a.rgb[i * 3] - b.rgb[i * 3]) + Math.abs(a.rgb[i * 3 + 1] - b.rgb[i * 3 + 1]) +
        Math.abs(a.rgb[i * 3 + 2] - b.rgb[i * 3 + 2])
    }
  }
  if (!inter) return -1
  return inter / union - 1.5 * (diff / inter / 3 / 255)
}

/**
 * 從選出畫面讀出自己的 6 隻（左側那一欄）。自己的卡沒有屬性標記，只比對圖示形狀與顏色。
 * @returns {{ boxes: object[], picks: { id: string|null, score: number, confident: boolean, candidates: object[] }[] } | null}
 */
export function recognizeOwnTeam(image, library, { allowedIds = null } = {}) {
  const boxes = detectOwnCards(image)
  if (!boxes) return null
  const refs = allowedIds ? library.filter((x) => allowedIds.has(x.id)) : library
  const picks = boxes.map((box) => {
    const feature = ownCardFeature(image, box)
    if (!feature) return { id: null, score: 0, confident: false, candidates: [] }
    const best = new Map()
    for (const ref of refs) {
      const score = similarity(feature, ref.feature.near)
      if (!best.has(ref.id) || best.get(ref.id) < score) best.set(ref.id, score)
    }
    const candidates = [...best].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score).slice(0, 5)
    const [top, second] = candidates
    const score = top?.score ?? 0
    const confident = score >= 0.45 && score - (second?.score ?? -1) >= 0.1
    return { id: top && score >= MIN_SCORE ? top.id : null, score, confident, candidates }
  })
  return { boxes, picks }
}

/* ═══ 特徵檔的編碼（建置腳本產生、瀏覽器讀取） ═══ */

function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

function fromBase64(text) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(text, 'base64'))
  const s = atob(text)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** 遮罩外的像素不存顏色，只存遮罩內的 RGB */
export function encodeFeature(feature) {
  const n = feature.mask.length
  const bits = new Uint8Array(Math.ceil(n / 8))
  const colors = []
  for (let i = 0; i < n; i++) {
    if (!feature.mask[i]) continue
    bits[i >> 3] |= 1 << (i & 7)
    colors.push(Math.round(feature.rgb[i * 3]), Math.round(feature.rgb[i * 3 + 1]), Math.round(feature.rgb[i * 3 + 2]))
  }
  return toBase64(bits) + '.' + toBase64(Uint8Array.from(colors))
}

export function decodeFeature(text, size = FEATURE_SIZE) {
  const [maskPart, colorPart] = text.split('.')
  const bits = fromBase64(maskPart)
  const colors = fromBase64(colorPart)
  const n = size * size
  const mask = new Uint8Array(n)
  const rgb = new Float32Array(n * 3)
  let c = 0
  for (let i = 0; i < n; i++) {
    if (!(bits[i >> 3] & (1 << (i & 7)))) continue
    mask[i] = 1
    rgb[i * 3] = colors[c++]
    rgb[i * 3 + 1] = colors[c++]
    rgb[i * 3 + 2] = colors[c++]
  }
  return { mask, rgb }
}

/* ═══ 主流程 ═══ */

/** 分數低於這個值就當作認不出來，留給使用者手動選（實測正確的最低約 0.29，錯誤的最高約 0.2 以下） */
export const MIN_SCORE = 0.2

/**
 * @param image 截圖（RGBA）
 * @param library 解碼後的圖示庫 [{ id, feature }]
 * @param {{ allowedIds?: Set<string>, typesOf?: (id: string) => string[] | null }} options
 *   allowedIds：只在這些寶可夢中比對（例如目前賽季可用的名單）
 *   typesOf：查某隻寶可夢的屬性（英文小寫），用來和卡片上的屬性標記交叉確認
 * @returns {{ boxes: object[], picks: { id: string|null, score: number, candidates: { id: string, score: number }[] }[] } | null}
 */
export function recognizeOpponentTeam(image, library, { allowedIds = null, typesOf = null } = {}) {
  const boxes = detectOpponentCards(image)
  if (!boxes) return null
  const refs = allowedIds ? library.filter((x) => allowedIds.has(x.id)) : library
  const picks = boxes.map((box) => {
    const feature = cardFeature(image, box)
    const types = readCardTypes(image, box)
    if (!feature) return { id: null, score: 0, confident: false, types, candidates: [] }
    const best = new Map()
    for (const ref of refs) {
      const score = Math.max(similarity(feature.near, ref.feature.near), similarity(feature.red, ref.feature.red)) +
        (typesOf ? typeBonus(types, typesOf(ref.id)) : 0)
      if (!best.has(ref.id) || best.get(ref.id) < score) best.set(ref.id, score)
    }
    const candidates = [...best].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score).slice(0, 5)
    const [top, second] = candidates
    const score = top?.score ?? 0
    // 分數夠高且明顯領先第二名才算有把握；沒把握的格子在畫面上提醒使用者確認
    const confident = score >= 0.45 && score - (second?.score ?? -1) >= 0.1
    return { id: top && score >= MIN_SCORE ? top.id : null, score, confident, types, candidates }
  })
  return { boxes, picks }
}
