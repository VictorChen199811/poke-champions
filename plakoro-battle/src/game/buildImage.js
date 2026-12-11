// 構築分享圖：把一組構築畫成一張直式圖片（站名、QR code、寶可夢、4 張招式卡、每顆能量骰的六個面）。
// 直接用 canvas 畫，不經過 DOM 截圖，手機 Safari 也能穩定輸出。
// 這裡只負責排版與繪製；要顯示的文字都由呼叫端依目前語言準備好傳進來。
import qrcode from 'qrcode-generator'
import { tokenize } from './faq.js'
import { energyTile, energyGlyph, ENERGY_COLORS } from './energyArt.js'
import evolutionIcon from '../assets/evolution.png'

const faceImages = import.meta.glob('../assets/faces/*.png', { eager: true, import: 'default' })
const faceImage = (face) => faceImages[`../assets/faces/${face}.png`]
const ICONS = { evolution: evolutionIcon }

// 圖片固定用網站的深色主題配色（和 style.css 的 :root 一致），不跟著使用者目前選的深淺色
const C = {
  bg: '#0f1118',
  card: '#1f2331',
  cardLine: 'rgba(255,255,255,0.09)',
  chip: '#2a3044',
  text: '#f1f3f9',
  sub: '#b7bdcd',
  muted: '#8e96aa',
  accent: '#7c8cff',
  accentStrong: '#4a56d6',
  damage: '#ffd166',
  fixed: '#7c8cff',
  track: 'rgba(255,255,255,0.08)',
  good: '#4ade80',
  mid: '#fbbf24',
  low: '#ff7b7b',
}
// 能量方塊沒有對應底色的類型（龍、無色）用的顏色
const EXTRA_COLORS = { dragon: '#b29a3c', normal: '#a3a7b5' }
const typeColor = (type) => ENERGY_COLORS[type] ?? EXTRA_COLORS[type] ?? '#888'

export const IMAGE_WIDTH = 1080
const PAD = 48
const GAP = 20
const INNER = IMAGE_WIDTH - PAD * 2

const imageCache = new Map()
function loadImage(src) {
  if (!src) return Promise.resolve(null)
  if (!imageCache.has(src)) {
    imageCache.set(src, new Promise((resolve) => {
      const img = new Image()
      img.decoding = 'async'
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = src
    }))
  }
  return imageCache.get(src)
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}
function fillRound(ctx, x, y, w, h, r, color) {
  roundRect(ctx, x, y, w, h, r)
  ctx.fillStyle = color
  ctx.fill()
}
function strokeRound(ctx, x, y, w, h, r, color, width = 2) {
  roundRect(ctx, x, y, w, h, r)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}
function drawContain(ctx, img, x, y, w, h) {
  if (!img) return
  const s = Math.min(w / img.naturalWidth, h / img.naturalHeight)
  const dw = img.naturalWidth * s
  const dh = img.naturalHeight * s
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

/**
 * 從屬性方塊圖取出白色符號，做成透明底的白色圖案（浮水印用）。
 * 每個屬性都有方塊圖，但不是每個屬性都有單獨的符號圖（龍、一般沒有），所以從方塊圖取。
 */
function typeMark(tile) {
  if (!tile) return null
  const w = tile.naturalWidth
  const h = tile.naturalHeight
  const m = Math.round(w * 0.1) // 裁掉外圈白邊與圓角
  const cw = w - m * 2
  const ch = h - m * 2
  const c = document.createElement('canvas')
  c.width = cw
  c.height = ch
  const g = c.getContext('2d')
  g.drawImage(tile, m, m, cw, ch, 0, 0, cw, ch)
  const img = g.getImageData(0, 0, cw, ch)
  const px = img.data
  // 底色取左上角附近；越接近白色的像素越不透明
  const k = (Math.round(ch * 0.08) * cw + Math.round(cw * 0.08)) * 4
  const base = Math.min(px[k], px[k + 1], px[k + 2])
  const span = Math.max(1, 255 - base)
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.min(px[i], px[i + 1], px[i + 2])
    px[i + 3] = Math.round(Math.max(0, Math.min(1, (v - base) / span)) * px[i + 3])
    px[i] = px[i + 1] = px[i + 2] = 255
  }
  g.putImageData(img, 0, 0)
  return c
}

/** 能量的一個面：單能量用官方方塊圖；雙能量斜切兩色，左上、右下各一個白色符號（和網站上的 EnergyFace 一樣） */
function drawEnergy(ctx, assets, energies, x, y, s) {
  const r = s * 0.18
  if (energies.length === 1) {
    const tile = assets.tiles[energies[0]]
    if (tile) {
      ctx.save()
      roundRect(ctx, x, y, s, s, r)
      ctx.clip()
      // 方塊圖檔外圈有一圈白邊，裁掉後才會和雙能量晶片一樣大
      const m = tile.naturalWidth * 0.06
      ctx.drawImage(tile, m, m, tile.naturalWidth - m * 2, tile.naturalHeight - m * 2, x, y, s, s)
      ctx.restore()
    } else {
      fillRound(ctx, x, y, s, s, r, typeColor(energies[0]))
    }
    return
  }
  const [a, b] = energies
  ctx.save()
  roundRect(ctx, x, y, s, s, r)
  ctx.clip()
  ctx.fillStyle = typeColor(a)
  ctx.fillRect(x, y, s, s)
  if (a !== b) {
    ctx.beginPath()
    ctx.moveTo(x + s, y)
    ctx.lineTo(x + s, y + s)
    ctx.lineTo(x, y + s)
    ctx.closePath()
    ctx.fillStyle = typeColor(b)
    ctx.fill()
  }
  const g = s * 0.54
  if (assets.glyphs[a]) ctx.drawImage(assets.glyphs[a], x, y, g, g)
  if (assets.glyphs[b]) ctx.drawImage(assets.glyphs[b], x + s - g, y + s - g, g, g)
  ctx.restore()
}

// ── 文字排版：中日文逐字換行、英文逐字詞換行，內文的 {{face:…}} 等標記換成圖示 ──
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/
function units(parts) {
  const out = []
  for (const p of parts) {
    if (p.kind === 'break') out.push({ kind: 'break' })
    else if (p.kind === 'text') {
      for (const m of p.value.matchAll(/\s+|[^\s]/gu)) {
        const ch = m[0]
        const last = out[out.length - 1]
        // 英數字黏在一起當一個字，才不會從單字中間斷開
        if (!/\s/.test(ch) && !CJK.test(ch) && last?.kind === 'text' && !/\s$/.test(last.value) && !CJK.test(last.value)) last.value += ch
        else out.push({ kind: 'text', value: ch })
      }
    } else out.push(p)
  }
  return out
}

/** 算出每一行要畫什麼；回傳 { lines, height } */
function layoutRich(ctx, text, maxWidth, size, lineHeight) {
  const icon = size * 1.25
  const lines = [[]]
  let x = 0
  const newLine = () => { lines.push([]); x = 0 }
  for (const u of units(tokenize(text))) {
    if (u.kind === 'break') { newLine(); continue }
    const w = u.kind === 'text' ? ctx.measureText(u.value).width : icon + 4
    if (x + w > maxWidth && x > 0) {
      newLine()
      if (u.kind === 'text' && /^\s+$/.test(u.value)) continue
    }
    lines[lines.length - 1].push({ ...u, x, w })
    x += w
  }
  return { lines, height: lines.length * lineHeight, icon }
}
function drawRich(ctx, assets, layout, x, y, lineHeight, color) {
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  layout.lines.forEach((line, i) => {
    const cy = y + i * lineHeight + lineHeight / 2
    for (const u of line) {
      if (u.kind === 'text') ctx.fillText(u.value, x + u.x, cy)
      else if (u.kind === 'type') drawEnergy(ctx, assets, [u.value], x + u.x + 2, cy - layout.icon / 2, layout.icon)
      else {
        const img = u.kind === 'face' ? assets.faces[u.value] : assets.icons[u.value]
        if (img) ctx.drawImage(img, x + u.x + 2, cy - layout.icon / 2, layout.icon, layout.icon)
      }
    }
  })
}

const font = (family, size, weight = 500) => `${weight} ${size}px ${family}`

// 分享圖的字型：依圖片的語言把該語言的系統字型排在最前面。
// 網站的字型清單把日文的 Hiragino Sans 排在繁中字型前面，Apple 裝置畫繁中時會先用日文字型，
// 它沒有的字才換成別的字型，同一行字的大小、粗細、標點位置就會不一致（例如「鬥」畫成日文字形、逗號靠左下）。
const FONT_STACKS = {
  'zh-TW': "'PingFang TC', 'Noto Sans TC', 'Noto Sans CJK TC', 'Source Han Sans TC', 'Microsoft JhengHei', 'Heiti TC', sans-serif",
  ja: "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Noto Sans CJK JP', 'Source Han Sans JP', 'Yu Gothic', 'Meiryo', sans-serif",
}

/** 依語言選分享圖的字型清單；沒有專用清單的語言（英文）用 fallback */
export function imageFontStack(locale, fallback = 'sans-serif') {
  return FONT_STACKS[locale] ?? fallback
}

/** 告訴畫布文字的語言，支援的瀏覽器在缺字換字型時會選同語言的字型 */
function setLang(ctx, lang) {
  if (lang && 'lang' in ctx) ctx.lang = lang
}

/** 文字太長時縮小字級，直到放得下（最小 minSize） */
function fitFont(ctx, family, text, maxWidth, size, minSize, weight) {
  let s = size
  ctx.font = font(family, s, weight)
  while (s > minSize && ctx.measureText(text).width > maxWidth) {
    s -= 1
    ctx.font = font(family, s, weight)
  }
  return s
}

function drawQr(ctx, url, x, y, size) {
  const qr = qrcode(0, 'M')
  qr.addData(url)
  qr.make()
  const n = qr.getModuleCount()
  const quiet = 2
  const cell = size / (n + quiet * 2)
  ctx.fillStyle = '#fff'
  ctx.fillRect(x, y, size, size)
  ctx.fillStyle = '#14161f'
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell))
    }
  }
}

async function loadAssets(data) {
  const types = new Set([data.pokemon.type, data.pokemon.weakness])
  for (const m of data.moves) {
    if (m.type) types.add(m.type)
    m.cost.forEach((c) => types.add(c))
  }
  for (const d of data.dice) d.faces.flat().forEach((e) => types.add(e))
  const allText = data.moves.flatMap((m) => [m.baseText, ...m.groups.map((g) => g.text)]).join('\n')
  for (const p of tokenize(allText)) if (p.kind === 'type') types.add(p.value)

  const entries = async (keys, fn) => Object.fromEntries(await Promise.all([...keys].map(async (k) => [k, await loadImage(fn(k))])))
  const [tiles, glyphs, faces, icons, logo, pokemon] = await Promise.all([
    entries(types, energyTile),
    entries(types, energyGlyph),
    entries(['stand', 'left', 'right', 'handstand', 'back', 'front'], faceImage),
    entries(Object.keys(ICONS), (k) => ICONS[k]),
    loadImage(data.logo),
    loadImage(data.pokemon.image),
  ])
  return { tiles, glyphs, faces, icons, logo, pokemon }
}

/**
 * 畫出構築分享圖。
 * @param {object} data 由 BuildImageModal 準備好的內容（文字都已經是目前語言）
 * @param {{ scale?: number, fontFamily?: string, lang?: string }} options
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderBuildImage(data, { scale = 2, fontFamily = 'sans-serif', lang } = {}) {
  const assets = await loadAssets(data)
  const F = fontFamily
  const tint = typeColor(data.pokemon.type)
  // 先算出招式卡的高度，才知道整張圖多高（背景的光暈與點陣要鋪滿全圖）
  const scratch = document.createElement('canvas').getContext('2d')
  setLang(scratch, lang)
  // 招式卡 2×2 排：每列兩張，同一列的卡片取較高的那張當高度
  const moveW = (INNER - GAP) / 2
  const moveLayouts = data.moves.map((m) => moveLayout(scratch, F, m, moveW))
  const moveRows = []
  for (let i = 0; i < moveLayouts.length; i += 2) moveRows.push(Math.max(...moveLayouts.slice(i, i + 2).map((l) => l.height)))
  const perRow = 3
  const tile = 86
  const dieH = 86 + 3 * (tile + 18)
  const diceRows = Math.ceil(data.dice.length / perRow)
  const H = Math.ceil(
    PAD + 92 + 26 + 36 + 26 + 390 + 56
    + 66 + moveRows.reduce((n, h) => n + h + GAP, 0) + 40
    + 66 + diceRows * (dieH + GAP) + 30
    + 190 + PAD,
  )

  const canvas = document.createElement('canvas')
  canvas.width = IMAGE_WIDTH * scale
  canvas.height = H * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  setLang(ctx, lang)
  ctx.textBaseline = 'middle'
  drawBackground(ctx, H, tint)

  // ── 頁首：Logo、站名，右上角標籤 ──
  let y = PAD
  if (assets.logo) {
    ctx.save()
    roundRect(ctx, PAD, y, 56, 56, 14)
    ctx.clip()
    ctx.drawImage(assets.logo, PAD, y, 56, 56)
    ctx.restore()
  }
  ctx.font = font(F, 26, 800)
  ctx.fillStyle = C.text
  ctx.fillText(data.title, PAD + 72, y + 28)
  {
    ctx.font = font(F, 16, 800)
    const tag = 'BUILD CARD'
    const tw = spacedWidth(ctx, tag, 3)
    const w = tw + 36
    strokeRound(ctx, IMAGE_WIDTH - PAD - w, y + 10, w, 36, 18, 'rgba(255,255,255,0.28)', 1.5)
    ctx.fillStyle = C.sub
    spacedText(ctx, tag, IMAGE_WIDTH - PAD - w + 18, y + 29, 3)
  }
  y += 92
  // 構築名稱：大標題，前面一條類型色的色條
  fillRound(ctx, PAD, y - 4, 8, 64, 4, tint)
  fitFont(ctx, F, data.subtitle, INNER - 30, 56, 30, 900)
  ctx.fillStyle = C.text
  ctx.fillText(data.subtitle, PAD + 28, y + 28)
  y += 26 + 36 + 26

  // ── 主視覺卡：類型色漸層＋斜紋，左邊傾斜的角色骰照片，右邊名稱與數值 ──
  const heroH = 390
  ctx.save()
  roundRect(ctx, PAD, y, INNER, heroH, 32)
  ctx.clip()
  const hg = ctx.createLinearGradient(PAD, y, PAD + INNER, y + heroH)
  hg.addColorStop(0, shade(tint, 0.55))
  hg.addColorStop(0.55, shade(tint, 0.22))
  hg.addColorStop(1, '#151826')
  ctx.fillStyle = hg
  ctx.fillRect(PAD, y, INNER, heroH)
  // 斜紋
  ctx.strokeStyle = 'rgba(255,255,255,0.05)'
  ctx.lineWidth = 14
  for (let k = -heroH; k < INNER; k += 46) {
    ctx.beginPath()
    ctx.moveTo(PAD + k, y + heroH)
    ctx.lineTo(PAD + k + heroH, y)
    ctx.stroke()
  }
  // 大大的屬性圖案當浮水印：右下角、稍微傾斜，超出卡片的部分裁掉
  const mark = typeMark(assets.tiles[data.pokemon.type])
  if (mark) {
    const ms = 340
    ctx.save()
    ctx.globalAlpha = 0.12
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(PAD + INNER - ms / 2 + 30, y + heroH - ms / 2 + 40)
    ctx.rotate(-0.14)
    ctx.drawImage(mark, -ms / 2, -ms / 2, ms, ms)
    ctx.restore()
  }
  ctx.restore()
  strokeRound(ctx, PAD, y, INNER, heroH, 32, 'rgba(255,255,255,0.14)', 1.5)

  // 照片：白底圓角卡，稍微傾斜、帶陰影
  {
    const ps = 290
    const pcx = PAD + 44 + ps / 2
    const pcy = y + heroH / 2
    ctx.save()
    ctx.translate(pcx, pcy)
    ctx.rotate(-0.06)
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = 40
    ctx.shadowOffsetY = 18
    fillRound(ctx, -ps / 2, -ps / 2, ps, ps, 28, '#fff')
    ctx.shadowColor = 'transparent'
    drawContain(ctx, assets.pokemon, -ps / 2 + 20, -ps / 2 + 20, ps - 40, ps - 40)
    // 左上角的類型徽章
    ctx.shadowColor = 'rgba(0,0,0,0.3)'
    ctx.shadowBlur = 12
    fillRound(ctx, -ps / 2 - 16, -ps / 2 - 16, 64, 64, 18, '#fff')
    ctx.shadowColor = 'transparent'
    drawEnergy(ctx, assets, [data.pokemon.type], -ps / 2 - 10, -ps / 2 - 10, 52)
    ctx.restore()
  }
  {
    const ix = PAD + 44 + 290 + 56
    const iw = PAD + INNER - 40 - ix
    let iy = y + 58
    ctx.font = font(F, 15, 800)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    spacedText(ctx, 'POKÉMON', ix, iy, 3)
    iy += 50
    fitFont(ctx, F, data.pokemon.name, iw, 66, 32, 900)
    ctx.fillStyle = '#fff'
    ctx.fillText(data.pokemon.name, ix, iy)
    iy += 70
    // HP：小字標籤＋大數字
    ctx.font = font(F, 22, 800)
    ctx.fillStyle = 'rgba(255,255,255,0.7)'
    ctx.fillText('HP', ix, iy + 8)
    ctx.font = font(F, 58, 900)
    ctx.fillStyle = '#fff'
    ctx.fillText(String(data.pokemon.hp), ix + 42, iy)
    iy += 62
    // 類型與弱點：半透明玻璃標籤
    const glass = (px, py, icon, text, color) => {
      ctx.font = font(F, 23, 700)
      const w = 38 + 10 + ctx.measureText(text).width + 30
      fillRound(ctx, px, py, w, 50, 25, 'rgba(255,255,255,0.12)')
      strokeRound(ctx, px, py, w, 50, 25, 'rgba(255,255,255,0.18)', 1.5)
      drawEnergy(ctx, assets, [icon], px + 7, py + 7, 36)
      ctx.fillStyle = color
      ctx.fillText(text, px + 7 + 36 + 12, py + 26)
      return w
    }
    glass(ix, iy, data.pokemon.type, data.pokemon.typeText, '#fff')
    iy += 62
    glass(ix, iy, data.pokemon.weakness, data.pokemon.weaknessTitle, C.damage)
    iy += 70
    fitFont(ctx, F, data.pokemon.weaknessDesc, iw, 19, 13, 500)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.fillText(data.pokemon.weaknessDesc, ix, iy)
  }
  y += heroH + 56

  // ── 招式卡 ──
  y = sectionTitle(ctx, F, '01', 'MOVES', data.sectionMoves, y)
  data.moves.forEach((move, i) => {
    const row = Math.floor(i / 2)
    const my = y + moveRows.slice(0, row).reduce((n, h) => n + h + GAP, 0)
    drawMove(ctx, assets, F, move, moveLayouts[i], PAD + (i % 2) * (moveW + GAP), my, moveW, moveRows[row], data.rateLabel)
  })
  y += moveRows.reduce((n, h) => n + h + GAP, 0) + 40

  // ── 能量骰：每顆一張卡，2×3 排出六個面，角落是大大的編號 ──
  y = sectionTitle(ctx, F, '02', 'ENERGY DICE', data.sectionDice, y)
  const dieW = (INNER - GAP * (perRow - 1)) / perRow
  data.dice.forEach((die, i) => {
    const dx = PAD + (i % perRow) * (dieW + GAP)
    const dy = y + Math.floor(i / perRow) * (dieH + GAP)
    ctx.save()
    roundRect(ctx, dx, dy, dieW, dieH, 24)
    ctx.clip()
    const g = ctx.createLinearGradient(dx, dy, dx, dy + dieH)
    g.addColorStop(0, '#232838')
    g.addColorStop(1, '#191c28')
    ctx.fillStyle = g
    ctx.fillRect(dx, dy, dieW, dieH)
    ctx.font = font(F, 150, 900)
    ctx.fillStyle = 'rgba(255,255,255,0.045)'
    ctx.textAlign = 'right'
    ctx.fillText(String(i + 1).padStart(2, '0'), dx + dieW + 6, dy + 70)
    ctx.textAlign = 'left'
    ctx.restore()
    strokeRound(ctx, dx, dy, dieW, dieH, 24, 'rgba(255,255,255,0.1)', 1.5)
    fitFont(ctx, F, die.label, dieW - 40, 24, 14, 800)
    ctx.fillStyle = C.text
    ctx.fillText(die.label, dx + 22, dy + 42)
    const gx = dx + dieW - 22 - tile * 2 - 20
    for (let row = 0; row < 3; row++) {
      const ty = dy + 86 + row * (tile + 18)
      ctx.font = font(F, 16, 700)
      ctx.fillStyle = row === 0 ? C.accent : C.muted
      const lines = data.rows[row].split('\n')
      lines.forEach((line, k) => ctx.fillText(line, dx + 22, ty + tile / 2 + (k - (lines.length - 1) / 2) * 21))
      for (let k = 0; k < 2; k++) {
        const tx = gx + k * (tile + 20)
        // 固定面（凸、凹）跟著骰子本體，加一圈框和可換的晶片區分
        if (row === 0) strokeRound(ctx, tx - 6, ty - 6, tile + 12, tile + 12, 21, C.fixed, 3)
        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.35)'
        ctx.shadowBlur = 10
        ctx.shadowOffsetY = 4
        fillRound(ctx, tx, ty, tile, tile, tile * 0.18, '#000')
        ctx.restore()
        drawEnergy(ctx, assets, die.faces[row * 2 + k], tx, ty, tile)
      }
    }
  })
  y += diceRows * (dieH + GAP) + 30

  // ── 頁尾：QR code 與網址 ──
  {
    const qr = 150
    const fh = 190
    ctx.save()
    roundRect(ctx, PAD, y, INNER, fh, 28)
    ctx.clip()
    const g = ctx.createLinearGradient(PAD, y, PAD + INNER, y)
    g.addColorStop(0, '#4a56d6')
    g.addColorStop(1, '#2b2f7c')
    ctx.fillStyle = g
    ctx.fillRect(PAD, y, INNER, fh)
    ctx.fillStyle = 'rgba(255,255,255,0.07)'
    for (const [cx, cy] of [[0, 0], [1, 1], [2, 2], [0, 2], [2, 0]]) {
      ctx.beginPath()
      ctx.arc(PAD + INNER - 150 + cx * 52, y + 43 + cy * 52, 17, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    fillRound(ctx, PAD + 20, y + 20, qr, qr, 16, '#fff')
    drawQr(ctx, data.qrUrl, PAD + 26, y + 26, qr - 12)
    const tx = PAD + 20 + qr + 30
    const tw = INNER - qr - 70 - 160
    fitFont(ctx, F, data.scan, tw, 30, 18, 900)
    ctx.fillStyle = '#fff'
    ctx.fillText(data.scan, tx, y + 64)
    fitFont(ctx, F, data.url, tw, 24, 16, 700)
    ctx.fillStyle = '#d6dbff'
    ctx.fillText(data.url, tx, y + 104)
    fitFont(ctx, F, data.footer, tw, 17, 11, 500)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.fillText(data.footer, tx, y + 142)
  }
  return canvas
}

/** 深色底＋點陣，左上是類型色、右下是站台主色的柔和光暈 */
function drawBackground(ctx, H, tint) {
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, IMAGE_WIDTH, H)
  const glow = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, IMAGE_WIDTH, H)
  }
  glow(120, 260, 720, `${tint}40`)
  glow(IMAGE_WIDTH - 60, H * 0.62, 760, 'rgba(74,86,214,0.28)')
  glow(IMAGE_WIDTH * 0.3, H - 100, 520, `${tint}22`)
  ctx.fillStyle = 'rgba(255,255,255,0.045)'
  for (let y = 14; y < H; y += 28) for (let x = 14; x < IMAGE_WIDTH; x += 28) ctx.fillRect(x, y, 2, 2)
}

/** 把 #rrggbb 調暗：k 越小越暗 */
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16)
  const c = (v) => Math.round(v * k).toString(16).padStart(2, '0')
  return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`
}

function spacedWidth(ctx, text, sp) {
  return [...text].reduce((w, ch) => w + ctx.measureText(ch).width + sp, -sp)
}
function spacedText(ctx, text, x, y, sp) {
  for (const ch of text) {
    ctx.fillText(ch, x, y)
    x += ctx.measureText(ch).width + sp
  }
}

/** 區塊標題：編號、英文小標、當地語言標題，右邊一條細線 */
function sectionTitle(ctx, F, no, en, text, y) {
  ctx.font = font(F, 34, 900)
  ctx.fillStyle = C.accent
  ctx.fillText(no, PAD, y + 20)
  const nw = ctx.measureText(no).width
  ctx.font = font(F, 14, 800)
  ctx.fillStyle = C.muted
  spacedText(ctx, en, PAD + nw + 16, y + 8, 3)
  ctx.font = font(F, 24, 800)
  ctx.fillStyle = C.text
  ctx.fillText(text, PAD + nw + 16, y + 32)
  const tw = Math.max(ctx.measureText(text).width, spacedWidth(ctx, en, 3))
  const lx = PAD + nw + 16 + tw + 24
  const lg = ctx.createLinearGradient(lx, 0, PAD + INNER, 0)
  lg.addColorStop(0, 'rgba(124,140,255,0.5)')
  lg.addColorStop(1, 'rgba(124,140,255,0)')
  ctx.fillStyle = lg
  ctx.fillRect(lx, y + 20, PAD + INNER - lx, 2)
  return y + 66
}

// 招式卡內部的尺寸：兩張並排（2×2），成功率改成標題下方的小環形
const M = { pad: 22, head: 44, meta: 36, body: 19, line: 28, faceIcon: 30, ring: 32 }

function moveLayout(ctx, F, move, width) {
  const w = width - M.pad * 2
  ctx.font = font(F, M.body, 500)
  let h = M.head + 12
  if (move.cost.length || move.rateText) h += M.meta + 12
  const base = move.baseText ? layoutRich(ctx, move.baseText, w, M.body, M.line) : null
  if (base) h += base.height + 6
  const groups = move.groups.map((g) => {
    const facesW = g.faces.length * (M.faceIcon + 4)
    const text = layoutRich(ctx, g.text, w - facesW - 12, M.body, M.line)
    const gh = Math.max(M.faceIcon + 4, text.height)
    h += gh + 6
    return { facesW, text, height: gh }
  })
  return { base, groups, height: h + M.pad * 2 - 6 }
}

function drawMove(ctx, assets, F, move, layout, x, y, width, h, rateLabel) {
  const tc = typeColor(move.type ?? 'normal')
  ctx.save()
  roundRect(ctx, x, y, width, h, 24)
  ctx.clip()
  const g = ctx.createLinearGradient(x, y, x + width, y)
  g.addColorStop(0, shade(tc, 0.3))
  g.addColorStop(0.5, '#1d2130')
  g.addColorStop(1, '#1a1d2a')
  ctx.fillStyle = g
  ctx.fillRect(x, y, width, h)
  ctx.restore()
  strokeRound(ctx, x, y, width, h, 24, 'rgba(255,255,255,0.1)', 1.5)

  const ix = x + M.pad
  const iw = width - M.pad * 2
  let cy = y + M.pad

  // 標題列：類型、招式名稱，傷害放在右邊的徽章裡
  const icon = 38
  if (move.type) drawEnergy(ctx, assets, [move.type], ix, cy + (M.head - icon) / 2, icon)
  const nameX = ix + (move.type ? icon + 12 : 0)
  ctx.font = font(F, 24, 900)
  const dmg = move.damage
  const dw = Math.max(ctx.measureText(dmg).width + 28, 58)
  fitFont(ctx, F, move.name, ix + iw - nameX - dw - 14, 30, 16, 900)
  ctx.fillStyle = C.text
  ctx.fillText(move.name, nameX, cy + M.head / 2)
  const bx = ix + iw - dw
  fillRound(ctx, bx, cy + 4, dw, M.head - 8, (M.head - 8) / 2, C.damage)
  ctx.font = font(F, 24, 900)
  ctx.fillStyle = '#1a1406'
  ctx.textAlign = 'center'
  ctx.fillText(dmg, bx + dw / 2, cy + M.head / 2 + 1)
  ctx.textAlign = 'left'
  cy += M.head + 12

  // 第二列：左邊是能量消耗，右邊是能量檢定成功率（小環形＋百分比）
  if (move.cost.length || move.rateText) {
    const costIcon = 30
    let cx = ix
    for (const c of move.cost) {
      drawEnergy(ctx, assets, [c], cx, cy + (M.meta - costIcon) / 2, costIcon)
      cx += costIcon + 5
    }
    if (move.rateText) {
      const color = move.rate >= 0.8 ? C.good : move.rate >= 0.5 ? C.mid : C.low
      const r = M.ring / 2 - 3
      const rx = ix + iw - r - 3
      const ry = cy + M.meta / 2
      ctx.lineCap = 'round'
      ctx.lineWidth = 6
      ctx.strokeStyle = 'rgba(255,255,255,0.1)'
      ctx.beginPath()
      ctx.arc(rx, ry, r, 0, Math.PI * 2)
      ctx.stroke()
      if (move.rate > 0) {
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.arc(rx, ry, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * move.rate)
        ctx.stroke()
      }
      ctx.lineCap = 'butt'
      ctx.textAlign = 'right'
      const px = rx - r - 14
      ctx.font = font(F, 24, 900)
      ctx.fillStyle = color
      ctx.fillText(move.rateText, px, ry + 1)
      const pw = ctx.measureText(move.rateText).width
      fitFont(ctx, F, rateLabel, Math.max(px - pw - 10 - cx - 8, 40), 15, 11, 700)
      ctx.fillStyle = C.muted
      ctx.fillText(rateLabel, px - pw - 10, ry + 1)
      ctx.textAlign = 'left'
    }
    cy += M.meta + 12
  }

  ctx.font = font(F, M.body, 500)
  if (layout.base) {
    drawRich(ctx, assets, layout.base, ix, cy, M.line, C.sub)
    cy += layout.base.height + 6
  }
  move.groups.forEach((gr, i) => {
    const l = layout.groups[i]
    gr.faces.forEach((face, k) => {
      const img = assets.faces[face]
      if (img) {
        fillRound(ctx, ix + k * (M.faceIcon + 4), cy, M.faceIcon, M.faceIcon, 6, '#fff')
        ctx.drawImage(img, ix + k * (M.faceIcon + 4), cy, M.faceIcon, M.faceIcon)
      }
    })
    ctx.font = font(F, M.body, 500)
    drawRich(ctx, assets, l.text, ix + l.facesW + 12, cy + (M.faceIcon - M.line) / 2, M.line, C.sub)
    cy += l.height + 6
  })
}
