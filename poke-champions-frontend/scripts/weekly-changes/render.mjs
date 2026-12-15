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
import { buildWeeklyChangesHtml } from '../../src/utils/weeklyChangesCard.js'

const require = createRequire(import.meta.url)
const ITEM_SPRITE = (slug) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${slug}.png`
const ARTWORK_FALLBACK = (dex) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${dex}.png`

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
const ART = { species: speciesImg, item: itemImg }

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
    await page.setContent(await buildWeeklyChangesHtml(d, lang, ART), { waitUntil: 'load' })
    await page.screenshot({ path: file, fullPage: true })
    console.log(file)
  }
  await browser.close()
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

