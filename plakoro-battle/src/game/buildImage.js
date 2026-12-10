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
  bg: '#14161f',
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
 * @param {{ scale?: number, fontFamily?: string }} options
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function renderBuildImage(data, { scale = 2, fontFamily = 'sans-serif' } = {}) {
  const assets = await loadAssets(data)
  const F = fontFamily
  // 先畫在夠高的畫布上，最後依實際高度裁切
  const MAX_H = 5000
  const canvas = document.createElement('canvas')
  canvas.width = IMAGE_WIDTH * scale
  canvas.height = MAX_H * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, IMAGE_WIDTH, MAX_H)
  ctx.textBaseline = 'middle'

  // ── 頁首色帶：站名小字、構築名稱大字 ──
  const bandH = 230
  const band = ctx.createLinearGradient(0, 0, IMAGE_WIDTH, bandH)
  band.addColorStop(0, '#4a56d6')
  band.addColorStop(1, '#2b2f7c')
  ctx.fillStyle = band
  ctx.fillRect(0, 0, IMAGE_WIDTH, bandH)
  // 色帶右側淡淡的骰子點數裝飾
  ctx.fillStyle = 'rgba(255,255,255,0.07)'
  for (const [cx, cy] of [[0, 0], [1, 1], [2, 2], [0, 2], [2, 0]]) {
    ctx.beginPath()
    ctx.arc(IMAGE_WIDTH - 210 + cx * 70, 45 + cy * 70, 22, 0, Math.PI * 2)
    ctx.fill()
  }
  if (assets.logo) {
    ctx.save()
    roundRect(ctx, PAD, 44, 64, 64, 16)
    ctx.clip()
    ctx.drawImage(assets.logo, PAD, 44, 64, 64)
    ctx.restore()
  }
  ctx.font = font(F, 30, 800)
  ctx.fillStyle = '#fff'
  ctx.fillText(data.title, PAD + 82, 66)
  ctx.font = font(F, 20, 600)
  ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.fillText(data.label, PAD + 82, 96)
  fitFont(ctx, F, data.subtitle, INNER, 54, 30, 800)
  ctx.fillStyle = '#fff'
  ctx.fillText(data.subtitle, PAD, 168)
  let y = bandH + 40

  // ── 寶可夢：圓形照片（類型色光暈）＋名稱與 HP、類型、弱點標籤 ──
  const r = 140
  const ccx = PAD + r
  const ccy = y + r
  const tint = typeColor(data.pokemon.type)
  const glow = ctx.createRadialGradient(ccx, ccy, r * 0.2, ccx, ccy, r)
  glow.addColorStop(0, `${tint}88`)
  glow.addColorStop(1, `${tint}22`)
  ctx.beginPath()
  ctx.arc(ccx, ccy, r, 0, Math.PI * 2)
  ctx.fillStyle = glow
  ctx.fill()
  ctx.lineWidth = 4
  ctx.strokeStyle = `${tint}cc`
  ctx.stroke()
  ctx.save()
  ctx.beginPath()
  ctx.arc(ccx, ccy, r - 14, 0, Math.PI * 2)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.clip()
  drawContain(ctx, assets.pokemon, ccx - r + 44, ccy - r + 44, r * 2 - 88, r * 2 - 88)
  ctx.restore()
  {
    const ix = PAD + r * 2 + 40
    const iw = IMAGE_WIDTH - PAD - ix
    fitFont(ctx, F, data.pokemon.name, iw, 58, 30, 800)
    ctx.fillStyle = C.text
    ctx.fillText(data.pokemon.name, ix, y + 62)
    // 標籤：HP、類型、弱點
    let py = y + 122
    const pill = (px, icon, text, color) => {
      ctx.font = font(F, 26, 700)
      const tw = ctx.measureText(text).width
      const w = (icon ? 40 + 12 : 0) + tw + 36
      fillRound(ctx, px, py, w, 56, 28, C.chip)
      let tx = px + 18
      if (icon) {
        drawEnergy(ctx, assets, [icon], px + 10, py + 8, 40)
        tx = px + 10 + 40 + 12
      }
      ctx.fillStyle = color
      ctx.fillText(text, tx, py + 29)
      return w
    }
    const hpW = pill(ix, null, data.pokemon.hpText, C.text)
    pill(ix + hpW + 12, data.pokemon.type, data.pokemon.typeText, C.text)
    py += 72
    pill(ix, data.pokemon.weakness, data.pokemon.weaknessTitle, C.damage)
    fitFont(ctx, F, data.pokemon.weaknessDesc, iw, 21, 14, 500)
    ctx.fillStyle = C.muted
    ctx.fillText(data.pokemon.weaknessDesc, ix, py + 86)
  }
  y += r * 2 + 48

  // ── 招式：一張一列，左邊是類型色條，下方是成功率長條 ──
  y = sectionTitle(ctx, F, data.sectionMoves, y)
  for (const move of data.moves) {
    const l = moveLayout(ctx, F, move, INNER)
    drawMove(ctx, assets, F, move, l, PAD, y, INNER, l.height, data.rateLabel)
    y += l.height + 14
  }
  y += 26

  // ── 能量骰：每顆骰子一張小卡並排，2×3 排出六個面 ──
  y = sectionTitle(ctx, F, data.sectionDice, y)
  const perRow = 3
  const dieW = (INNER - GAP * (perRow - 1)) / perRow
  const tile = 88
  const dieH = 64 + 3 * (tile + 16) + 8
  data.dice.forEach((die, i) => {
    const col = i % perRow
    const dx = PAD + col * (dieW + GAP)
    const dy = y + Math.floor(i / perRow) * (dieH + GAP)
    fillRound(ctx, dx, dy, dieW, dieH, 20, C.card)
    strokeRound(ctx, dx, dy, dieW, dieH, 20, C.cardLine, 2)
    fitFont(ctx, F, die.label, dieW - 40, 24, 14, 800)
    ctx.fillStyle = C.text
    ctx.fillText(die.label, dx + 20, dy + 36)
    const gx = dx + dieW - 22 - tile * 2 - 20
    for (let row = 0; row < 3; row++) {
      const ty = dy + 64 + row * (tile + 16)
      ctx.font = font(F, 17, 700)
      ctx.fillStyle = row === 0 ? C.accent : C.muted
      const lines = data.rows[row].split('\n')
      lines.forEach((line, k) => ctx.fillText(line, dx + 20, ty + tile / 2 + (k - (lines.length - 1) / 2) * 22))
      for (let k = 0; k < 2; k++) {
        const tx = gx + k * (tile + 20)
        // 固定面（凸、凹）跟著骰子本體，加一圈框和可換的晶片區分
        if (row === 0) strokeRound(ctx, tx - 6, ty - 6, tile + 12, tile + 12, 21, C.fixed, 3)
        drawEnergy(ctx, assets, die.faces[row * 2 + k], tx, ty, tile)
      }
    }
  })
  y += Math.ceil(data.dice.length / perRow) * (dieH + GAP) + 24

  // ── 頁尾：QR code 與網址 ──
  const qr = 150
  fillRound(ctx, PAD, y, INNER, qr + 40, 22, C.card)
  fillRound(ctx, PAD + 20, y + 20, qr, qr, 12, '#fff')
  drawQr(ctx, data.qrUrl, PAD + 26, y + 26, qr - 12)
  {
    const tx = PAD + 20 + qr + 28
    const tw = INNER - qr - 68
    fitFont(ctx, F, data.scan, tw, 28, 18, 800)
    ctx.fillStyle = C.text
    ctx.fillText(data.scan, tx, y + 62)
    fitFont(ctx, F, data.url, tw, 24, 16, 700)
    ctx.fillStyle = C.accent
    ctx.fillText(data.url, tx, y + 102)
    fitFont(ctx, F, data.footer, tw, 18, 13, 500)
    ctx.fillStyle = C.muted
    ctx.fillText(data.footer, tx, y + 140)
  }
  y += qr + 40 + PAD

  const out = document.createElement('canvas')
  out.width = IMAGE_WIDTH * scale
  out.height = Math.ceil(y * scale)
  out.getContext('2d').drawImage(canvas, 0, 0)
  return out
}

function sectionTitle(ctx, F, text, y) {
  ctx.font = font(F, 22, 800)
  ctx.fillStyle = C.accent
  ctx.fillText(text, PAD, y + 14)
  const w = ctx.measureText(text).width
  ctx.fillStyle = C.cardLine
  ctx.fillRect(PAD + w + 16, y + 13, INNER - w - 16, 2)
  return y + 46
}

// 招式列內部的尺寸
const M = { stripe: 10, pad: 24, head: 44, body: 21, line: 31, faceIcon: 32, bar: 14 }

function moveLayout(ctx, F, move, width) {
  const w = width - M.stripe - M.pad * 2
  ctx.font = font(F, M.body, 500)
  let h = M.head + 12
  const base = move.baseText ? layoutRich(ctx, move.baseText, w, M.body, M.line) : null
  if (base) h += base.height + 6
  const groups = move.groups.map((g) => {
    const facesW = g.faces.length * (M.faceIcon + 4)
    const textW = w - facesW - 14
    const text = layoutRich(ctx, g.text, textW, M.body, M.line)
    const gh = Math.max(M.faceIcon + 4, text.height)
    h += gh + 6
    return { facesW, text, height: gh }
  })
  const rateH = move.rateText ? 44 : 0
  return { base, groups, height: h + rateH + M.pad * 2 - 6 }
}

function drawMove(ctx, assets, F, move, layout, x, y, width, h, rateLabel) {
  fillRound(ctx, x, y, width, h, 18, C.card)
  ctx.save()
  roundRect(ctx, x, y, width, h, 18)
  ctx.clip()
  ctx.fillStyle = typeColor(move.type ?? 'normal')
  ctx.fillRect(x, y, M.stripe, h)
  ctx.restore()
  const ix = x + M.stripe + M.pad
  const iw = width - M.stripe - M.pad * 2
  let cy = y + M.pad

  // 標題列：招式名稱，右邊是能量消耗與傷害
  ctx.font = font(F, 40, 800)
  const dmgW = Math.max(ctx.measureText(move.damage).width, 50)
  const costIcon = 34
  const costW = move.cost.length * (costIcon + 6)
  ctx.fillStyle = C.damage
  ctx.textAlign = 'right'
  ctx.fillText(move.damage, ix + iw, cy + M.head / 2)
  ctx.textAlign = 'left'
  let cx = ix + iw - dmgW - 22 - costW
  for (const c of move.cost) {
    drawEnergy(ctx, assets, [c], cx, cy + (M.head - costIcon) / 2, costIcon)
    cx += costIcon + 6
  }
  fitFont(ctx, F, move.name, iw - dmgW - 40 - costW, 32, 18, 800)
  ctx.fillStyle = C.text
  ctx.fillText(move.name, ix, cy + M.head / 2)
  cy += M.head + 12

  ctx.font = font(F, M.body, 500)
  if (layout.base) {
    drawRich(ctx, assets, layout.base, ix, cy, M.line, C.sub)
    cy += layout.base.height + 6
  }
  move.groups.forEach((g, i) => {
    const l = layout.groups[i]
    g.faces.forEach((face, k) => {
      const img = assets.faces[face]
      if (img) {
        fillRound(ctx, ix + k * (M.faceIcon + 4), cy, M.faceIcon, M.faceIcon, 5, '#fff')
        ctx.drawImage(img, ix + k * (M.faceIcon + 4), cy, M.faceIcon, M.faceIcon)
      }
    })
    ctx.font = font(F, M.body, 500)
    drawRich(ctx, assets, l.text, ix + l.facesW + 14, cy + (M.faceIcon - M.line) / 2, M.line, C.sub)
    cy += l.height + 6
  })

  // 能量檢定成功率：長條＋百分比
  if (move.rateText) {
    const color = move.rate >= 0.8 ? C.good : move.rate >= 0.5 ? C.mid : C.low
    const by = y + h - M.pad - 14
    ctx.font = font(F, 18, 600)
    ctx.fillStyle = C.muted
    const lw = ctx.measureText(rateLabel).width
    ctx.fillText(rateLabel, ix, by)
    ctx.font = font(F, 30, 800)
    const pw = 120
    ctx.fillStyle = color
    ctx.textAlign = 'right'
    ctx.fillText(move.rateText, ix + iw, by)
    ctx.textAlign = 'left'
    const bx = ix + lw + 20
    const bw = iw - lw - 20 - pw - 16
    fillRound(ctx, bx, by - M.bar / 2, bw, M.bar, M.bar / 2, C.track)
    if (move.rate > 0) fillRound(ctx, bx, by - M.bar / 2, Math.max(M.bar, bw * move.rate), M.bar, M.bar / 2, color)
  }
}
