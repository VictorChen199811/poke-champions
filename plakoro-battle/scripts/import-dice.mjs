#!/usr/bin/env node
// 從 PLAKORO 官方「プラコロ一覧」的角色骰分類抓取每一顆角色骰，並把圖片下載到 public/images/dice/。
// 用法：npm run import-dice                         （已存在的圖片不重抓）
//       npm run import-dice -- --refresh-images    （圖片全部重新下載）

import { writeFile, mkdir, access, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'src/data/dice.json')
const IMAGE_DIR = resolve(ROOT, 'public/images/dice')
const THUMB_DIR = resolve(IMAGE_DIR, 'thumb')
const THUMB_SIZE = 360 // 列表用的縮圖；原圖是 1000×1000，只在放大檢視時載入
const run = promisify(execFile)
const SITE = 'https://bandai-hobby.net/site/pokemon/plakoro/'
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,image/webp,*/*',
  'Accept-Language': 'ja,en;q=0.8',
}
const REFRESH_IMAGES = process.argv.includes('--refresh-images')

// 圖說結尾的材質標記 → 站內代碼；沒有標記的是一般不透明的版本
const FINISHES = [
  ['(クリアラメ)', 'glitter'],
  ['(クリア)', 'clear'],
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const cards = JSON.parse(await readFile(resolve(ROOT, 'src/data/cards.json'), 'utf8'))
const pokemonByName = new Map(cards.pokemon.map((p) => [p.nameJa, p.id]))

async function get(path) {
  const res = await fetch(SITE + path, { headers: HEADERS })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res
}

function parsePage(html) {
  const dice = []
  for (const block of html.split('<li class="p-plakorolist__listItem">').slice(1)) {
    // 只看這一格自己的彈窗，後面跟著的是下一格或頁尾
    const dialog = block.slice(0, block.indexOf('</dialog>'))
    const nameJa = (dialog.match(/c-modal__headline">([^<]*)/) || [])[1]?.trim()
    const pokemon = pokemonByName.get(nameJa)
    if (!pokemon) throw new Error(`角色骰清單結構改變，認不得寶可夢：${nameJa}`)
    const slides = dialog.matchAll(/<div class="swiper-slide">\s*<img src="\.\.\/images\/products\/([^"]+)" alt="([^"]*)"[^>]*>\s*<p class="caption">/g)
    for (const [, path, caption] of slides) {
      // 路徑：st01/01/img_carakoro.webp、eb01/03/img_carakoro_04.webp
      const m = path.match(/^([a-z0-9]+)\/(\d+)\/img_carakoro(?:_(\d+))?\.webp$/)
      if (!m) throw new Error(`角色骰圖片路徑格式改變：${path}`)
      const [, product, slot, index] = m
      const finish = FINISHES.find(([mark]) => caption.endsWith(mark))?.[1] ?? 'standard'
      // 探險盒組同一隻寶可夢有 A、B 兩種造型
      const variant = (caption.replace(/\([^)]*\)$/, '').trim().match(/\s([AB])$/) || [])[1] ?? null
      dice.push({
        id: [product, slot, index].filter(Boolean).join('-'),
        pokemon,
        product,
        variant,
        finish,
        captionJa: caption,
        source: path,
      })
    }
  }
  return dice
}

await mkdir(THUMB_DIR, { recursive: true })
const first = await (await get('plakorolist/?category=charakoro&page=1')).text()
const pages = Math.max(1, ...[...first.matchAll(/[?&]page=(\d+)/g)].map((m) => +m[1]))
const all = parsePage(first)
for (let p = 2; p <= pages; p++) {
  await sleep(300)
  all.push(...parsePage(await (await get(`plakorolist/?category=charakoro&page=${p}`)).text()))
}

// 同一顆骰可能出現在不同的清單頁，以圖片路徑去重複
const dice = [...new Map(all.map((d) => [d.id, d])).values()]

let downloaded = 0
for (const die of dice) {
  const file = `${die.id}.webp`
  const target = resolve(IMAGE_DIR, file)
  let exists = false
  if (!REFRESH_IMAGES) {
    try {
      await access(target)
      exists = true
    } catch {
      // 還沒下載過
    }
  }
  if (!exists) {
    const res = await get(`images/products/${die.source}`)
    if (!(res.headers.get('content-type') || '').startsWith('image/')) throw new Error(`${die.source} 不是圖片`)
    await writeFile(target, Buffer.from(await res.arrayBuffer()))
    downloaded++
    await sleep(150)
  }
  die.image = file
  delete die.source

  // 縮圖用 ImageMagick 產生；沒裝的話列表就直接用原圖
  const thumb = resolve(THUMB_DIR, file)
  try {
    if (REFRESH_IMAGES) throw new Error('refresh')
    await access(thumb)
    die.thumb = `thumb/${file}`
  } catch {
    try {
      const args = [target, '-resize', `${THUMB_SIZE}x${THUMB_SIZE}`, '-quality', '82', thumb]
      // ImageMagick 7 的指令是 magick，6（多數 Linux 套件庫）是 convert
      await run('magick', args).catch(() => run('convert', args))
      die.thumb = `thumb/${file}`
    } catch {
      die.thumb = file
    }
  }
}

await writeFile(OUT, JSON.stringify({ source: `${SITE}plakorolist/?category=charakoro`, fetchedAt: new Date().toISOString().slice(0, 10), dice }, null, 1) + '\n')
const tally = (key) => Object.entries(dice.reduce((a, d) => ({ ...a, [d[key]]: (a[d[key]] || 0) + 1 }), {})).map(([k, n]) => `${k}:${n}`).join(' ')
console.log(`角色骰 ${dice.length} 顆（新下載 ${downloaded} 張圖）`)
console.log(`  材質 ${tally('finish')}`)
console.log(`  商品 ${tally('product')}`)
