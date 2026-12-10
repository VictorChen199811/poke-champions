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

// 圖片固定是淺色底，不跟著網站的深淺色主題
const C = {
  bg: '#eef0f6',
  card: '#ffffff',
  panel: '#f5f6fa',
  panelBorder: '#e2e5ef',
  text: '#14161f',
  sub: '#4d5263',
  muted: '#8a8fa3',
  accent: '#4a56d6',
  damage: '#e5484d',
  frame: '#f2b43c',
  good: '#1f9d55',
  mid: '#ea8a00',
  low: '#d94848',
}
// 能量方塊沒有對應底色的類型（龍、無色）用的顏色
const EXTRA_COLORS = { dragon: '#b29a3c', normal: '#a3a7b5' }
const typeColor = (type) => ENERGY_COLORS[type] ?? EXTRA_COLORS[type] ?? '#888'

export const IMAGE_WIDTH = 1080
const PAD = 40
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
  ctx.fillStyle = C.text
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
  const canvas = document.createElement('canvas')
  canvas.width = IMAGE_WIDTH * scale
  canvas.height = 4200 * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, IMAGE_WIDTH, 4200)
  ctx.textBaseline = 'middle'
  let y = PAD

  // ── 頁首：站名＋構築名稱，右邊是 QR code ──
  const head = 150
  const qrSize = 150
  if (assets.logo) {
    ctx.save()
    roundRect(ctx, PAD, y + 5, 140, 140, 32)
    ctx.clip()
    ctx.drawImage(assets.logo, PAD, y + 5, 140, 140)
    ctx.restore()
  }
  const titleX = PAD + 140 + 28
  const titleW = IMAGE_WIDTH - PAD - qrSize - 24 - titleX
  fitFont(ctx, F, data.title, titleW, 62, 36, 800)
  ctx.fillStyle = C.text
  ctx.fillText(data.title, titleX, y + 58)
  fitFont(ctx, F, data.subtitle, titleW, 30, 20, 700)
  ctx.fillStyle = C.accent
  ctx.fillText(data.subtitle, titleX, y + 112)
  fillRound(ctx, IMAGE_WIDTH - PAD - qrSize - 8, y - 8 + (head - qrSize) / 2, qrSize + 16, qrSize + 16, 14, '#fff')
  drawQr(ctx, data.qrUrl, IMAGE_WIDTH - PAD - qrSize, y + (head - qrSize) / 2, qrSize)
  y += head + 28

  // ── 寶可夢：左邊角色骰照片，右邊名稱、HP、類型、弱點 ──
  const boxH = 340
  fillRound(ctx, PAD, y, boxH, boxH, 22, C.card)
  drawContain(ctx, assets.pokemon, PAD + 20, y + 20, boxH - 40, boxH - 40)
  const infoX = PAD + boxH + GAP
  const infoW = INNER - boxH - GAP
  fillRound(ctx, infoX, y, infoW, boxH, 22, C.card)
  {
    const px = infoX + 22
    const pw = infoW - 44
    const py = y + 34
    const ph = boxH - 68
    const tint = typeColor(data.pokemon.type)
    fillRound(ctx, px, py, pw, ph, 20, `${tint}1a`)
    strokeRound(ctx, px, py, pw, ph, 20, `${tint}66`, 3)
    const ix = px + 26
    const iw = pw - 52
    ctx.font = font(F, 40, 800)
    const hpW = ctx.measureText(data.pokemon.hpText).width
    fitFont(ctx, F, data.pokemon.name, iw - hpW - 20, 46, 28, 800)
    ctx.fillStyle = C.text
    ctx.fillText(data.pokemon.name, ix, py + 52)
    ctx.font = font(F, 40, 800)
    ctx.textAlign = 'right'
    ctx.fillText(data.pokemon.hpText, ix + iw, py + 52)
    ctx.textAlign = 'left'
    const icon = 46
    drawEnergy(ctx, assets, [data.pokemon.type], ix, py + 98, icon)
    ctx.font = font(F, 30, 700)
    ctx.fillStyle = C.text
    ctx.fillText(data.pokemon.typeText, ix + icon + 14, py + 98 + icon / 2)
    drawEnergy(ctx, assets, [data.pokemon.weakness], ix, py + 168, icon)
    fitFont(ctx, F, data.pokemon.weaknessTitle, iw - icon - 14, 30, 20, 700)
    ctx.fillStyle = C.text
    ctx.fillText(data.pokemon.weaknessTitle, ix + icon + 14, py + 168 + 18)
    fitFont(ctx, F, data.pokemon.weaknessDesc, iw - icon - 14, 21, 14, 500)
    ctx.fillStyle = C.muted
    ctx.fillText(data.pokemon.weaknessDesc, ix + icon + 14, py + 168 + 52)
  }
  y += boxH + GAP

  // ── 招式卡：兩欄，同一列等高 ──
  const colW = (INNER - GAP) / 2
  const layouts = data.moves.map((m) => moveLayout(ctx, F, m, colW))
  for (let i = 0; i < layouts.length; i += 2) {
    const row = layouts.slice(i, i + 2)
    const h = Math.max(...row.map((l) => l.height))
    row.forEach((l, j) => drawMove(ctx, assets, F, data.moves[i + j], l, PAD + j * (colW + GAP), y, colW, h, data.rateLabel))
    y += h + GAP
  }

  // ── 能量骰：每顆一列，六個面 ──
  for (const die of data.dice) {
    const h = 196
    fillRound(ctx, PAD, y, INNER, h, 22, C.card)
    const labelW = 150
    ctx.fillStyle = C.text
    const lines = die.label.split('\n')
    lines.forEach((line, k) => {
      fitFont(ctx, F, line, labelW - 20, 28, 16, 800)
      ctx.fillText(line, PAD + 22, y + h / 2 + 12 + (k - lines.length / 2) * 34 + 6)
    })
    const cellW = (INNER - labelW - 22) / 6
    const tile = 100
    die.faces.forEach((energies, k) => {
      const cx = PAD + labelW + k * cellW + cellW / 2
      ctx.font = font(F, 18, 600)
      ctx.fillStyle = C.muted
      ctx.textAlign = 'center'
      ctx.fillText(data.columns[k], cx, y + 32)
      ctx.textAlign = 'left'
      const tx = cx - tile / 2
      const ty = y + 60
      // 固定面（凸、凹）跟著骰子本體，加一圈框和可換的晶片區分
      if (k < 2) {
        fillRound(ctx, tx - 9, ty - 9, tile + 18, tile + 18, 22, C.frame)
        fillRound(ctx, tx - 4, ty - 4, tile + 8, tile + 8, 19, '#fff')
      }
      drawEnergy(ctx, assets, energies, tx, ty, tile)
    })
    y += h + GAP
  }

  // ── 頁尾 ──
  ctx.font = font(F, 20, 500)
  ctx.fillStyle = C.muted
  ctx.textAlign = 'center'
  ctx.fillText(data.footer, IMAGE_WIDTH / 2, y + 14)
  ctx.textAlign = 'left'
  y += 28 + PAD

  const out = document.createElement('canvas')
  out.width = IMAGE_WIDTH * scale
  out.height = Math.ceil(y * scale)
  out.getContext('2d').drawImage(canvas, 0, 0)
  return out
}

// 招式卡內部的尺寸
const M = { pad: 16, inPad: 20, head: 40, body: 20, line: 30, faceIcon: 32, rate: 54 }

function moveLayout(ctx, F, move, colW) {
  const w = colW - M.pad * 2 - M.inPad * 2
  ctx.font = font(F, M.body, 500)
  let h = M.head + 12
  const base = move.baseText ? layoutRich(ctx, move.baseText, w, M.body, M.line) : null
  if (base) h += base.height + 8
  const groups = move.groups.map((g) => {
    const facesW = g.faces.length * (M.faceIcon + 4)
    const side = facesW + 12 <= w * 0.45
    const textW = side ? w - facesW - 12 : w
    const text = layoutRich(ctx, g.text, textW, M.body, M.line)
    const gh = side ? Math.max(M.faceIcon + 4, text.height) : M.faceIcon + 6 + text.height
    h += gh + 8
    return { side, facesW, text, height: gh }
  })
  const rateH = move.rateText ? M.rate + 20 : 0
  return { base, groups, height: h + rateH + M.inPad * 2 + M.pad * 2 }
}

function drawMove(ctx, assets, F, move, layout, x, y, colW, h, rateLabel) {
  fillRound(ctx, x, y, colW, h, 22, C.card)
  const px = x + M.pad
  const py = y + M.pad
  const pw = colW - M.pad * 2
  const ph = h - M.pad * 2
  fillRound(ctx, px, py, pw, ph, 18, C.panel)
  strokeRound(ctx, px, py, pw, ph, 18, C.panelBorder, 2)
  const ix = px + M.inPad
  const iw = pw - M.inPad * 2
  let cy = py + M.inPad

  // 標題列：類型、招式名稱；右邊是能量消耗與傷害
  const icon = 30
  let nameX = ix
  if (move.type) {
    drawEnergy(ctx, assets, [move.type], ix, cy + (M.head - icon) / 2, icon)
    nameX += icon + 10
  }
  ctx.font = font(F, 30, 800)
  const dmgW = ctx.measureText(move.damage).width
  const costIcon = move.cost.length > 4 ? 26 : 30
  const costW = move.cost.length * (costIcon + 5)
  ctx.fillStyle = C.damage
  ctx.textAlign = 'right'
  ctx.fillText(move.damage, ix + iw, cy + M.head / 2)
  ctx.textAlign = 'left'
  let cx = ix + iw - dmgW - 10 - costW
  for (const c of move.cost) {
    drawEnergy(ctx, assets, [c], cx, cy + (M.head - costIcon) / 2, costIcon)
    cx += costIcon + 5
  }
  fitFont(ctx, F, move.name, ix + iw - dmgW - 18 - costW - nameX, 27, 16, 800)
  ctx.fillStyle = C.text
  ctx.fillText(move.name, nameX, cy + M.head / 2)
  cy += M.head + 12

  ctx.font = font(F, M.body, 500)
  if (layout.base) {
    drawRich(ctx, assets, layout.base, ix, cy, M.line, C.sub)
    cy += layout.base.height + 8
  }
  move.groups.forEach((g, i) => {
    const l = layout.groups[i]
    g.faces.forEach((face, k) => {
      const img = assets.faces[face]
      if (img) ctx.drawImage(img, ix + k * (M.faceIcon + 4), cy, M.faceIcon, M.faceIcon)
    })
    ctx.font = font(F, M.body, 500)
    if (l.side) drawRich(ctx, assets, l.text, ix + l.facesW + 12, cy + Math.max(0, (M.faceIcon - M.line) / 2), M.line, C.sub)
    else drawRich(ctx, assets, l.text, ix, cy + M.faceIcon + 6, M.line, C.sub)
    cy += l.height + 8
  })

  // 能量檢定成功率：靠右下
  if (move.rateText) {
    const color = move.rate >= 0.8 ? C.good : move.rate >= 0.5 ? C.mid : C.low
    const by = py + ph - M.inPad - M.rate / 2
    ctx.font = font(F, M.rate, 800)
    ctx.fillStyle = color
    ctx.textAlign = 'right'
    ctx.fillText(move.rateText, ix + iw, by)
    ctx.textAlign = 'left'
    ctx.font = font(F, 18, 600)
    ctx.fillStyle = C.muted
    ctx.fillText(rateLabel, ix, by + 8)
  }
}
