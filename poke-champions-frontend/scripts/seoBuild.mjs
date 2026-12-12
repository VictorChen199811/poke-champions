/**
 * 建置時的 SEO 輸出（Vite 外掛，只在 build 時執行）：
 *
 * 1. 預渲染：為每個固定頁面 × 每個語言寫一份 dist/<語言>/<路徑>.html。
 *    內容是 dist/index.html 換掉 <head> 的語言、標題、說明、canonical、hreflang、Open Graph、JSON-LD，
 *    並在 #app 裡放一段不靠 JavaScript 就看得到的標題、說明、麵包屑與站內連結（攻略文章放全文）。
 *    Firebase Hosting 開了 cleanUrls，/ja/pokemon 會直接回 dist/ja/pokemon.html；沒有對應檔案的網址照舊回 index.html。
 *
 *    為什麼不用無頭瀏覽器把整頁畫出來：頁面內容來自後端 API，建置機器和正式環境拿到的資料、時間點不同，
 *    產出就不會一樣；這裡只用 repo 裡的翻譯檔和 src/seo/site.js，同一個 commit 在任何環境產出的檔案都相同。
 *
 * 2. sitemap.xml：固定頁面來自同一份頁面清單；寶可夢詳情頁的名單向後端名冊 API 取得，
 *    取不到時只印警告、保留固定頁面，不讓建置失敗。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  LOCALES,
  OG_LOCALE,
  ORIGIN,
  STATIC_PAGES,
  alternateLinks,
  createTranslator,
  describeStaticPage,
  stripSiteSuffix,
} from '../src/seo/site.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export async function loadTranslators() {
  const entries = await Promise.all(LOCALES.map(async (locale) => {
    const json = await readFile(resolve(ROOT, 'src/i18n/locales', `${locale}.json`), 'utf8')
    const messages = JSON.parse(json)
    return [locale, { t: createTranslator(messages), messages }]
  }))
  return Object.fromEntries(entries)
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** JSON-LD 放進 <script> 時，避免內容裡的 "</script>" 或 "<!--" 提前結束標籤 */
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

/** 換掉恰好出現一次的片段；找不到就讓建置失敗（代表 index.html 的結構變了，這裡要跟著改） */
function replaceOnce(html, pattern, replacement, what) {
  const matches = html.match(new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g')) || []
  if (matches.length !== 1) {
    throw new Error(`[seo-prerender] index.html 裡「${what}」出現 ${matches.length} 次，預期 1 次`)
  }
  return html.replace(pattern, () => replacement)
}

function metaContent(html, attr, key, content) {
  const pattern = new RegExp(`<meta ${attr}="${key}" content="[^"]*"\\s*/?>`)
  return replaceOnce(html, pattern, `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`, `${attr}=${key}`)
}

function list(items) {
  return items.map((item) => `<li>${item}</li>`).join('')
}

/** 攻略文章全文（和 GuidePage.vue 顯示的段落相同） */
function guideArticleHtml(page, messages) {
  const guide = messages.guides?.[page.guide]
  if (!guide) return ''
  const sections = (Array.isArray(guide.sections) ? guide.sections : []).map((section) => [
    `<h2>${escapeHtml(section.title || '')}</h2>`,
    ...(section.body || []).map((p) => `<p>${escapeHtml(p)}</p>`),
    section.steps?.length ? `<ol>${list(section.steps.map(escapeHtml))}</ol>` : '',
    ...(section.example || []).map((p) => `<p>${escapeHtml(p)}</p>`),
    section.bullets?.length ? `<ul>${list(section.bullets.map(escapeHtml))}</ul>` : '',
  ].join(''))
  return `<article>${sections.join('')}</article>`
}

/** #app 裡的靜態內容：麵包屑、標題、說明、（攻略全文）、站內主要頁面連結 */
function shellHtml(page, seo, { t, messages }) {
  const { locale, trail } = seo
  const crumbs = trail.length > 1
    ? `<nav aria-label="${escapeHtml(t('common.breadcrumb'))}"><ol>${list(trail.map((item, index) => (
        index === trail.length - 1
          ? `<span aria-current="page">${escapeHtml(item.name)}</span>`
          : `<a href="${item.path}">${escapeHtml(item.name)}</a>`
      )))}</ol></nav>`
    : ''
  const heading = page.guide ? t(page.crumbKey) : stripSiteSuffix(seo.title)
  const lead = page.guide ? t(`guides.${page.guide}.lead`) : seo.description
  const siteLinks = STATIC_PAGES
    .filter((p) => !p.guide && p.name !== 'home' && p.name !== page.name)
    .map((p) => `<a href="/${locale}${p.path}">${escapeHtml(t(p.crumbKey))}</a>`)
  return [
    '<div class="seo-shell">',
    crumbs,
    `<h1>${escapeHtml(heading)}</h1>`,
    `<p>${escapeHtml(lead)}</p>`,
    page.guide ? guideArticleHtml(page, messages) : '',
    `<nav><ul>${list(siteLinks)}</ul></nav>`,
    '</div>',
  ].join('')
}

/** 由 dist/index.html 產生某個頁面在某個語言的完整 HTML */
export function renderPage(template, page, locale, translator, { localeChunk = '' } = {}) {
  const seo = describeStaticPage(page, locale, translator.t)
  let html = template

  html = replaceOnce(html, /<html lang="[^"]*">/, `<html lang="${locale}">`, '<html lang>')
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`, '<title>')
  html = metaContent(html, 'name', 'robots', seo.robots)
  html = metaContent(html, 'name', 'description', seo.description)
  html = metaContent(html, 'property', 'og:title', seo.title)
  html = metaContent(html, 'property', 'og:description', seo.description)
  html = metaContent(html, 'property', 'og:url', seo.url)
  html = metaContent(html, 'property', 'og:locale', OG_LOCALE[locale])
  html = metaContent(html, 'name', 'twitter:title', seo.title)
  html = metaContent(html, 'name', 'twitter:description', seo.description)

  // og:locale:alternate 有兩個：整組換成另外兩個語言
  const altPattern = /(?:<meta property="og:locale:alternate" content="[^"]*"\s*\/?>\s*)+/
  const altTags = LOCALES.filter((l) => l !== locale)
    .map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`)
    .join('\n    ')
  html = replaceOnce(html, altPattern, `${altTags}\n\n    `, 'og:locale:alternate')

  const links = [
    // 語言檔是獨立的 chunk：預先下載，不用等主程式執行後才開始抓
    ...(localeChunk ? [`<link rel="modulepreload" crossorigin href="${localeChunk}" />`] : []),
    `<link rel="canonical" href="${seo.url}" />`,
    ...seo.alternates.map(({ hreflang, href }) => `<link rel="alternate" hreflang="${hreflang}" href="${href}" />`),
    ...seo.jsonLd.map((block) => `<script type="application/ld+json">${jsonForScript(block)}</script>`),
  ].join('\n    ')
  html = replaceOnce(html, /<!--seo:links-->[\s\S]*?<!--\/seo:links-->/, links, 'seo:links 標記')
  html = replaceOnce(html, /<!--seo:shell-->/, shellHtml(page, seo, translator), 'seo:shell 標記')
  return html
}

/** 頁面路徑 → dist 裡的檔案（首頁是 <語言>.html，避免 /ja 被轉址成 /ja/） */
export function outputFile(locale, page) {
  return page.path ? `${locale}${page.path}.html` : `${locale}.html`
}

function sitemapEntry(pagePath, { priority, changefreq }) {
  const alternates = alternateLinks(pagePath)
  return LOCALES.map((locale) => [
    '  <url>',
    `    <loc>${ORIGIN}/${locale}${pagePath}</loc>`,
    ...alternates.map(({ hreflang, href }) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}"/>`),
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    '  </url>',
  ].join('\n')).join('\n')
}

export function buildSitemap(pokemonNames = []) {
  const staticEntries = STATIC_PAGES.map((page) => sitemapEntry(page.path, {
    priority: page.priority,
    changefreq: page.guide || Number(page.priority) <= 0.5 ? 'monthly' : 'weekly',
  }))
  const pokemonEntries = pokemonNames.map((name) => sitemapEntry(`/pokemon/${encodeURIComponent(name)}`, {
    priority: '0.6',
    changefreq: 'weekly',
  }))
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    '  <!-- 由 scripts/seoBuild.mjs 在建置時產生：固定頁面來自 src/seo/site.js，寶可夢詳情頁來自名冊 API -->',
    ...staticEntries,
    ...pokemonEntries,
    '</urlset>',
    '',
  ].join('\n')
}

async function fetchPokemonNames(env) {
  const apiRoot = (env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  if (!apiRoot) {
    console.warn('[seo-sitemap] 沒有 VITE_API_BASE_URL，sitemap 不加入寶可夢詳情頁')
    return []
  }
  try {
    const res = await fetch(`${apiRoot}/api/roster/pokemon`, {
      headers: env.VITE_API_KEY ? { 'X-Api-Key': env.VITE_API_KEY } : {},
      signal: AbortSignal.timeout(30000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const rows = await res.json()
    const names = [...new Set(rows.map((p) => String(p?.apiName || '').trim()).filter(Boolean))]
    if (names.length === 0) console.warn('[seo-sitemap] 寶可夢名單是空的，sitemap 不加入寶可夢詳情頁')
    return names
  } catch (err) {
    console.warn(`[seo-sitemap] 取不到寶可夢名單（${err.message}），sitemap 不加入寶可夢詳情頁`)
    return []
  }
}

export function seoBuildPlugin(env) {
  let outDir = resolve(ROOT, 'dist')
  let base = '/'
  /** 語言 → 該語言文字檔的 chunk 網址 */
  const localeChunks = {}
  return {
    name: 'seo-build',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      base = config.base
    },
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        const locale = LOCALES.find((l) => chunk.facadeModuleId?.endsWith(`/i18n/locales/${l}.json`))
        if (locale) localeChunks[locale] = `${base}${chunk.fileName}`
      }
    },
    async closeBundle() {
      const template = await readFile(resolve(outDir, 'index.html'), 'utf8')
      const translators = await loadTranslators()
      let count = 0
      for (const locale of LOCALES) {
        for (const page of STATIC_PAGES) {
          const file = resolve(outDir, outputFile(locale, page))
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, renderPage(template, page, locale, translators[locale], { localeChunk: localeChunks[locale] }))
          count += 1
        }
      }
      const missing = LOCALES.filter((l) => !localeChunks[l])
      if (missing.length) console.warn(`[seo-prerender] 找不到語言檔的 chunk（${missing.join(', ')}），這些語言不加 modulepreload`)
      console.log(`[seo-prerender] 預渲染 ${STATIC_PAGES.length} 個頁面 × ${LOCALES.length} 種語言，共 ${count} 個檔案`)

      const names = await fetchPokemonNames(env)
      await writeFile(resolve(outDir, 'sitemap.xml'), buildSitemap(names))
      console.log(`[seo-sitemap] 固定頁面 ${STATIC_PAGES.length} 個、寶可夢 ${names.length} 隻，× ${LOCALES.length} 種語言`)
    },
  }
}
