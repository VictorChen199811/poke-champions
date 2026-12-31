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
  LOCALE_SHELLS,
  ROBOTS_NOINDEX,
  OG_LOCALE,
  ORIGIN,
  STATIC_PAGES,
  alternateLinks,
  createTranslator,
  describeStaticPage,
  localeShellFile,
  ogImageFor,
  stripSiteSuffix,
} from '../src/seo/site.js'
import {
  STAT_KEYS,
  baseStatTotal,
  describePokemonPage,
  descriptionFor,
  expandPokemonDetailsBatch,
  fill,
  hasStats,
  nameFor,
  pokemonNameFor,
  relatedPokemon,
  speedRank,
  totalRank,
  uniqueByApiName,
} from '../src/seo/pokemon.js'
import { applyPokemonListOverrides } from '../src/data/pokemonRosterOverrides.js'
import { calcDoubled, calcSpeeds } from '../src/utils/speedTiersCalc.js'
import { guideRelated } from '../src/constants/guides.js'
import { rainPreviewEnabled } from '../src/utils/teamFeatureFlags.js'
import { HANDOFF_ACTIONS } from '../src/utils/pokemonHandoff.js'
import { manifestPath } from '../src/utils/appLaunch.js'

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
function guideArticleHtml(page, messages, locale, allowRain) {
  const guide = messages.guides?.[page.guide]
  if (!guide) return ''
  const sections = (Array.isArray(guide.sections) ? guide.sections : []).map((section) => [
    `<h2>${escapeHtml(section.title || '')}</h2>`,
    ...(section.body || []).map((p) => `<p>${escapeHtml(p)}</p>`),
    section.steps?.length ? `<ol>${list(section.steps.map(escapeHtml))}</ol>` : '',
    ...(section.example || []).map((p) => `<p>${escapeHtml(p)}</p>`),
    section.bullets?.length ? `<ul>${list(section.bullets.map(escapeHtml))}</ul>` : '',
  ].join(''))
  const links = guideRelated(guide.related || [], allowRain)
    .map(({ label, path }) => `<a href="/${locale}${escapeHtml(path)}">${escapeHtml(label)}</a>`)
  return [
    '<article>',
    guide.updated ? `<time datetime="${escapeHtml(guide.updated)}">${escapeHtml(guide.updated)}</time>` : '',
    ...sections,
    links.length ? `<h2>${escapeHtml(messages.guides.relatedLabel)}</h2><ul>${list(links)}</ul>` : '',
    '</article>',
  ].join('')
}

/** #app 裡的靜態內容：麵包屑、標題、說明、（攻略全文）、站內主要頁面連結 */
function crumbsHtml(trail, t) {
  if (trail.length < 2) return ''
  return `<nav aria-label="${escapeHtml(t('common.breadcrumb'))}"><ol>${list(trail.map((item, index) => (
    index === trail.length - 1
      ? `<span aria-current="page">${escapeHtml(item.name)}</span>`
      : `<a href="${item.path}">${escapeHtml(item.name)}</a>`
  )))}</ol></nav>`
}

function shellHtml(page, seo, { t, messages }, { allowRain = false }) {
  const { locale, trail } = seo
  const crumbs = crumbsHtml(trail, t)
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
    page.guide ? guideArticleHtml(page, messages, locale, allowRain) : '',
    page.name === 'guide-index' ? `<ol>${list(STATIC_PAGES.filter(p => p.guide)
      .map(p => `<a href="/${locale}${p.path}">${escapeHtml(t(p.crumbKey))}</a>`))}</ol>` : '',
    page.name === 'vgc-meta' ? `<a href="/${locale}/guide/meta-reading">${escapeHtml(t('guides.meta_reading.title'))}</a>` : '',
    `<nav><ul>${list(siteLinks)}</ul></nav>`,
    '</div>',
  ].join('')
}

/** 由 dist/index.html 產生某個頁面在某個語言的完整 HTML */
export function renderPage(template, page, locale, translator, options = {}) {
  const seo = describeStaticPage(page, locale, translator.t)
  return renderHtml(template, seo, shellHtml(page, seo, translator, options), options)
}

/** 分享預覽用的標記：標題、說明、語言、預覽圖（og:url 由呼叫端處理） */
function localizeSocialMeta(html, { title, description }, locale) {
  html = metaContent(html, 'property', 'og:title', title)
  html = metaContent(html, 'property', 'og:description', description)
  html = metaContent(html, 'property', 'og:image', ogImageFor(locale))
  html = metaContent(html, 'property', 'og:locale', OG_LOCALE[locale])
  html = metaContent(html, 'name', 'twitter:title', title)
  html = metaContent(html, 'name', 'twitter:description', description)
  html = metaContent(html, 'name', 'twitter:image', ogImageFor(locale))

  // og:locale:alternate 有兩個：整組換成另外兩個語言
  const altPattern = /(?:<meta property="og:locale:alternate" content="[^"]*"\s*\/?>\s*)+/
  const altTags = LOCALES.filter((l) => l !== locale)
    .map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`)
    .join('\n    ')
  return replaceOnce(html, altPattern, `${altTags}\n\n    `, 'og:locale:alternate')
}

/**
 * 動態網址的語系外殼（見 src/seo/site.js 的 LOCALE_SHELLS）。只換語言、Manifest、標題、說明與分享預覽標記：
 * - 同一份檔案會回應許多不同的網址，所以拿掉 og:url（社群平台改用實際被分享的網址）；
 * - canonical／hreflang 沿用 index.html 的首屏腳本，依實際網址寫入；#app 維持空的。
 */
export function renderLocaleShell(template, shell, locale, { t }, { localeChunk = '' } = {}) {
  const seo = {
    title: t(`routes.${shell.routeKey}.title`),
    description: t(`routes.${shell.routeKey}.description`),
  }
  let html = localizeDocument(template, locale)
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`, '<title>')
  html = metaContent(html, 'name', 'description', seo.description)
  html = localizeSocialMeta(html, seo, locale)
  // The team route is noindex even before the SPA loads.
  if (shell.file === 'team-detail') html = metaContent(html, 'name', 'robots', ROBOTS_NOINDEX)
  html = replaceOnce(html, /[ \t]*<meta property="og:url" content="[^"]*"\s*\/?>\n?/, '', 'og:url')
  if (localeChunk) {
    html = replaceOnce(html, /<!--seo:links-->/, `<link rel="modulepreload" crossorigin href="${localeChunk}" />\n    <!--seo:links-->`, 'seo:links 標記')
  }
  return html
}

function localizeDocument(template, locale) {
  const html = replaceOnce(template, /<html lang="[^"]*">/, `<html lang="${locale}">`, '<html lang>')
  return replaceOnce(html, /href="\/manifest\.json"/, `href="${manifestPath(locale)}"`, 'manifest')
}

/** 把一份 SEO 資料（describeStaticPage／describePokemonPage 的回傳值）和 #app 的內容套進 dist/index.html */
export function renderHtml(template, seo, shell, { localeChunk = '', homeAssets = [] } = {}) {
  const { locale } = seo
  let html = localizeDocument(template, locale)
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`, '<title>')
  html = metaContent(html, 'name', 'robots', seo.robots)
  html = metaContent(html, 'name', 'description', seo.description)
  html = metaContent(html, 'property', 'og:title', seo.title)
  html = metaContent(html, 'property', 'og:description', seo.description)
  html = metaContent(html, 'property', 'og:url', seo.url)
  html = metaContent(html, 'property', 'og:locale', OG_LOCALE[locale])
  html = localizeSocialMeta(html, seo, locale)

  const links = [
    // 語言檔是獨立的 chunk：預先下載，不用等主程式執行後才開始抓
    ...(localeChunk ? [`<link rel="modulepreload" crossorigin href="${localeChunk}" />`] : []),
    ...(seo.path === `/${locale}` ? homeAssets.map(href => href.endsWith('.css')
      ? `<link rel="preload" as="style" crossorigin href="${href}" />`
      : `<link rel="modulepreload" crossorigin href="${href}" />`) : []),
    `<link rel="canonical" href="${seo.url}" />`,
    ...seo.alternates.map(({ hreflang, href }) => `<link rel="alternate" hreflang="${hreflang}" href="${href}" />`),
    ...seo.jsonLd.map((block) => `<script type="application/ld+json">${jsonForScript(block)}</script>`),
  ].join('\n    ')
  html = replaceOnce(html, /<!--seo:links-->[\s\S]*?<!--\/seo:links-->/, links, 'seo:links 標記')
  html = replaceOnce(html, /<!--seo:shell-->/, shell, 'seo:shell 標記')
  return html
}

const MATCHUP_GROUPS = [
  ['quadWeaknesses', 'quadWeak'],
  ['weaknesses', 'weak'],
  ['resistances', 'resist'],
  ['quadResistances', 'quadResist'],
  ['immunities', 'immune'],
]

function table(headers, rows) {
  const cells = (tag, row) => row.map((cell) => `<${tag}>${escapeHtml(cell ?? '—')}</${tag}>`).join('')
  return `<table><thead><tr>${cells('th', headers)}</tr></thead><tbody>${rows.map((row) => `<tr>${cells('td', row)}</tr>`).join('')}</tbody></table>`
}

/**
 * 寶可夢詳情頁 #app 裡的靜態內容。每個區塊只在有資料時輸出，內容和詳情頁各分頁顯示的相同：
 * 種族值與排名、Lv.50 速度實數值、屬性相剋、特性說明、可學招式、工具入口、相關寶可夢。
 */
function pokemonShellHtml({ pokemon, matchup, moves, abilities }, seo, { t }, roster) {
  const { locale } = seo
  const k = (key) => t(`seo.pokemon.${key}`)
  const typeLabel = (slug) => t(`pokemon.types.${slug}`)
  const link = (p) => `<a href="/${locale}/pokemon/${encodeURIComponent(p.apiName)}">${escapeHtml(pokemonNameFor(p, locale))}</a>`
  const out = [
    '<div class="seo-shell">',
    crumbsHtml(seo.trail, t),
    `<h1>${escapeHtml(seo.heading)}</h1>`,
    `<p>${escapeHtml(seo.description)}</p>`,
  ]

  if (hasStats(pokemon)) {
    const ranks = [['rankSpeed', speedRank(roster, pokemon)], ['rankTotal', totalRank(roster, pokemon)]]
      .filter(([, rank]) => rank)
      .map(([key, rank]) => `<li>${escapeHtml(fill(k(key), rank))}</li>`)
    out.push(
      `<h2>${escapeHtml(k('sectionStats'))}</h2>`,
      table(
        [...STAT_KEYS.map((key) => t(`pokemon.stats.${key}`)), t('pokemonDetail.baseTotal')],
        [[...STAT_KEYS.map((key) => pokemon[key]), baseStatTotal(pokemon)]],
      ),
      ranks.length ? `<ul>${ranks.join('')}</ul>` : '',
    )
    const speeds = calcSpeeds(pokemon.speed)
    const doubled = calcDoubled(pokemon.speed)
    out.push(
      `<h2>${escapeHtml(k('sectionSpeed'))}</h2>`,
      table(
        ['noEv', 'max', 'extreme', 'doubled', 'extremeDoubled'].map((key) => t(`pokemonDetail.speedRef.${key}`)),
        [[speeds.noEv, speeds.maxSpd, speeds.extreme, doubled.maxDoubled, doubled.extremeDoubled]],
      ),
    )
  }

  const matchupRows = MATCHUP_GROUPS
    .map(([field, labelKey]) => [labelKey, Array.isArray(matchup?.[field]) ? matchup[field] : []])
    .filter(([, items]) => items.length)
  if (matchupRows.length) {
    out.push(
      `<h2>${escapeHtml(k('sectionMatchup'))}</h2>`,
      '<dl>',
      ...matchupRows.map(([labelKey, items]) => (
        `<dt>${escapeHtml(t(`pokemonDetail.matchup.${labelKey}`))}</dt><dd>${escapeHtml(items.map((i) => typeLabel(i.type)).join(k('listSep')))}</dd>`
      )),
      '</dl>',
    )
  }

  if (abilities?.length) {
    out.push(
      `<h2>${escapeHtml(k('sectionAbilities'))}</h2>`,
      '<dl>',
      ...abilities.map((a) => {
        const hidden = a.hidden ? `（${k('hiddenAbility')}）` : ''
        return `<dt>${escapeHtml(nameFor(a, locale) + hidden)}</dt><dd>${escapeHtml(descriptionFor(a, locale))}</dd>`
      }),
      '</dl>',
    )
  }

  if (moves?.length) {
    out.push(
      `<h2>${escapeHtml(k('sectionMoves'))}</h2>`,
      table(
        ['name', 'type', 'category', 'power', 'accuracy'].map((key) => t(`pokemonDetail.moveTable.${key}`)),
        moves.map((m) => [
          nameFor(m, locale) || m.name,
          m.type ? typeLabel(m.type) : null,
          m.category ? t(`pokemon.categories.${String(m.category).toUpperCase()}`) : null,
          m.power,
          m.accuracy,
        ]),
      ),
    )
  }

  out.push(
    `<h2>${escapeHtml(k('sectionTools'))}</h2>`,
    `<ul>${list(HANDOFF_ACTIONS.map((a) => (
      `<a href="/${locale}${a.path}?${a.param}=${encodeURIComponent(pokemon.apiName)}" rel="nofollow">${escapeHtml(t(`quickActions.${a.id}`))}</a>`
    )))}</ul>`,
  )

  const related = relatedPokemon(roster, pokemon)
  const groups = [['relatedSameType', related.sameType], ['relatedNearSpeed', related.nearSpeed]].filter(([, items]) => items.length)
  if (groups.length) {
    out.push(`<h2>${escapeHtml(k('relatedTitle'))}</h2>`)
    groups.forEach(([key, items]) => out.push(`<h3>${escapeHtml(k(key))}</h3><ul>${list(items.map(link))}</ul>`))
  }

  out.push('</div>')
  return out.join('')
}

/** 由 dist/index.html 產生某隻寶可夢在某個語言的完整 HTML；data = { pokemon, matchup, moves, abilities } */
export function renderPokemonPage(template, data, locale, translator, { roster = [], ...options } = {}) {
  const seo = describePokemonPage({ ...data, locale, t: translator.t })
  return renderHtml(template, seo, pokemonShellHtml(data, seo, translator, roster), options)
}

export function pokemonOutputFile(locale, apiName) {
  return `${locale}/pokemon/${apiName}.html`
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

function apiClient(env) {
  const apiRoot = (env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  if (!apiRoot) return null
  const headers = env.VITE_API_KEY ? { 'X-Api-Key': env.VITE_API_KEY } : {}
  return async (path, timeout = 30000) => {
    const res = await fetch(`${apiRoot}/api/roster${path}`, { headers, signal: AbortSignal.timeout(timeout) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
}

/** 名冊（每個 apiName 一筆，已套用前端的修正）；取不到時回傳空陣列並印警告 */
async function fetchRoster(get) {
  if (!get) {
    console.warn('[seo-build] 沒有 VITE_API_BASE_URL：sitemap 不加入寶可夢詳情頁，也不預渲染詳情頁')
    return { names: [], roster: [] }
  }
  try {
    const rows = await get('/pokemon')
    // sitemap 與預渲染只處理後端名冊裡的寶可夢；前端補上的形態（刀刃形態等）只用來算排名
    const names = [...new Set(rows.map((p) => String(p?.apiName || '').trim()).filter(Boolean))]
    if (names.length === 0) console.warn('[seo-build] 寶可夢名單是空的')
    return { names, roster: uniqueByApiName(applyPokemonListOverrides(rows)) }
  } catch (err) {
    console.warn(`[seo-build] 取不到寶可夢名單（${err.message}）：sitemap 不加入寶可夢詳情頁，也不預渲染詳情頁`)
    return { names: [], roster: [] }
  }
}

/**
 * 取每隻寶可夢的相性、招式、特性。先用批次端點（一個請求）；後端還沒有這個端點或請求失敗時，退回逐隻請求。
 * 回傳 Map(apiName → { pokemon, matchup, moves, abilities })
 */
async function fetchPokemonDetails(get, names, roster) {
  const byName = new Map(roster.map((p) => [p.apiName, p]))
  const wanted = names.filter((name) => byName.has(name))
  try {
    const expanded = expandPokemonDetailsBatch(await get('/pokemon/details', 60000))
    const result = new Map()
    const missing = []
    for (const name of wanted) {
      const entry = expanded.get(name)
      if (entry) result.set(name, { pokemon: byName.get(name), ...entry })
      else missing.push(name)
    }
    if (result.size > 0) {
      // 名冊在兩次請求之間有變動時才會發生；缺的幾隻逐隻補
      if (missing.length) {
        const rest = await fetchPokemonDetailsOneByOne(get, missing, byName)
        for (const [name, entry] of rest) result.set(name, entry)
      }
      return result
    }
    console.warn('[seo-prerender] 批次端點沒有回傳任何名冊內的寶可夢，改為逐隻請求')
  } catch (err) {
    console.warn(`[seo-prerender] 批次端點 /pokemon/details 取不到（${err.message}），改為逐隻請求`)
  }
  return fetchPokemonDetailsOneByOne(get, wanted, byName)
}

/** 逐隻取相性、招式、特性（同時最多 8 個請求）。單項取不到時該項是 null，頁面就不輸出那個區塊。 */
async function fetchPokemonDetailsOneByOne(get, names, byName) {
  const result = new Map()
  let failed = 0
  const optional = async (path) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await get(path, 15000)
      } catch {
        /* 重試一次 */
      }
    }
    failed += 1
    return null
  }
  const queue = [...names]
  const worker = async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const encoded = encodeURIComponent(name)
      const [matchup, moves, abilities] = await Promise.all([
        optional(`/pokemon/${encoded}/matchup`),
        optional(`/pokemon/${encoded}/moves`),
        optional(`/pokemon/${encoded}/abilities`),
      ])
      result.set(name, {
        pokemon: byName.get(name),
        matchup,
        moves: Array.isArray(moves) ? moves : [],
        abilities: Array.isArray(abilities) ? abilities : [],
      })
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  if (failed) console.warn(`[seo-prerender] 有 ${failed} 個詳情資料請求失敗，對應的區塊不會出現在預渲染的 HTML 裡`)
  return result
}

export function seoBuildPlugin(env) {
  let outDir = resolve(ROOT, 'dist')
  let base = '/'
  /** 語言 → 該語言文字檔的 chunk 網址 */
  const localeChunks = {}
  const homeAssets = new Set()
  return {
    name: 'seo-build',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      base = config.base
    },
    writeBundle(_options, bundle) {
      // Only static dependencies of the home route. Skip the shared entry,
      // which is already requested by index.html, and never follow lazy imports.
      homeAssets.clear()
      function preloadHome(chunk) {
        if (!chunk || chunk.type !== 'chunk' || chunk.isEntry || homeAssets.has(base + chunk.fileName)) return
        homeAssets.add(base + chunk.fileName)
        for (const css of chunk.viteMetadata?.importedCss || []) homeAssets.add(base + css)
        for (const name of chunk.imports) preloadHome(bundle[name])
      }
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        if (chunk.facadeModuleId?.endsWith('/views/HomePage.vue')) preloadHome(chunk)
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
          await writeFile(file, renderPage(template, page, locale, translators[locale], {
            localeChunk: localeChunks[locale], homeAssets: [...homeAssets],
            allowRain: rainPreviewEnabled(locale, env.VITE_STARTER_TEAMS || 'off', env.VITE_DISABLED_STARTERS || ''),
          }))
          count += 1
        }
      }
      for (const locale of LOCALES) {
        for (const shell of LOCALE_SHELLS) {
          const file = resolve(outDir, localeShellFile(locale, shell))
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, renderLocaleShell(template, shell, locale, translators[locale], { localeChunk: localeChunks[locale] }))
        }
      }
      console.log(`[seo-prerender] 動態網址的語系外殼 ${LOCALE_SHELLS.length} 份 × ${LOCALES.length} 種語言`)
      const missing = LOCALES.filter((l) => !localeChunks[l])
      if (missing.length) console.warn(`[seo-prerender] 找不到語言檔的 chunk（${missing.join(', ')}），這些語言不加 modulepreload`)
      console.log(`[seo-prerender] 預渲染 ${STATIC_PAGES.length} 個頁面 × ${LOCALES.length} 種語言，共 ${count} 個檔案`)

      const get = apiClient(env)
      const { names, roster } = await fetchRoster(get)
      if (names.length) {
        const started = Date.now()
        const details = await fetchPokemonDetails(get, names, roster)
        for (const locale of LOCALES) {
          await mkdir(resolve(outDir, locale, 'pokemon'), { recursive: true })
          for (const [apiName, data] of details) {
            const html = renderPokemonPage(template, data, locale, translators[locale], { roster, localeChunk: localeChunks[locale] })
            await writeFile(resolve(outDir, pokemonOutputFile(locale, apiName)), html)
          }
        }
        // 不同型態的頁面如果同名，標題就會重複：列出來提醒補 src/data/pokemonFormLabels.js
        for (const locale of LOCALES) {
          const seen = new Map()
          for (const { pokemon } of details.values()) {
            const name = pokemonNameFor(pokemon, locale)
            seen.set(name, [...(seen.get(name) || []), pokemon.apiName])
          }
          const dup = [...seen].filter(([, apiNames]) => apiNames.length > 1)
          if (dup.length) console.warn(`[seo-prerender] ${locale} 有 ${dup.length} 組名稱重複：${dup.slice(0, 5).map(([n, a]) => `${n}（${a.join(', ')}）`).join('；')}`)
        }
        console.log(`[seo-prerender] 寶可夢詳情頁 ${details.size} 隻 × ${LOCALES.length} 種語言（${((Date.now() - started) / 1000).toFixed(1)} 秒）`)
      }
      await writeFile(resolve(outDir, 'sitemap.xml'), buildSitemap(names))
      console.log(`[seo-sitemap] 固定頁面 ${STATIC_PAGES.length} 個、寶可夢 ${names.length} 隻，× ${LOCALES.length} 種語言`)
    },
  }
}
