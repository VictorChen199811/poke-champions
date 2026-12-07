#!/usr/bin/env node
// 從 PLAKORO 官方「商品情報」抓取商品清單與各商品的內容，並把商品主圖下載到 public/images/products/。
// 用法：npm run import-products          （只抓資料，已存在的圖片不重抓）
//       npm run import-products -- --refresh-images   （圖片全部重新下載）
//       npm run import-products -- --gallery-only     （不重抓商品資料，只補商品照片）

import { writeFile, mkdir, access, readFile, readdir, unlink } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'src/data/products.json')
const IMAGE_DIR = resolve(ROOT, 'public/images/products')
const SITE = 'https://bandai-hobby.net/site/pokemon/plakoro/'
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,image/webp,*/*',
  'Accept-Language': 'ja,en;q=0.8',
}
const REFRESH_IMAGES = process.argv.includes('--refresh-images')
const GALLERY_ONLY = process.argv.includes('--gallery-only')
const GALLERY_DIR = resolve(IMAGE_DIR, 'gallery')
// 要另外下載商品照片（內容物、骰子與卡片的實拍）的分類；之後要擴大範圍在這裡加
const GALLERY_CATEGORIES = ['start']
const GALLERY_SIZE = 1200
const run = promisify(execFile)

// 官方分類名稱 → 站內代碼
const CATEGORIES = {
  スタートセット: 'start',
  たんけんボックス: 'explore',
  進化セット: 'evolution',
  テラスタルセット: 'tera',
  周辺グッズ: 'goods',
}
// 「内容」裡的品項名稱 → 站內代碼（顯示時再翻成各語言）
const CONTENT_ITEMS = {
  キャラコロ: 'charDie',
  エネコロ: 'energyDie',
  カスタムチップ: 'chip',
  キャラカード: 'charCard',
  ワザカード: 'moveCard',
  ライフカウンター: 'lifeCounter',
  'プレイシート＆取扱説明書': 'playSheetManual',
  プレイシート: 'playSheet',
  取扱説明書: 'manual',
  進化サイコロ: 'evolutionDie',
  '4連カードスリーブ': 'cardSleeve',
  ケース: 'case',
  ダイストレイ: 'diceTray',
  バトルフィールド: 'battleField',
}
// 周邊商品名稱裡的顏色
const COLORS = { グリーン: 'green', ブルー: 'blue', レッド: 'red', イエロー: 'yellow' }

const cards = JSON.parse(await readFile(resolve(ROOT, 'src/data/cards.json'), 'utf8'))
const moveOwner = new Map(cards.moves.map((m) => [m.id, m.pokemon]))
// 名稱較長的排前面，「フシギバナ」才不會被當成別的名字的一部分
const pokemonByName = new Map(cards.pokemon.map((p) => [p.nameJa, p.id]).sort((a, b) => b[0].length - a[0].length))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const text = (html) => html.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[ \t　]+/g, ' ').trim()

async function get(path) {
  const res = await fetch(SITE + path, { headers: HEADERS })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res
}

/** 「2026年07月18日 (土)」「2027年1月発売予定」→ 可排序的日期與精確度 */
function parseRelease(raw) {
  const day = raw.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/)
  if (day) return { raw, date: `${day[1]}-${day[2].padStart(2, '0')}-${day[3].padStart(2, '0')}`, precision: 'day' }
  const month = raw.match(/(\d{4})年(\d{1,2})月/)
  if (month) return { raw, date: `${month[1]}-${month[2].padStart(2, '0')}`, precision: 'month' }
  return { raw, date: null, precision: 'unknown' }
}

/** 「990円（税込）」→ 含稅價（日圓）；沒有標價的回傳 null */
function parsePrice(raw) {
  const m = raw.match(/([\d,]+)\s*円/)
  return m ? Number(m[1].replace(/,/g, '')) : null
}

/** 「・キャラコロ×1 ・エネコロ×3 …」→ [{ item, count }]；認不得的品項保留原文 */
function parseContents(raw) {
  return raw
    // 官方有些品項之間漏了「・」，只用空白隔開（例如「エネコロ×5 進化サイコロ×1」）
    .split(/[・\n]|(?<=[×x]\d+)\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^(.*?)\s*[×x]\s*(\d+)$/)
      const name = (m ? m[1] : s).trim()
      const count = m ? Number(m[2]) : 1
      // 「キャラコロ ピカチュウ (クリアカラー)」：指定寶可夢與材質的角色骰
      const die = name.match(/^キャラコロ\s+(.+?)\s*[（(]クリアカラー[)）]$/)
      if (die) return { item: 'charDie', nameJa: name, count, pokemon: pokemonByName.get(die[1]) ?? null, finish: 'clear' }
      return { item: CONTENT_ITEMS[name] ?? null, nameJa: name, count }
    })
}

/**
 * 從商品名稱拆出結構，顯示時用各語言的詞組回去，不必逐一翻譯商品名。
 * 例：「プラコロ スタートセット フシギダネ 01」→ { no: '01', featured: ['bulbasaur'] }
 *     「プラコロ ケース（ブルー）」→ { goods: 'case', color: 'blue' }
 */
function parseName(product) {
  const name = product.nameJa.replace(/\s+/g, ' ')
  const featured = [...pokemonByName.keys()].filter((n) => name.includes(n)).map((n) => pokemonByName.get(n))
  if (product.category === 'goods') {
    const color = Object.keys(COLORS).find((c) => name.includes(c))
    const goods = name.includes('DXケース') ? 'dxCase' : name.includes('ケース') ? 'case' : name.includes('ダイストレイ') ? 'diceTray' : null
    return { goods, color: color ? COLORS[color] : null, featured }
  }
  return { no: (name.match(/(\d{2})(?!.*\d)/) || [])[1] ?? null, deluxe: name.includes('DX'), featured }
}

function parseList(html) {
  return html
    .split('<li class="p-products__listItem">')
    .slice(1)
    .map((block) => {
      const id = (block.match(/href="\.\.\/products\/([^/"]+)\/?"/) || [])[1]
      const categories = [...block.matchAll(/<p class="c-item__category[^"]*">([\s\S]*?)<\/p>/g)].map((m) => text(m[1]))
      const meta = Object.fromEntries(
        [...block.matchAll(/c-item__metaItemTitle">([\s\S]*?)<\/h4>\s*<p class="c-item__metaItemText">([\s\S]*?)<\/p>/g)].map((m) => [text(m[1]), text(m[2])]),
      )
      const category = categories.map((c) => CATEGORIES[c]).find(Boolean)
      if (!id || !category) throw new Error(`商品清單結構改變：${id} ${categories.join('/')}`)
      return {
        id,
        nameJa: text((block.match(/<h3 class="c-item__text">([\s\S]*?)<\/h3>/) || [])[1] || ''),
        category,
        // 分類以外的標籤，例如「特別商品」
        tagsJa: categories.filter((c) => !CATEGORIES[c]),
        release: parseRelease(meta['発売日'] ?? ''),
        priceTaxIncluded: parsePrice(meta['メーカー希望小売価格'] ?? ''),
        image: (block.match(/<img src="\.\.\/images\/products\/([^"]+)"/) || [])[1] ?? null,
      }
    })
}

async function fetchDetail(product) {
  const html = await (await get(`products/${product.id}/`)).text()
  const metas = Object.fromEntries(
    [...html.matchAll(/p-productsDetail__dataMetaItemTitle">([\s\S]*?)<\/h3>\s*<p class="p-productsDetail__dataMetaItemText">([\s\S]*?)<\/p>/g)].map((m) => [text(m[1]), text(m[2])]),
  )
  return {
    contents: metas['内容'] ? parseContents(metas['内容']) : [],
    // 內含招式卡的代碼，和 cards.json 的招式 id 相同；用來連到圖鑑
    moveIds: [...new Set([...html.matchAll(/images\/products\/([a-z0-9]+)\/(\d+)\/img_wazacard(\d+)\.webp/g)].map((m) => `${m[1]}-${m[2]}-${m[3]}`))],
    // 角色骰的圖片路徑（骰子圖鑑用）
    diceImages: [...new Set([...html.matchAll(/src="\.\.\/\.\.\/images\/products\/([^"]*img_carakoro[^"]*)"/g)].map((m) => m[1]))],
    officialUrl: `${SITE}products/${product.id}/`,
    hobbyUrl: (html.match(/href="(https:\/\/[^"]*bandai-hobby\.net\/item\/[^"]+)"/) || [])[1] ?? null,
  }
}

async function downloadImage(product) {
  if (!product.image) return null
  const file = `${product.id}.webp`
  const target = resolve(IMAGE_DIR, file)
  if (!REFRESH_IMAGES) {
    try {
      await access(target)
      return file
    } catch {
      // 還沒下載過
    }
  }
  const res = await get(`images/products/${product.image}`)
  if (!(res.headers.get('content-type') || '').startsWith('image/')) throw new Error(`${product.image} 不是圖片`)
  await writeFile(target, Buffer.from(await res.arrayBuffer()))
  await sleep(200)
  return file
}

/**
 * 商品照片：官方 HOBBY SITE 商品頁上的幾張實拍（內容物一覽、骰子與卡片等）。
 * 那裡的圖片網址帶有時效簽章，不能直接連，所以下載後縮成 WebP 存在自己這邊。
 * 回傳相對於 images/products/ 的路徑清單；已經下載過就直接沿用。
 */
async function downloadGallery(product) {
  if (!product.hobbyUrl || !GALLERY_CATEGORIES.includes(product.category)) return product.gallery ?? []
  const existing = (await readdir(GALLERY_DIR)).filter((f) => f.startsWith(`${product.id}-`)).sort()
  if (existing.length && !REFRESH_IMAGES) return existing.map((f) => `gallery/${f}`)
  const res = await fetch(product.hobbyUrl, { headers: HEADERS })
  if (!res.ok) throw new Error(`${product.hobbyUrl}: HTTP ${res.status}`)
  const html = await res.text()
  // 同一張圖可能出現不只一次，用路徑去重
  const urls = new Map()
  // 只取商品照片輪播裡「放大」用的連結（<a href>）；頁面下方「相關商品」的縮圖是 <img>，不算
  for (const m of html.matchAll(/<a[^>]*href="(https:\/\/[^"]+\/hobby\/jp\/product\/[^"?]+\.(?:jpe?g|png|webp)\?[^"]*)"/g)) {
    const url = m[1].replaceAll('&amp;', '&')
    const key = url.split('?')[0]
    if (!urls.has(key)) urls.set(key, url)
  }
  const files = []
  for (const [i, url] of [...urls.values()].entries()) {
    const img = await fetch(url, { headers: HEADERS })
    if (!img.ok || !(img.headers.get('content-type') || '').startsWith('image/')) throw new Error(`${product.id} 的第 ${i + 1} 張商品照片下載失敗`)
    const raw = resolve(GALLERY_DIR, `${product.id}-${i + 1}.src`)
    const file = `${product.id}-${i + 1}.webp`
    await writeFile(raw, Buffer.from(await img.arrayBuffer()))
    const args = [raw, '-resize', `${GALLERY_SIZE}x${GALLERY_SIZE}>`, '-quality', '80', resolve(GALLERY_DIR, file)]
    // ImageMagick 7 的指令是 magick，6（多數 Linux 套件庫）是 convert
    await run('magick', args).catch(() => run('convert', args))
    await unlink(raw)
    files.push(`gallery/${file}`)
    await sleep(200)
  }
  return files
}

await mkdir(IMAGE_DIR, { recursive: true })
await mkdir(GALLERY_DIR, { recursive: true })

if (GALLERY_ONLY) {
  const data = JSON.parse(await readFile(OUT, 'utf8'))
  for (const product of data.products) {
    product.gallery = await downloadGallery(product)
    if (product.gallery.length) console.log(`${product.id}: ${product.gallery.length} 張`)
    else delete product.gallery
  }
  await writeFile(OUT, JSON.stringify(data, null, 1) + '\n')
  process.exit(0)
}


const first = await (await get('products/?page=1')).text()
const pages = Math.max(1, ...[...first.matchAll(/[?&]page=(\d+)/g)].map((m) => +m[1]))
const products = parseList(first)
for (let p = 2; p <= pages; p++) {
  await sleep(300)
  products.push(...parseList(await (await get(`products/?page=${p}`)).text()))
}

const unknownItems = new Set()
for (const product of products) {
  await sleep(300)
  Object.assign(product, await fetchDetail(product), parseName(product))
  // DX 啟程套組的卡片和啟程套組 04／05／06 相同，官方商品頁用的是另一組圖檔路徑，
  // 對不到卡片資料的代碼就不保留（該商品改用名稱裡的寶可夢）
  product.moveIds = product.moveIds.filter((id) => moveOwner.has(id))
  product.pokemon = [...new Set(product.moveIds.map((id) => moveOwner.get(id)))]
  product.image = await downloadImage(product)
  const gallery = await downloadGallery(product)
  if (gallery.length) product.gallery = gallery
  for (const c of product.contents) if (!c.item) unknownItems.add(c.nameJa)
}

if (new Set(products.map((p) => p.id)).size !== products.length) throw new Error('商品 id 重複')

await writeFile(OUT, JSON.stringify({ source: `${SITE}products/`, fetchedAt: new Date().toISOString().slice(0, 10), products }, null, 1) + '\n')
console.log(`商品 ${products.length} 項`)
for (const [k, n] of Object.entries(products.reduce((a, p) => ({ ...a, [p.category]: (a[p.category] || 0) + 1 }), {}))) console.log(`  ${k}: ${n}`)
if (unknownItems.size) console.log(`未對應的內容物名稱：${[...unknownItems].join('、')}`)
