#!/usr/bin/env node
// 每週「雙打配招變化」資訊圖產生器
//
// 資料：後端 GET /api/meta/ranked/changes（Battle Data 排位快照，最新 vs 7 天前）
// 用法：
//   node scripts/weekly-changes/render.mjs --input changes.json --out out/ [--lang zh,ja]
//   POKE_API_KEY=... node scripts/weekly-changes/render.mjs --api https://<backend>/api/meta/ranked/changes --out out/
// 需要 Playwright（`npm i -D playwright` 或全域安裝後 NODE_PATH=$(npm root -g)）與 CJK 字型（Noto Sans CJK）。
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { getPokemonImageUrl } from '../../src/utils/pokemonImage.js'

const require = createRequire(import.meta.url)
const SITE = 'victorpoke-champions.com'
const ITEM_SPRITE = (slug) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${slug}.png`
const ARTWORK_FALLBACK = (dex) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${dex}.png`

const T = {
  zh: {
    font: "'Noto Sans CJK TC','Noto Sans TC',sans-serif",
    mode: { double: '雙打', single: '單打' },
    title: (m) => `${m}配招週報`,
    sub: (top) => `排位 TOP${top}・招式／道具採用率變化`,
    topItem: '道具第 1 名換人了',
    newTop: '新的第 1 名',
    moves: '招式',
    items: '道具',
    up: '上升',
    down: '下降',
    rank: (r) => `第${r}名`,
    out: '榜外',
    none: '本週沒有變化超過 ±{t} 的項目',
    more: (n) => `另有 ${n} 項`,
    note: (t) => `數字為採用率（%）的差距，只列出變動 ${t} 個百分點以上的項目。「榜外」表示該週未列入來源資料。`,
    src: '資料來源：',
    foot: (a, b) => `${a} 與 ${b} 比較`,
    unofficial: '非官方・玩家自製',
    sample: '範例資料',
  },
  ja: {
    font: "'Noto Sans CJK JP','Noto Sans JP',sans-serif",
    mode: { double: 'ダブル', single: 'シングル' },
    title: (m) => `${m} 採用率週報`,
    sub: (top) => `ランクマッチ TOP${top}・技／持ち物の採用率の変化`,
    topItem: '持ち物の1位が交代',
    newTop: '新1位',
    moves: '技',
    items: '持ち物',
    up: 'アップ',
    down: 'ダウン',
    rank: (r) => `${r}位`,
    out: '圏外',
    none: '±{t} 以上の変化はありませんでした',
    more: (n) => `ほか ${n} 件`,
    note: (t) => `数字は採用率（%）の差。${t}ポイント以上動いたものだけを掲載。「圏外」はその週のデータに載っていないことを示します。`,
    src: 'データ：',
    foot: (a, b) => `${a} と ${b} を比較`,
    unofficial: '非公式・ファンメイド',
    sample: 'サンプルデータ',
  },
}

function args() {
  const a = process.argv.slice(2)
  const o = { lang: 'zh,ja', out: '.' }
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1]
  return o
}

async function loadData(o) {
  if (o.input) return JSON.parse(fs.readFileSync(o.input, 'utf8'))
  if (!o.api) throw new Error('需要 --input 或 --api')
  const headers = process.env.POKE_API_KEY ? { 'X-Api-Key': process.env.POKE_API_KEY } : {}
  const res = await fetch(o.api, { headers })
  if (!res.ok) throw new Error(`API ${res.status}`)
  const body = await res.json()
  if (!body.current) throw new Error(body.message || 'API 沒有回傳比較結果')
  return body
}

// 圖片先抓下來轉成 data URI，避免截圖時外部圖片還沒載入；抓不到就用備援或留白
const imgCache = new Map()
async function dataUri(urls) {
  for (const url of urls.filter(Boolean)) {
    if (imgCache.has(url)) return imgCache.get(url)
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      const uri = `data:${res.headers.get('content-type') || 'image/png'};base64,${buf.toString('base64')}`
      imgCache.set(url, uri)
      return uri
    } catch {
      /* 換下一個 */
    }
  }
  return null
}

function speciesImg(s) {
  if (!s?.nationalDexNumber) return Promise.resolve(null)
  const p = { nationalDexNumber: s.nationalDexNumber, formId: s.formId, apiName: s.speciesId, mega: s.mega }
  return dataUri([getPokemonImageUrl(p), ARTWORK_FALLBACK(s.nationalDexNumber)])
}
const itemImg = (it) => dataUri([it?.id && ITEM_SPRITE(it.id)])

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const nm = (o, lang) => (lang === 'ja' ? o?.ja || o?.zh : o?.zh || o?.ja) || o?.en || ''
const pct = (v, t) => (v == null ? t.out : `${v.toFixed(1)}%`)
const sign = (d) => (d > 0 ? `+${d.toFixed(1)}` : `−${Math.abs(d).toFixed(1)}`)

function fmtDate(iso, tz = 'Asia/Taipei') {
  const d = new Date(iso)
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: 'numeric', day: 'numeric' }).formatToParts(d)
  return `${p.find((x) => x.type === 'month').value}/${p.find((x) => x.type === 'day').value}`
}

async function changeRow(c, kind, lang, t) {
  const [simg, iimg] = await Promise.all([speciesImg(c.species), kind === 'item' ? itemImg(c.item) : null])
  const label = nm(c[kind], lang)
  return `<div class="row ${c.delta > 0 ? 'up' : 'down'}">
    <div class="sp">${simg ? `<img src="${simg}">` : ''}</div>
    <div class="txt"><small>${esc(t.rank(c.species.rank))}・${esc(nm(c.species, lang))}</small>
      <b>${iimg ? `<img class="ii" src="${iimg}">` : ''}${esc(label)}</b></div>
    <div class="num"><b>${sign(c.delta)}</b><small>${pct(c.before, t)} → ${pct(c.after, t)}</small></div>
  </div>`
}

async function column(list, total, kind, dir, lang, t, threshold) {
  const rows = await Promise.all(list.map((c) => changeRow(c, kind, lang, t)))
  const empty = rows.length ? '' : `<div class="empty">${esc(t.none.replace('{t}', threshold))}</div>`
  const more = total > list.length ? `<div class="more">${esc(t.more(total - list.length))}</div>` : ''
  return `<div class="col"><div class="colh ${dir}">${dir === 'up' ? '▲' : '▼'} ${esc(dir === 'up' ? t.up : t.down)}</div>${rows.join('')}${empty}${more}</div>`
}

async function section(title, block, kind, lang, t, threshold) {
  if (!block) return ''
  return `<h2>${esc(title)}</h2><div class="cols">
    ${await column(block.up, block.totalUp, kind, 'up', lang, t, threshold)}
    ${await column(block.down, block.totalDown, kind, 'down', lang, t, threshold)}</div>`
}

async function topItems(list, lang, t) {
  if (!list?.length) return ''
  const cards = await Promise.all(
    list.map(async (c) => {
      const [simg, a, b] = await Promise.all([speciesImg(c.species), itemImg(c.before), itemImg(c.after)])
      return `<div class="swap">
        <div class="sp big">${simg ? `<img src="${simg}">` : ''}</div>
        <div class="who"><small>${esc(t.rank(c.species.rank))}</small><b>${esc(nm(c.species, lang))}</b></div>
        <div class="it old">${a ? `<img src="${a}">` : ''}<div><b>${esc(nm(c.before, lang))}</b><small>${pct(c.beforeRate, t)}</small></div></div>
        <div class="arrow">→</div>
        <div class="it new">${b ? `<img src="${b}">` : ''}<div><b>${esc(nm(c.after, lang))}</b><small>${pct(c.afterRate, t)}・${esc(t.newTop)}</small></div></div>
      </div>`
    }),
  )
  return `<h2>${esc(t.topItem)}</h2>${cards.join('')}`
}

const CSS = (font) => `
*{box-sizing:border-box;margin:0;padding:0}
body{width:1080px;font-family:${font};background:#f7f4f6;color:#1f2230}
.wrap{position:relative;padding:56px 56px 36px;background:radial-gradient(circle at 100% 0%,#ffd9dc 0,transparent 38%),radial-gradient(circle at 0% 100%,#e4e6ff 0,transparent 40%)}
.top{display:flex;justify-content:space-between;align-items:center}
.brand{display:flex;align-items:center;gap:12px;font-weight:900;font-size:26px}
.ball{width:34px;height:34px;border-radius:50%;border:4px solid #1f2230;background:linear-gradient(#d9363e 0 45%,#1f2230 45% 55%,#fff 55%);position:relative}
.ball:after{content:'';position:absolute;left:50%;top:50%;width:11px;height:11px;margin:-5.5px;border-radius:50%;background:#fff;border:3px solid #1f2230}
.season{font-size:22px;font-weight:700;color:#5d6375;background:#fff;border-radius:999px;padding:6px 18px;box-shadow:0 2px 8px rgba(31,34,48,.08)}
h1{font-size:64px;font-weight:900;margin-top:26px;letter-spacing:1px;line-height:1.1}
.range{display:flex;align-items:baseline;gap:18px;margin-top:12px}
.range b{font-size:40px;font-weight:900;color:#d9363e}
.range span{font-size:24px;color:#5d6375;font-weight:500}
h2{font-size:30px;font-weight:900;margin:34px 0 14px;display:flex;align-items:center;gap:12px}
h2:before{content:'';width:10px;height:30px;border-radius:5px;background:#d9363e}
.swap{display:flex;align-items:center;gap:16px;background:#fff;border-radius:22px;padding:14px 22px;margin-bottom:12px;box-shadow:0 6px 18px rgba(31,34,48,.08);border:3px solid #ffd2d5}
.who{width:190px}.who small{display:block;font-size:20px;color:#5d6375;font-weight:700}.who b{font-size:30px;font-weight:900}
.it{display:flex;align-items:center;gap:8px;flex:1}.it img{width:48px;height:48px;image-rendering:pixelated}
.it b{display:block;font-size:26px;font-weight:900}.it small{font-size:20px;color:#5d6375;font-weight:700}
.it.old{opacity:.55}.it.new small{color:#d9363e}
.arrow{font-size:36px;font-weight:900;color:#d9363e}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.colh{font-size:22px;font-weight:900;padding:8px 18px;border-radius:12px;margin-bottom:10px}
.colh.up{background:#ffe1e3;color:#c22a33}.colh.down{background:#e1e6ff;color:#3b49b8}
.row{display:flex;align-items:center;gap:12px;background:#fff;border-radius:18px;padding:10px 16px;margin-bottom:10px;box-shadow:0 4px 12px rgba(31,34,48,.06)}
.sp{width:64px;height:64px;flex:none;display:flex;align-items:center;justify-content:center}
.sp img{max-width:100%;max-height:100%;object-fit:contain}
.sp.big{width:96px;height:96px}
.txt{flex:1;min-width:0}
.txt small{display:block;font-size:18px;color:#5d6375;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.txt b{display:flex;align-items:center;gap:4px;font-size:24px;letter-spacing:-.5px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ii{width:34px;height:34px;image-rendering:pixelated}
.num{text-align:right;flex:none}
.num b{display:block;font-size:34px;font-weight:900;line-height:1.1}
.num small{font-size:16px;color:#5d6375;font-weight:700}
.up .num b{color:#d9363e}.down .num b{color:#4a56d6}
.empty,.more{font-size:20px;color:#5d6375;padding:8px 16px;font-weight:700}
.note{font-size:18px;color:#5d6375;margin-top:22px;line-height:1.5}
.foot{background:#1f2230;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:22px 56px}
.foot b{font-size:28px;letter-spacing:.5px;white-space:nowrap}
.foot span{display:block;color:#aab0c4;font-size:18px;text-align:right;line-height:1.5}
.sample{position:absolute;right:56px;top:136px;transform:rotate(6deg);border:4px solid #d9363e;color:#d9363e;font-size:30px;font-weight:900;padding:4px 18px;border-radius:12px;background:rgba(255,255,255,.8)}
`

async function html(d, lang) {
  const t = T[lang]
  const mode = t.mode[d.battleMode] || d.battleMode
  const a = fmtDate(d.base.computedAt)
  const b = fmtDate(d.current.computedAt)
  const th = d.thresholdPoints
  const season = d.current.season && d.base.season && d.current.season !== d.base.season
    ? `${d.base.season} → ${d.current.season}` : d.current.season || ''
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS(t.font)}</style></head><body>
  <div class="wrap">
    <div class="top"><div class="brand"><div class="ball"></div>Poké Champions</div>${season ? `<div class="season">${esc(season)}</div>` : ''}</div>
    ${d.sample ? `<div class="sample">${esc(t.sample)}</div>` : ''}
    <h1>${esc(t.title(mode))}</h1>
    <div class="range"><b>${a} → ${b}</b><span>${esc(t.sub(d.top))}</span></div>
    ${await topItems(d.topItemChanges, lang, t)}
    ${await section(t.moves, d.moves, 'move', lang, t, th)}
    ${await section(t.items, d.items, 'item', lang, t, th)}
    <div class="note">${esc(t.note(th))}</div>
  </div>
  <div class="foot"><b>${SITE}</b><span>${esc(t.src)}${esc(d.sourceLabel || 'Pokémon Champions Battle Data')}<br>${esc(t.foot(a, b))}・${esc(t.unofficial)}</span></div>
  </body></html>`
}

async function main() {
  const o = args()
  const d = await loadData(o)
  fs.mkdirSync(o.out, { recursive: true })
  const { chromium } = require('playwright')
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 })
  const stamp = d.current.computedAt.slice(0, 10)
  for (const lang of o.lang.split(',')) {
    const file = path.join(o.out, `${d.battleMode}-${stamp}-${lang}.png`)
    await page.setContent(await html(d, lang), { waitUntil: 'load' })
    await page.screenshot({ path: file, fullPage: true })
    console.log(file)
  }
  await browser.close()
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

