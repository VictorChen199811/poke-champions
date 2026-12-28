import '@fontsource/barlow-condensed/latin-900-italic.css'
import { localizedName } from './localizedName'
import { CARD_WIDTH, CARD_HEIGHT, cardPokemonName, cardStatRows, typeColor, moveTypeOf } from './teamShareCard'

const BASE = '#121931'
const PANEL = '#1b203c'
const WHITE = '#fafbff'
const MUTED = '#b3bdd5'
const RED = '#ea3746'
const GOLD = '#ffc942'
const LINE = '#ffffff26'
const SANS = '"Helvetica Neue", Arial, system-ui, sans-serif'
const DISPLAY = '"Barlow Condensed", Impact, sans-serif'

function font(size, weight = 700, display = false) {
  return display ? `italic 900 ${size}px ${DISPLAY}` : `${weight} ${size}px ${SANS}`
}

// 單行文字保留完整內容；遇到長隊名、英文招式或 ID 時限制在各自欄寬內。
function text(ctx, value, x, y, style, color = WHITE, maxWidth = CARD_WIDTH) {
  ctx.font = style
  ctx.fillStyle = color
  ctx.fillText(value, x, y, maxWidth)
  return Math.min(maxWidth, ctx.measureText(value).width)
}

function box(ctx, x, y, w, h, color, radius = 0) {
  ctx.fillStyle = color
  ctx.beginPath()
  if (radius && ctx.roundRect) ctx.roundRect(x, y, w, h, radius)
  else ctx.rect(x, y, w, h)
  ctx.fill()
}

function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, 2 * Math.PI)
  ctx.fill()
}

function stripe(ctx, x, y, width, height, skew, color) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + width, y)
  ctx.lineTo(x + width - skew, y + height)
  ctx.lineTo(x - skew, y + height)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function dots(ctx, x, y, w, h, color) {
  ctx.fillStyle = color
  ctx.beginPath()
  for (let dx = 4; dx < w; dx += 8) {
    for (let dy = 4; dy < h; dy += 8) {
      ctx.moveTo(x + dx + 1, y + dy)
      ctx.arc(x + dx, y + dy, 1, 0, Math.PI * 2)
    }
  }
  ctx.fill()
}

// 共用首頁的精靈球浮水印。
function watermark(ctx, x, y, r) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(-0.4)
  ctx.strokeStyle = '#ffffff42'
  for (const [radius, width] of [[r, 4], [r + 8, 1.5], [r * 0.27, r * 0.08]]) {
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (const left of [-r, r * 0.31]) box(ctx, left, -r * 0.08, r * 0.69, r * 0.16, ctx.strokeStyle)
  ctx.restore()
}

function header(ctx, { title, formatLabel, teamId, t }, poster) {
  const y = poster ? 42 : 35
  if (!poster) {
    stripe(ctx, 875, 0, 4, 70, 24, RED)
    stripe(ctx, 884, 0, 9, 70, 24, RED)
    const gradient = ctx.createLinearGradient(890, 0, CARD_WIDTH, 70)
    gradient.addColorStop(0, RED)
    gradient.addColorStop(1, '#bd1136')
    stripe(ctx, 900, 0, 350, 70, 24, gradient)
    ctx.save()
    ctx.clip()
    dots(ctx, 874, 0, 326, 70, '#370b2644')
    watermark(ctx, 1010, 42, 102)
    ctx.restore()
  }
  for (const [x, w] of [[38, 12], [53, 7], [63, 3]]) stripe(ctx, x, y - 15, w, 31, 10, RED)
  let right = poster ? 885 : 827
  for (const label of [teamId && t('teamShareCard.cardTeamId') + ' ' + teamId, formatLabel]) {
    if (!label) continue
    ctx.font = font(17)
    const width = Math.min(258, ctx.measureText(label).width) + 24
    box(ctx, right - width, y - 16, width, 32, '#313a5c', 7)
    text(ctx, label, right - width + 12, y, ctx.font, WHITE, width - 24)
    right -= width + 10
  }
  ctx.save()
  ctx.translate(75, y)
  ctx.transform(1, 0, -0.12, 1, 0, 0)
  const width = right - 86
  ctx.font = font(poster ? 37 : 34, 900)
  const size = Math.max(22, Math.min(poster ? 37 : 34, 34 * width / ctx.measureText(title).width))
  text(ctx, title, 0, 0, font(size, 900), WHITE, width)
  ctx.restore()

  ctx.save()
  ctx.translate(944, y)
  ctx.rotate(-0.35)
  circle(ctx, 0, 0, 13.5, WHITE)
  if (poster) {
    circle(ctx, 0, 0, 11.5, BASE)
    ctx.fillStyle = RED
    ctx.beginPath()
    ctx.arc(0, 0, 11.5, Math.PI, 2 * Math.PI)
    ctx.fill()
  }
  box(ctx, -12, -1.3, 24, 2.6, poster ? WHITE : '#ce1f39')
  circle(ctx, 0, 0, 5.5, poster ? WHITE : '#ce1f39')
  circle(ctx, 0, 0, 3.5, poster ? BASE : WHITE)
  ctx.restore()
  const face = font(34, 900, true)
  const first = text(ctx, 'POKÉ', 967, y, face, WHITE, 61)
  text(ctx, 'CHAMPIONS', 972 + first, y, face, poster ? '#ff534d' : WHITE, 202 - first)
}

function badge(ctx, type, label, x, y, size = 14) {
  ctx.font = font(size, 800)
  const w = ctx.measureText(label).width + 18
  const { bg, fg } = typeColor(type)
  box(ctx, x, y - size / 2 - 5, w, size + 10, bg, 6)
  text(ctx, label, x + 9, y, ctx.font, fg)
  return w
}

function footer(ctx, weaknesses, t) {
  const y = 645
  ctx.strokeStyle = '#ff7778'
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(36, y - 9)
  ctx.lineTo(46, y + 8)
  ctx.lineTo(26, y + 8)
  ctx.closePath()
  ctx.stroke()
  text(ctx, '!', 34, y + 2, font(13), ctx.strokeStyle)
  const label = t(weaknesses.length ? 'teamShareCard.cardWeakness' : 'teamShareCard.cardNoWeakness')
  let x = 67 + text(ctx, label, 55, y, font(16))
  for (const { type, count } of weaknesses) {
    x += badge(ctx, type, t('pokemon.types.' + type) + ' ×' + count, x, y, 15) + 8
  }
  ctx.textAlign = 'right'
  text(ctx, 'victorpoke-champions.com', CARD_WIDTH - 26, y, font(17))
  ctx.textAlign = 'left'
}

function portrait(ctx, m, poster, index) {
  const color = m ? typeColor(m.types[0]).bg : '#303955'
  ctx.save()
  if (!poster) stripe(ctx, 166, 0, 4, 170, 52, color)
  ctx.beginPath()
  if (poster) {
    ctx.moveTo(index === 0 ? 0 : 20, 0)
    ctx.lineTo(216, 0)
    ctx.lineTo(index === 5 ? 200 : 176, 249)
    ctx.lineTo(-20, 249)
  } else {
    ctx.moveTo(0, 0)
    ctx.lineTo(162, 0)
    ctx.lineTo(110, 170)
    ctx.lineTo(0, 170)
  }
  ctx.clip()
  box(ctx, -24, 0, 250, 250, color)
  const tint = ctx.createLinearGradient(0, 0, 120, poster ? 249 : 170)
  tint.addColorStop(0, poster ? '#ffffff83' : '#ffffff35')
  tint.addColorStop(1, poster ? '#12193126' : '#12193180')
  box(ctx, -24, 0, 250, 250, tint)
  dots(ctx, -24, 0, 250, 250, '#12193126')
  if (poster) watermark(ctx, 100, 125, 93)
  else watermark(ctx, 67, 85, 71)
  ctx.restore()
}

function artwork(ctx, m, image, item, poster) {
  if (image) {
    const size = poster ? 202 : 146
    const x = (poster ? 100 : 77) - size / 2
    const y = (poster ? 122 : 85) - size / 2
    ctx.save()
    // 四方向白邊與下方投影，使用 shadow 而非 Safari 未完整支援的 filter。
    ctx.shadowColor = '#0a102e55'
    ctx.shadowOffsetY = 10
    ctx.drawImage(image, x, y, size, size)
    ctx.shadowColor = WHITE
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) {
      ctx.shadowOffsetX = dx
      ctx.shadowOffsetY = dy
      ctx.drawImage(image, x, y, size, size)
    }
    ctx.restore()
  }
  if (item) {
    const x = poster ? 166 : 132
    const y = poster ? 237 : 140
    circle(ctx, x, y, 21, poster ? WHITE : '#626b8a')
    circle(ctx, x, y, 19, BASE)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(item, x - 16, y - 16, 32, 32)
    ctx.imageSmoothingEnabled = true
  }
  if (m.isMega) {
    const x = poster ? 24 : 0
    stripe(ctx, x, 0, 56, 23, 7, GOLD)
    text(ctx, 'MEGA', x + 9, 12, font(17, 900, true), BASE, 34)
  }
}

function stats(ctx, rows, poster, t) {
  if (!rows.length) return
  if (poster) {
    const height = rows.length === 1 ? 30 : 42
    box(ctx, 0, 500 - height / 2, 172, height, BASE, 5)
  }
  else box(ctx, 0, 133, 378, 1, LINE)
  rows.forEach((values, row) => {
    const y = poster ? (rows.length === 1 ? 500 : 490 + 20 * row) : 150
    statRow(ctx, values, y, poster, t)
  })
}

function statRow(ctx, values, y, poster, t) {
  const cell = (poster ? 172 : 378) / values.length
  values.forEach(({ key, points, trend }, i) => {
    const color = trend === 'up' ? '#ff938d' : trend === 'down' ? '#8bbcff' : points ? MUTED : '#909bb8'
    const label = t('teamShareCard.statShort.' + key) + (trend === 'up' ? '↑' : trend === 'down' ? '↓' : '')
    const number = points ? String(points) : '–'
    ctx.font = font(poster ? 15 : 16)
    const valWidth = ctx.measureText(number).width
    ctx.font = font(poster ? 13 : 14)
    const labelWidth = Math.min(cell - valWidth - 7, ctx.measureText(label).width)
    const x = i * cell + (poster ? (cell - valWidth - labelWidth - 4) / 2 : 0)
    text(ctx, label, x, y, ctx.font, color, labelWidth)
    text(ctx, number, x + labelWidth + 4, y, font(poster ? 15 : 16), points ? WHITE : color)
  })
}

function details(ctx, m, item, poster, { t, locale, layout }) {
  const rows = cardStatRows(m, layout)
  const width = poster ? 172 : 378
  const name = cardPokemonName(m.pokemon, localizedName(m.pokemon), locale)
  const ability = [localizedName(m.ability), m.nature && t('pokemon.natures.' + m.nature)]
    .filter(Boolean).join(locale === 'en' ? ' · ' : '・')
  const fallbackItem = !item && localizedName(m.heldItem)
  const types = m.types.map(type => ({ type, label: t('pokemon.types.' + type) }))
  ctx.font = font(14, 800)
  const badgeWidth = types.reduce((sum, { label }) => sum + ctx.measureText(label).width + 23, 0)
  let x = poster ? 0 : width - badgeWidth + 5
  for (const { type, label } of types) {
    x += badge(ctx, type, label, x, poster ? 310 : 25) + 5
  }
  text(ctx, name, 0, poster ? 277 : 25, font(poster ? 21 : 23, 800), WHITE, poster ? width : width - badgeWidth - 5)
  if (poster && fallbackItem) {
    box(ctx, 0, 220, width, 25, BASE, 6)
    text(ctx, fallbackItem, 8, 233, font(14), WHITE, width - 16)
  }
  const sub = !poster && fallbackItem ? [ability, fallbackItem].filter(Boolean).join(' · ') : ability
  text(ctx, sub, 0, poster ? 338 : 53, font(poster ? 14 : 15, 500), MUTED, width)
  if (poster) box(ctx, 0, 358, width, 1, LINE)
  m.moves.forEach((move, i) => {
    const left = poster ? 0 : (i % 2) * 194
    const step = rows.length ? 28 : 35
    const y = poster ? 377 + step * i : 82 + Math.floor(i / 2) * step
    stripe(ctx, left + 4, y - 7, 5, 15, 3, typeColor(moveTypeOf(move)).bg)
    text(ctx, move ? localizedName(move) : '—', left + 14, y, font(poster ? 16 : 17, 600),
      move ? WHITE : MUTED, poster ? 158 : 170)
  })
  stats(ctx, rows, poster, t)
}

function arenaGrid(ctx, options) {
  options.members.forEach((m, i) => {
    ctx.save()
    ctx.translate(22 + (i % 2) * 585, 82 + Math.floor(i / 2) * 181)
    box(ctx, 0, 0, 571, 170, PANEL, 12)
    ctx.clip()
    if (m) {
      portrait(ctx, m, false)
      artwork(ctx, m, options.art[i], options.itemArt[i], false)
      ctx.translate(176, 0)
      details(ctx, m, options.itemArt[i], false, options)
      ctx.translate(-176, 0)
    }
    ctx.strokeStyle = m?.isMega ? GOLD : '#333c5b'
    ctx.lineWidth = 2
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(0, 0, 571, 170, 12)
    else ctx.rect(0, 0, 571, 170)
    ctx.stroke()
    ctx.restore()
  })
}

function lineup(ctx, options) {
  ctx.save()
  ctx.translate(0, 83)
  box(ctx, 0, 249, CARD_WIDTH, 280, PANEL)
  // 先畫完整背景，立繪才能跨過相鄰的斜切邊界。
  options.members.forEach((m, i) => {
    ctx.save()
    ctx.translate(i * 200, 0)
    portrait(ctx, m, true, i)
    if (i) box(ctx, 0, 265, 1, 250, LINE)
    ctx.restore()
  })
  options.members.forEach((m, i) => {
    if (!m) return
    ctx.save()
    ctx.translate(i * 200, 0)
    artwork(ctx, m, options.art[i], options.itemArt[i], true)
    ctx.translate(14, 0)
    details(ctx, m, options.itemArt[i], true, options)
    ctx.restore()
  })
  box(ctx, 0, 529, CARD_WIDTH, 3, RED)
  ctx.restore()
}

/** 以 1200 × 675 邏輯座標排版，兩版共用標題、弱點、圖像與資料欄位。 */
export function drawTeamShareCard(ctx, options) {
  const poster = options.layout === 'poster'
  ctx.textBaseline = 'middle'
  box(ctx, 0, 0, CARD_WIDTH, CARD_HEIGHT, BASE)
  dots(ctx, 0, 0, CARD_WIDTH, CARD_HEIGHT, '#ffffff14')
  header(ctx, options, poster)
  if (poster) lineup(ctx, options)
  else arenaGrid(ctx, options)
  footer(ctx, options.weaknesses, options.t)
}
