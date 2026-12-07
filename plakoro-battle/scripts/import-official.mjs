#!/usr/bin/env node
// 從 PLAKORO 官方網站的「プラコロ一覧」抓取角色卡與招式卡，輸出成前端用的資料檔。
// 用法：npm run import-cards
// 只讀取公開頁面；圖片不下載，只記錄官方卡圖的相對路徑供人工核對。

import { writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEffectText } from './effects.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'src/data/cards.json')
const BASE = 'https://bandai-hobby.net/site/pokemon/plakoro/plakorolist/'
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'ja,en;q=0.8',
}

// 官方圖示檔名 → 站內代碼
const DIRECTIONS = {
  standing: 'stand',
  handstand: 'handstand',
  back: 'back',
  down: 'front',
  landscape01: 'left',
  landscape02: 'right',
}
const TYPES = new Set([
  'grass', 'fire', 'water', 'electric', 'psychic', 'fighting',
  'dark', 'steel', 'flying', 'dragon', 'normal',
])

const POKEMON_IDS = {
  フシギダネ: 'bulbasaur', フシギソウ: 'ivysaur', フシギバナ: 'venusaur',
  ヒトカゲ: 'charmander', リザード: 'charmeleon', リザードン: 'charizard',
  ゼニガメ: 'squirtle', カメール: 'wartortle', カメックス: 'blastoise',
  ピカチュウ: 'pikachu', ベトベター: 'grimer', ゲンガー: 'gengar',
  イワーク: 'onix', ラッキー: 'chansey', カイロス: 'pinsir', イーブイ: 'eevee',
  フリーザー: 'articuno', サンダー: 'zapdos', ファイヤー: 'moltres',
  カイリュー: 'dragonite', ミュウ: 'mew', ヤミラミ: 'sableye',
  ボスゴドラ: 'aggron', チルタリス: 'altaria', メタグロス: 'metagross',
  レックウザ: 'rayquaza', ルカリオ: 'lucario', ゲッコウガ: 'greninja',
  カヌチャン: 'tinkatink',
}

// 第一批收錄範圍：啟程套組 01–11（DX 啟程套組內容與 04／05／06 相同）
const FIRST_BATCH_PRODUCTS = new Set([
  'st01', 'st02', 'st03', 'st04', 'st05', 'st06', 'st07', 'st08', 'st09', 'st10', 'st11',
])

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchPage(category, page) {
  const res = await fetch(`${BASE}?category=${category}&page=${page}`, { headers: HEADERS })
  if (!res.ok) throw new Error(`${category} page ${page}: HTTP ${res.status}`)
  return res.text()
}

const iconName = (imgTag) => (imgTag.match(/src="[^"]*\/([^/"]+)\.webp"/) || [])[1] || ''

/** 把 dd 內的 HTML 轉成純文字，圖示換成 [檔名] */
function textWithIcons(html) {
  return html
    .replace(/<img[^>]*>/g, (tag) => `[${iconName(tag)}]`)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const icons = (html) => [...html.matchAll(/<img[^>]*>/g)].map((m) => iconName(m[0]))

function parseCards(html) {
  const blocks = html.split('c-modal__scroller--card').slice(1)
  return blocks.map((block) => {
    // 缺少的欄位（例如進化卡沒有類型、消耗、傷害）一律當成空值
    const card = { fields: new Proxy({}, { get: (t, k) => t[k] ?? { text: '', icons: [] } }), dice: [] }
    const itemRe = /<dt class="p-card__modalListItemTitle">([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g
    for (const [, rawTitle, body] of block.matchAll(itemRe)) {
      const title = rawTitle.trim()
      if (title.startsWith('キャラコロ向き')) continue
      card.fields[title] = { text: textWithIcons(body), icons: icons(body) }
    }
    // 角色骰效果：同一個 <dt> 後面可能接多個 <dd>，每個是一組「成功方向 <ul> + 效果 <p>」
    const diceStart = block.indexOf('キャラコロ向き')
    if (diceStart >= 0) {
      const diceHtml = block.slice(diceStart, block.indexOf('</dl>', diceStart))
      const groupRe = /<ul[^>]*>([\s\S]*?)<\/ul>\s*((?:<p[^>]*>[\s\S]*?<\/p>\s*)*)/g
      for (const [, ul, ps] of diceHtml.matchAll(groupRe)) {
        card.dice.push({ faces: icons(ul), text: textWithIcons(ps) })
      }
    }
    card.image = (block.match(/<figure class="p-card__modalFigure">\s*<img[^>]*src="\.\.\/images\/products\/([^"]+)"/) || [])[1] || null
    card.products = [...block.matchAll(/href="\.\.\/products\/([^/"]+)\/?"/g)].map((m) => m[1])
    return card
  }).filter((card) => Object.keys(card.fields).length > 0)
}

async function fetchAll(category) {
  const first = await fetchPage(category, 1)
  const pages = Math.max(1, ...[...first.matchAll(/[?&]page=(\d+)/g)].map((m) => +m[1]))
  const cards = parseCards(first)
  for (let p = 2; p <= pages; p++) {
    await sleep(300)
    cards.push(...parseCards(await fetchPage(category, p)))
  }
  return cards
}

function pokemonId(nameJa) {
  const id = POKEMON_IDS[nameJa]
  if (!id) throw new Error(`未知的寶可夢名稱：${nameJa}`)
  return id
}

function typeList(names, where) {
  for (const n of names) if (!TYPES.has(n)) throw new Error(`未知的類型圖示「${n}」（${where}）`)
  return names
}

function buildPokemon(raw) {
  return raw.map((c) => {
    const nameJa = c.fields['ポケモン'].text
    return {
      id: pokemonId(nameJa),
      nameJa,
      type: typeList(c.fields['タイプ'].icons, nameJa)[0],
      hp: Number(c.fields['HP'].text),
      weakness: typeList(c.fields['弱点'].icons, nameJa)[0],
      products: c.products,
      firstBatch: c.products.some((p) => FIRST_BATCH_PRODUCTS.has(p)),
    }
  })
}

function buildMoves(raw) {
  const problems = []
  const moves = raw.map((c) => {
    const nameJa = c.fields['ワザ名'].text
    const owner = c.fields['このワザが使えるポケモン'].text
    // 官方卡圖路徑 st04/01/img_wazacard03.webp → st04-01-03，當作穩定 id
    const id = (c.image || '').replace(/\/img_wazacard(\d+)\.webp$/, '-$1').replaceAll('/', '-')
    const where = `${id} ${nameJa}`
    const damageText = c.fields['ワザダメージ'].text
    const baseText = c.fields['ワザ効果'].text
    const isEvolution = c.fields['ワザ効果'].icons.includes('evolution')

    const parse = (text, scope) => {
      if (!text || text === 'なし') return []
      const r = parseEffectText(text, scope)
      if (!r.ok) problems.push({ id, nameJa, owner, scope, text, firstBatch: c.products.some((p) => FIRST_BATCH_PRODUCTS.has(p)) })
      return r.effects
    }

    return {
      id,
      nameJa,
      pokemon: pokemonId(owner),
      type: isEvolution ? null : typeList(c.fields['ワザタイプ'].icons, where)[0],
      cost: isEvolution ? [] : typeList(c.fields['エネコスト'].icons, where),
      damage: /^\d+$/.test(damageText) ? Number(damageText) : null,
      baseText: baseText === 'なし' ? '' : baseText,
      baseEffects: parse(baseText, 'base'),
      dice: c.dice.map((g) => ({
        faces: g.faces.map((f) => {
          if (!DIRECTIONS[f]) throw new Error(`未知的方向圖示「${f}」（${where}）`)
          return DIRECTIONS[f]
        }),
        text: g.text,
        effects: parse(g.text, 'dice'),
      })),
      products: c.products,
      firstBatch: c.products.some((p) => FIRST_BATCH_PRODUCTS.has(p)),
      officialImage: c.image,
    }
  })
  return { moves, problems }
}

const rawPokemon = await fetchAll('characard')
await sleep(300)
const rawMoves = await fetchAll('wazacard')

const pokemon = buildPokemon(rawPokemon)
const { moves, problems } = buildMoves(rawMoves)

const ids = new Set()
for (const m of moves) {
  if (!m.id || ids.has(m.id)) throw new Error(`招式 id 重複或缺漏：${m.id} ${m.nameJa}`)
  ids.add(m.id)
}

await mkdir(dirname(OUT), { recursive: true })
await writeFile(
  OUT,
  JSON.stringify(
    {
      source: BASE,
      fetchedAt: new Date().toISOString().slice(0, 10),
      directions: Object.values(DIRECTIONS),
      pokemon,
      moves,
    },
    null,
    1,
  ) + '\n',
)

const first = moves.filter((m) => m.firstBatch)
console.log(`寶可夢 ${pokemon.length}（第一批 ${pokemon.filter((p) => p.firstBatch).length}）`)
console.log(`招式卡 ${moves.length}（第一批 ${first.length}）`)
console.log(`無法解析的效果：${problems.length}（第一批 ${problems.filter((p) => p.firstBatch).length}）`)
for (const p of problems) console.log(`  ${p.firstBatch ? '★' : ' '} ${p.id} ${p.owner}／${p.nameJa} [${p.scope}] ${p.text}`)
if (process.argv.includes('--templates')) {
  const t = new Map()
  for (const m of moves) for (const s of [m.baseText, ...m.dice.map((d) => d.text)]) {
    if (!s) continue
    const k = s.replace(/\d+/g, 'N').replace(/「[^」]*」/g, '「X」')
    t.set(k, (t.get(k) || 0) + 1)
  }
  console.log('\n效果句型：')
  for (const [k, n] of [...t].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)}  ${k}`)
}
