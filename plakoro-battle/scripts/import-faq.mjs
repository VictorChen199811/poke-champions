#!/usr/bin/env node
// 從 PLAKORO 官方 FAQ 抓取問答，輸出日文原文的資料檔。翻譯另外存在 faq.<語言>.json，以 id 對應。
// 用法：npm run import-faq

import { writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'src/data/faq.json')
const BASE = 'https://bandai-hobby.net/site/pokemon/plakoro/faq/'
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'ja,en;q=0.8',
}
// 官方分類 → 網址路徑
const CATEGORIES = { basic: 'basic/', moves: '' }

const FACES = { standing: 'stand', handstand: 'handstand', back: 'back', down: 'front', landscape01: 'left', landscape02: 'right' }
const TYPES = ['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying', 'dragon', 'normal']

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')

/**
 * 問答內文轉純文字。方向與能量圖示換成 {{face:xxx}}、{{type:xxx}}，
 * 顯示時再換成目前語言的文字或圖示；其他說明用的圖片略過。
 */
function toText(html) {
  return decode(
    html
      .replace(/<img[^>]*>/g, (tag) => {
        const name = (tag.match(/src="[^"]*\/([^/"]+)\.webp"/) || [])[1] || ''
        if (/direction_icon/.test(tag) && FACES[name]) return `{{face:${FACES[name]}}}`
        if (/type_icon/.test(tag) && TYPES.includes(name)) return `{{type:${name}}}`
        return ''
      })
      .replace(/<br\s*\/?>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    // 官方內文混用了康熙部首字元（⼀、⽤ 等），換成一般漢字，搜尋與翻譯才對得上。
    // 只處理這個區段，全形標點要保留（招式名「進化チャンス！」才對得上資料）
    .replace(/[\u2e80-\u2fdf]/g, (ch) => ch.normalize('NFKC'))
    .split('\n')
    .map((l) => l.replace(/[ \t　]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

async function fetchPage(path, page) {
  const res = await fetch(`${BASE}${path}?page=${page}`, { headers: HEADERS })
  if (!res.ok) throw new Error(`faq/${path} page ${page}: HTTP ${res.status}`)
  return res.text()
}

function parseItems(html, category, page) {
  return html
    .split('<li class="p-faq__listItem">')
    .slice(1)
    .map((block) => {
      const q = block.match(/p-faqItem__questionTittle">([\s\S]*?)<\/h3>/)
      const a = block.match(/p-faqItem__answerTextMain">([\s\S]*?)<\/p>/)
      if (!q || !a) throw new Error('FAQ 頁面結構改變，找不到問題或答案')
      const question = toText(q[1])
      return {
        // 官方沒有題號，用問題內文的雜湊當 id；題目順序變動時翻譯仍對得上
        id: `${category}-${createHash('sha1').update(question).digest('hex').slice(0, 8)}`,
        category,
        question,
        answer: toText(a[1]),
        // 「関連カード」的招式卡代碼，和 cards.json 的招式 id 相同
        // 官方原文所在的分頁，讓每一題都能連回官方（官方沒有單題錨點）
        url: `${BASE}${CATEGORIES[category]}?page=${page}`,
        cards: [...new Set([...block.matchAll(/<button[^>]*data-modal-id="([^"]+)"[^>]*p-faq__connectionLinkAnker/g)].map((m) => m[1]))],
      }
    })
}

const items = []
for (const [category, path] of Object.entries(CATEGORIES)) {
  const first = await fetchPage(path, 1)
  const pages = Math.max(1, ...[...first.matchAll(/[?&]page=(\d+)/g)].map((m) => +m[1]))
  items.push(...parseItems(first, category, 1))
  for (let p = 2; p <= pages; p++) {
    await sleep(300)
    items.push(...parseItems(await fetchPage(path, p), category, p))
  }
}

const ids = new Set(items.map((i) => i.id))
if (ids.size !== items.length) throw new Error('FAQ id 重複')

await writeFile(OUT, JSON.stringify({ source: BASE, fetchedAt: new Date().toISOString().slice(0, 10), items }, null, 1) + '\n')
for (const c of Object.keys(CATEGORIES)) console.log(`${c}: ${items.filter((i) => i.category === c).length} 題`)
