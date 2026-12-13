#!/usr/bin/env node
/**
 * 可重複執行的 SEO 檢查：看「爬蟲拿到的原始 HTML」（不執行 JavaScript）和 sitemap.xml 是否符合 src/seo/site.js 的定義。
 *
 *   npm run seo:check                      檢查本機建置結果 dist/（先 npm run build）
 *   npm run seo:check -- --base https://victorpoke-champions.com    檢查正式環境
 *   加 --all 檢查全部固定頁面（預設只檢查 Phase 5 的六個優先頁面 × 三個語言）
 *   加 --json 輸出 JSON（方便存檔比對）
 *
 * 寶可夢詳情頁（網址取自 sitemap）：本機檢查全部；正式環境預設抽 5 隻 × 三個語言，--pokemon <數量|all> 可調整。
 * 詳情頁的文字來自後端資料，這裡不比對內容，只檢查結構：語言、canonical、hreflang、麵包屑 JSON-LD、
 * 標題不是通用的「寶可夢詳情」、同語言內標題不重複、原始 HTML 有 h1。
 *
 * 有任何一項不符合時結束碼是 1。
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  LOCALES,
  ORIGIN,
  PRIORITY_PATHS,
  STATIC_PAGES,
  describeStaticPage,
} from '../src/seo/site.js'
import { alternateLinks, splitLocalePath } from '../src/seo/site.js'
import { loadTranslators, outputFile, pokemonOutputFile } from './seoBuild.mjs'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}

const base = option('base', '')
const distDir = resolve(option('dist', 'dist'))
const pages = flag('all') ? STATIC_PAGES : STATIC_PAGES.filter((p) => PRIORITY_PATHS.includes(p.path))
const target = base ? base.replace(/\/$/, '') : `dist（${distDir}）`

/** 取得某個頁面的原始 HTML：正式環境用 HTTP，本機照 Firebase Hosting 的 cleanUrls 規則讀檔 */
async function fetchRaw(locale, page) {
  if (base) {
    const res = await fetch(`${base.replace(/\/$/, '')}/${locale}${page.path}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'seo-check' },
    })
    return { status: res.status, html: res.status === 200 ? await res.text() : '', source: 'http' }
  }
  try {
    return { status: 200, html: await readFile(resolve(distDir, outputFile(locale, page)), 'utf8'), source: 'prerender' }
  } catch {
    // 沒有預渲染檔時，Hosting 的 rewrite 會回 index.html
    return { status: 200, html: await readFile(resolve(distDir, 'index.html'), 'utf8'), source: 'index.html' }
  }
}

/** 詳情頁的原始 HTML（url 是 sitemap 裡的完整網址） */
async function fetchRawUrl(url) {
  const { locale, pagePath } = splitLocalePath(new URL(url).pathname)
  if (base) {
    const res = await fetch(`${base.replace(/\/$/, '')}/${locale}${pagePath}`, { redirect: 'manual', headers: { 'User-Agent': 'seo-check' } })
    return { status: res.status, html: res.status === 200 ? await res.text() : '' }
  }
  const apiName = decodeURIComponent(pagePath.replace('/pokemon/', ''))
  const html = await readFile(resolve(distDir, pokemonOutputFile(locale, apiName)), 'utf8')
    .catch(() => readFile(resolve(distDir, 'index.html'), 'utf8'))
  return { status: 200, html }
}

function checkPokemonPage(url, raw, genericTitle) {
  if (raw.status !== 200) return { problems: [`HTTP ${raw.status}`], title: null }
  const { locale, pagePath } = splitLocalePath(new URL(url).pathname)
  const head = parseHead(raw.html)
  const problems = []
  const expect = (label, actual, wanted) => {
    if (!same(actual, wanted)) problems.push(`${label}：預期 ${JSON.stringify(wanted)}，實際 ${JSON.stringify(actual)}`)
  }
  expect('html lang', head.lang, locale)
  expect('canonical', head.canonical, url)
  expect('og:url', head.ogUrl, url)
  expect('hreflang', head.alternates, alternateLinks(pagePath))
  if (!head.title || head.title === genericTitle) problems.push(`title 是通用標題或空的：${JSON.stringify(head.title)}`)
  if (!head.description) problems.push('沒有 description')
  if (head.jsonLdErrors.length) problems.push(`JSON-LD 無法解析：${head.jsonLdErrors.join('; ')}`)
  const crumbs = head.jsonLd.find((b) => b['@type'] === 'BreadcrumbList')?.itemListElement || []
  if (crumbs.length !== 3 || crumbs.at(-1)?.item !== url) problems.push('JSON-LD 的麵包屑不是「首頁 › 圖鑑 › 這一頁」三層')
  if (!head.h1) problems.push('原始 HTML 的 #app 裡沒有 <h1>（沒有預渲染內容）')
  return { problems, title: head.title }
}

async function fetchSitemap() {
  if (base) {
    const res = await fetch(`${base.replace(/\/$/, '')}/sitemap.xml`, { headers: { 'User-Agent': 'seo-check' } })
    return res.ok ? res.text() : ''
  }
  return readFile(resolve(distDir, 'sitemap.xml'), 'utf8').catch(() => '')
}

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const first = (html, pattern) => {
  const m = html.match(pattern)
  return m ? decode(m[1]) : null
}
const attr = (tag, name) => first(tag, new RegExp(`\\s${name}="([^"]*)"`))

function parseHead(html) {
  const tags = html.match(/<(?:meta|link)\s[^>]*>/g) || []
  const meta = (key, value) => {
    const tag = tags.find((t) => t.startsWith('<meta') && attr(t, key) === value)
    return tag ? attr(tag, 'content') : null
  }
  const links = tags.filter((t) => t.startsWith('<link'))
  const jsonLd = []
  const jsonLdErrors = []
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      jsonLd.push(JSON.parse(m[1]))
    } catch (err) {
      jsonLdErrors.push(err.message)
    }
  }
  const shell = first(html, /<div id="app">([\s\S]*)<\/div>\s*(?:<script type="module"[^>]*><\/script>\s*)?<\/body>/) || ''
  return {
    lang: first(html, /<html[^>]*\slang="([^"]*)"/),
    title: first(html, /<title>([^<]*)<\/title>/),
    description: meta('name', 'description'),
    robots: meta('name', 'robots'),
    ogUrl: meta('property', 'og:url'),
    ogLocale: meta('property', 'og:locale'),
    canonical: attr(links.find((t) => attr(t, 'rel') === 'canonical') || '', 'href'),
    alternates: links
      .filter((t) => attr(t, 'rel') === 'alternate' && attr(t, 'hreflang'))
      .map((t) => ({ hreflang: attr(t, 'hreflang'), href: attr(t, 'href') })),
    jsonLd,
    jsonLdErrors,
    h1: first(shell, /<h1>([\s\S]*?)<\/h1>/),
    shellLinks: (shell.match(/<a href="/g) || []).length,
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function checkPage(expected, raw) {
  const problems = []
  if (raw.status !== 200) return [`HTTP ${raw.status}`]
  const head = parseHead(raw.html)
  const expect = (label, actual, wanted) => {
    if (!same(actual, wanted)) problems.push(`${label}：預期 ${JSON.stringify(wanted)}，實際 ${JSON.stringify(actual)}`)
  }
  expect('html lang', head.lang, expected.locale)
  expect('title', head.title, expected.title)
  expect('description', head.description, expected.description)
  expect('robots', head.robots, expected.robots)
  expect('canonical', head.canonical, expected.url)
  expect('og:url', head.ogUrl, expected.url)
  expect('hreflang', head.alternates, expected.alternates)
  if (head.jsonLdErrors.length) problems.push(`JSON-LD 無法解析：${head.jsonLdErrors.join('; ')}`)
  expect('JSON-LD', head.jsonLd, expected.jsonLd)
  if (!head.h1) problems.push('原始 HTML 的 #app 裡沒有 <h1>（沒有預渲染內容）')
  if (head.shellLinks < 5) problems.push(`原始 HTML 的站內連結只有 ${head.shellLinks} 個`)
  return problems
}

function checkSitemap(xml) {
  const problems = []
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1]))
  const set = new Set(locs)
  const expected = LOCALES.flatMap((locale) => STATIC_PAGES.map((page) => `${ORIGIN}/${locale}${page.path}`))
  const missing = expected.filter((url) => !set.has(url))
  const pokemon = locs.filter((url) => /\/pokemon\/[^/]+$/.test(url))
  const other = locs.filter((url) => !expected.includes(url) && !pokemon.includes(url))
  if (!locs.length) problems.push('讀不到 sitemap.xml 或裡面沒有網址')
  if (missing.length) problems.push(`缺少 ${missing.length} 個固定頁面：${missing.slice(0, 5).join(', ')}`)
  if (set.size !== locs.length) problems.push(`有 ${locs.length - set.size} 個重複網址`)
  if (other.length) problems.push(`有 ${other.length} 個不在頁面清單裡的網址：${other.slice(0, 5).join(', ')}`)
  if (pokemon.length % LOCALES.length !== 0) problems.push('寶可夢詳情頁的數量不是語言數的倍數（有語言缺頁）')
  const blocks = xml.split('<url>').slice(1)
  const badAlternates = blocks.filter((b) => (b.match(/hreflang="/g) || []).length !== LOCALES.length + 1).length
  if (badAlternates) problems.push(`${badAlternates} 筆的 hreflang 不是 ${LOCALES.length + 1} 個`)
  const warnings = pokemon.length ? [] : ['沒有寶可夢詳情頁（建置時沒有 VITE_API_BASE_URL 或取不到名冊 API）']
  return {
    pokemonUrls: pokemon,
    total: locs.length,
    staticCount: expected.length - missing.length,
    pokemonCount: pokemon.length / LOCALES.length,
    problems,
    warnings,
  }
}

const translators = await loadTranslators()
const results = []
for (const page of pages) {
  for (const locale of LOCALES) {
    const expected = describeStaticPage(page, locale, translators[locale].t)
    const raw = await fetchRaw(locale, page)
    results.push({ path: expected.path, source: raw.source, problems: checkPage(expected, raw) })
  }
}
const sitemap = checkSitemap(await fetchSitemap())

// 寶可夢詳情頁：依 apiName 取樣（同一隻的三個語言一起檢查）
const pokemonOption = option('pokemon', base ? '5' : 'all')
const allNames = [...new Set(sitemap.pokemonUrls.map((url) => url.split('/pokemon/')[1]))]
const sampleNames = new Set(pokemonOption === 'all' ? allNames : allNames.slice(0, Number(pokemonOption) || 0))
const pokemonUrls = sitemap.pokemonUrls.filter((url) => sampleNames.has(url.split('/pokemon/')[1]))
const pokemonResults = []
const titlesByLocale = new Map()
for (const url of pokemonUrls) {
  const { locale } = splitLocalePath(new URL(url).pathname)
  const { problems, title } = checkPokemonPage(url, await fetchRawUrl(url), translators[locale].t('routes.pokemonDetail.title'))
  const key = `${locale}|${title}`
  if (title && titlesByLocale.has(key)) problems.push(`標題和 ${titlesByLocale.get(key)} 重複：${title}`)
  else if (title) titlesByLocale.set(key, new URL(url).pathname)
  pokemonResults.push({ path: new URL(url).pathname, problems })
}
delete sitemap.pokemonUrls
const pokemonFailed = pokemonResults.filter((r) => r.problems.length)
const failed = results.filter((r) => r.problems.length).length + (sitemap.problems.length ? 1 : 0) + pokemonFailed.length

if (flag('json')) {
  console.log(JSON.stringify({ target, checkedAt: new Date().toISOString(), pages: results, sitemap, pokemonPages: pokemonResults }, null, 2))
} else {
  console.log(`SEO 檢查對象：${target}`)
  console.log(`頁面：${pages.length} 個 × ${LOCALES.length} 種語言（原始 HTML，不執行 JavaScript）\n`)
  for (const r of results) {
    console.log(`${r.problems.length ? '✗' : '✓'} ${r.path}`)
    r.problems.forEach((p) => console.log(`    - ${p}`))
  }
  console.log(`\n${sitemap.problems.length ? '✗' : '✓'} sitemap.xml：共 ${sitemap.total} 個網址（固定頁面 ${sitemap.staticCount}、寶可夢 ${sitemap.pokemonCount} 隻 × ${LOCALES.length} 種語言）`)
  sitemap.problems.forEach((p) => console.log(`    - ${p}`))
  sitemap.warnings.forEach((p) => console.log(`    ! ${p}`))
  if (pokemonResults.length) {
    console.log(`\n${pokemonFailed.length ? '✗' : '✓'} 寶可夢詳情頁：檢查 ${sampleNames.size} 隻 × ${LOCALES.length} 種語言（sitemap 共 ${allNames.length} 隻）`)
    pokemonFailed.slice(0, 20).forEach((r) => {
      console.log(`  ✗ ${r.path}`)
      r.problems.forEach((p) => console.log(`      - ${p}`))
    })
    if (pokemonFailed.length > 20) console.log(`  …另有 ${pokemonFailed.length - 20} 頁未通過`)
  }
  const ok = results.length - results.filter((r) => r.problems.length).length
  const pokemonSummary = pokemonResults.length ? `，詳情頁 ${pokemonResults.length - pokemonFailed.length}/${pokemonResults.length} 通過` : ''
  console.log(`\n結果：頁面 ${ok}/${results.length} 通過，sitemap ${sitemap.problems.length ? '未通過' : '通過'}${pokemonSummary}`)
}
process.exit(failed ? 1 : 0)
