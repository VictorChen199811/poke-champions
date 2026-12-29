/**
 * SEO 的單一資料來源：哪些頁面可索引、各頁的標題／麵包屑層級／結構化資料。
 *
 * 這個檔案不能 import Vue 或任何瀏覽器 API：瀏覽器端（src/seo/runtime.js）和建置端
 * （scripts/seoBuild.mjs 的預渲染與 sitemap、scripts/seo-check.mjs 的檢查）共用同一份，
 * 這樣原始 HTML、JavaScript 執行後的 <head> 和 sitemap 才不會各寫各的。
 *
 * 需要翻譯的函式都收一個 t(key)：瀏覽器端傳 vue-i18n 的 t，建置端傳 createTranslator()。
 */
import { GUIDE_SLUGS, guideKey } from '../constants/guides.js'

export const ORIGIN = 'https://victorpoke-champions.com'
export const SITE_NAME = 'Poké Champions'
export const LOCALES = ['zh-TW', 'en', 'ja']
/** hreflang="x-default" 指向的語言 */
export const X_DEFAULT_LOCALE = 'en'
export const OG_LOCALE = { 'zh-TW': 'zh_TW', en: 'en_US', ja: 'ja_JP' }
export const OG_IMAGE = `${ORIGIN}/og-image.png`
/** 分享預覽圖：各語言一張（副標題的語言不同），實際尺寸都是 1376×768 */
export const OG_IMAGES = {
  'zh-TW': OG_IMAGE,
  en: `${ORIGIN}/og-image-en.png`,
  ja: `${ORIGIN}/og-image-ja.png`,
}
export function ogImageFor(locale) {
  return OG_IMAGES[locale] || OG_IMAGE
}

/**
 * 沒有預渲染的動態網址（隊伍詳情、賽事詳情等）用的語系外殼：建置時各語言輸出一份，
 * 由 firebase.json 的 rewrite 指過去。X 等社群的爬蟲不執行 JavaScript，沒有這份外殼時
 * 它們看到的是 index.html 的繁中預設標題。外殼只帶該語言的標題、說明與預覽圖，不含個別頁面的內容。
 * file → dist/<locale>/_shell/<file>.html；routeKey → routes.<routeKey>.title / description。
 */
export const LOCALE_SHELLS = [
  { file: 'team-detail', routeKey: 'teamDetail', source: '/teams/**' },
  { file: 'tournament-detail', routeKey: 'tournamentDetail', source: '/tournaments/**' },
  { file: 'app', routeKey: 'home', source: '/**' },
]
export function localeShellFile(locale, shell) {
  return `${locale}/_shell/${shell.file}.html`
}
export const ROBOTS_INDEX = 'index,follow,max-image-preview:large'
export const ROBOTS_NOINDEX = 'noindex,follow'

/** Phase 5 優先檢查的頁面（語系之後的路徑） */
export const PRIORITY_PATHS = ['', '/pokemon', '/team-builder', '/damage-calc', '/speed-tiers', '/types']

/**
 * 篩選網址的索引策略：
 * 1. canonical 一律是不帶查詢參數的路徑，所以篩選、分頁、分頁籤（type、mega、tab、view、format、sort、page、mode…）
 *    都收斂到同一個頁面，不會形成重複頁。
 * 2. 下面這些參數代表「自由輸入」或「某一次操作的狀態」（搜尋字串、傷害計算的整包設定、從別頁帶過來的寶可夢），
 *    組合無限多、內容也不值得單獨收錄，帶有任何一個就加 noindex,follow。
 * 之後新增查詢參數時：一般篩選不用動；自由輸入或狀態類的參數要加進這個清單。
 */
export const NOINDEX_QUERY_PARAMS = [
  'q', 'calc', 'attacker', 'defender', 'add', 'foe', 'highlight', 'ally', 'foes',
  'opp', 'matchup', 'opening', 'actor', 'rival', 'goal', 'member', 'plan', 'saved', 'starter', 'checkup',
]

/**
 * 固定網址、可索引的頁面。name 對應路由名稱，path 是語系之後的路徑。
 * routeKey → routes.<routeKey>.title / description；crumbKey → 麵包屑與結構化資料用的短名稱（和頁面上看得到的標題一致）。
 */
const BASE_PAGES = [
  { name: 'home', path: '', routeKey: 'home', crumbKey: 'nav.home', schema: 'WebSite', priority: '1.0' },
  { name: 'pokemon-list', path: '/pokemon', routeKey: 'pokemonList', crumbKey: 'nav.pokedex', schema: 'CollectionPage', priority: '0.9' },
  { name: 'types', path: '/types', routeKey: 'types', crumbKey: 'nav.types', schema: 'WebApplication', priority: '0.9' },
  { name: 'speed-tiers', path: '/speed-tiers', routeKey: 'speedTiers', crumbKey: 'nav.speedTiers', schema: 'WebApplication', priority: '0.9' },
  { name: 'speed-compare', path: '/speed-compare', routeKey: 'speedCompare', crumbKey: 'nav.speedCompare', schema: 'WebApplication', priority: '0.7' },
  { name: 'damage-calc', path: '/damage-calc', routeKey: 'damageCalc', crumbKey: 'nav.damageCalc', schema: 'WebApplication', priority: '0.9' },
  { name: 'team-builder', path: '/team-builder', routeKey: 'teamBuilder', crumbKey: 'nav.teamBuilder', schema: 'WebApplication', priority: '0.9' },
  { name: 'battle-advisor', path: '/battle-advisor', routeKey: 'battleAdvisor', crumbKey: 'nav.battleAdvisor', schema: 'WebApplication', priority: '0.7' },
  { name: 'team-overview', path: '/team-overview', routeKey: 'teamOverview', crumbKey: 'teamOverview.title', schema: 'WebApplication', priority: '0.6' },
  { name: 'team-list', path: '/teams', routeKey: 'teamList', crumbKey: 'nav.teams', schema: 'CollectionPage', priority: '0.7' },
  { name: 'vgc-meta', path: '/meta', routeKey: 'vgcMeta', crumbKey: 'nav.vgcMeta', schema: 'WebPage', priority: '0.8' },
  { name: 'meta-trends', path: '/meta-trends', routeKey: 'metaTrends', crumbKey: 'nav.metaTrends', schema: 'WebPage', priority: '0.7' },
  { name: 'tournament-list', path: '/tournaments', routeKey: 'tournamentList', crumbKey: 'nav.tournaments', schema: 'CollectionPage', priority: '0.7' },
  { name: 'news', path: '/news', routeKey: 'news', crumbKey: 'nav.news', schema: 'CollectionPage', priority: '0.6' },
  { name: 'guide-index', path: '/guide', routeKey: 'guideIndex', crumbKey: 'guides.index.title', schema: 'CollectionPage', priority: '0.8' },
  { name: 'about', path: '/about', routeKey: 'about', crumbKey: 'about.title', schema: 'AboutPage', priority: '0.5' },
  { name: 'credits', path: '/credits', routeKey: 'credits', crumbKey: 'credits.title', schema: 'WebPage', priority: '0.3' },
  { name: 'privacy', path: '/privacy', routeKey: 'privacy', crumbKey: 'privacy.title', schema: 'WebPage', priority: '0.3' },
  { name: 'terms', path: '/terms', routeKey: 'terms', crumbKey: 'terms.title', schema: 'WebPage', priority: '0.3' },
]

const GUIDE_PAGES = GUIDE_SLUGS.map((slug) => ({
  name: 'guide',
  path: `/guide/${slug}`,
  guide: guideKey(slug),
  crumbKey: `guides.${guideKey(slug)}.title`,
  parent: 'guide-index',
  schema: 'Article',
  priority: '0.7',
}))

export const STATIC_PAGES = [...BASE_PAGES, ...GUIDE_PAGES]

/**
 * 網址帶參數的頁面：只在瀏覽器端處理（不預渲染）。
 * parent → 麵包屑的上一層；routeKey → 資料還沒載入時用路由標題當最後一層的名稱。
 */
export const DYNAMIC_PAGES = {
  'pokemon-detail': { parent: 'pokemon-list', routeKey: 'pokemonDetail' },
  'tournament-detail': { parent: 'tournament-list', routeKey: 'tournamentDetail' },
  'team-detail': { parent: 'team-list', routeKey: 'teamDetail' },
  'battle-log': { routeKey: 'battleLog', crumbKey: 'nav.battleLog' },
  'my-teams': { routeKey: 'myTeams', crumbKey: 'nav.myTeams' },
}

const PAGE_BY_NAME = new Map(BASE_PAGES.map((p) => [p.name, p]))
const PAGE_BY_PATH = new Map(STATIC_PAGES.map((p) => [p.path, p]))

/** 路由名稱＋參數 → 固定頁面的定義；不是固定頁面時回傳 null */
export function findStaticPage(routeName, params = {}) {
  if (routeName === 'guide') return PAGE_BY_PATH.get(`/guide/${params.slug}`) || null
  return PAGE_BY_NAME.get(routeName) || null
}

/** 從 messages 物件建立最簡單的 t(key)（建置端用；SEO 用到的字串都沒有參數或複數語法） */
export function createTranslator(messages) {
  return (key) => {
    const value = String(key).split('.').reduce((node, part) => (node == null ? undefined : node[part]), messages)
    return typeof value === 'string' ? value : key
  }
}

/** 去掉查詢參數、hash 與結尾斜線（首頁的 '/' 保留） */
export function normalizePath(path) {
  const clean = String(path || '/').split(/[?#]/)[0].replace(/\/+$/, '')
  return clean || '/'
}

export function localeUrl(locale, pagePath = '') {
  return `${ORIGIN}/${locale}${pagePath}`
}

/** '/ja/pokemon/' → { locale: 'ja', pagePath: '/pokemon' }；沒有語系時 locale 是 null */
export function splitLocalePath(path) {
  const clean = normalizePath(path)
  const m = clean.match(/^\/(zh-TW|en|ja)(\/.*)?$/)
  return m ? { locale: m[1], pagePath: m[2] || '' } : { locale: null, pagePath: clean === '/' ? '' : clean }
}

/** 三個語言互指的 hreflang 清單，最後一筆是 x-default */
export function alternateLinks(pagePath = '') {
  return [
    ...LOCALES.map((locale) => ({ hreflang: locale, href: localeUrl(locale, pagePath) })),
    { hreflang: 'x-default', href: localeUrl(X_DEFAULT_LOCALE, pagePath) },
  ]
}

/** 路由本身 noindex，或網址帶有 NOINDEX_QUERY_PARAMS 之一時回傳 noindex */
export function robotsContent({ noindex = false, query = {} } = {}) {
  if (noindex) return ROBOTS_NOINDEX
  const hasStateParam = NOINDEX_QUERY_PARAMS.some((key) => {
    const value = query?.[key]
    return Array.isArray(value) ? value.length > 0 : value != null && value !== ''
  })
  return hasStateParam ? ROBOTS_NOINDEX : ROBOTS_INDEX
}

/** 路由標題去掉站名後綴，例如「大会順位表 — Poké Champions」→「大会順位表」 */
export function stripSiteSuffix(title) {
  return String(title).replace(/\s*[—｜|]\s*Poké Champions\s*$/, '')
}

/** 固定頁面的 <title> 與 meta description */
export function pageMeta(page, t) {
  if (page.guide) {
    return {
      title: `${t(`guides.${page.guide}.title`)} — ${SITE_NAME}`,
      description: t(`guides.${page.guide}.lead`).slice(0, 155),
    }
  }
  return {
    title: t(`routes.${page.routeKey}.title`),
    description: t(`routes.${page.routeKey}.description`),
  }
}

/**
 * 麵包屑：[{ name, path }]，path 是含語系的站內路徑，最後一筆是目前頁面。
 * 首頁和 404 沒有麵包屑（回傳空陣列）。label 是頁面載入資料後提供的名稱（例如寶可夢名稱）。
 */
export function breadcrumbTrail({ routeName, params = {}, path = '', locale, t, label = '' }) {
  if (!routeName || routeName === 'home' || routeName === 'not-found') return []
  const home = { name: t('nav.home'), path: `/${locale}` }
  const crumb = (page) => ({ name: t(page.crumbKey), path: `/${locale}${page.path}` })

  const page = findStaticPage(routeName, params)
  if (page) {
    const parent = page.parent ? PAGE_BY_NAME.get(page.parent) : null
    return [home, ...(parent ? [crumb(parent)] : []), crumb(page)]
  }

  const dynamic = DYNAMIC_PAGES[routeName]
  if (!dynamic) return []
  const parent = dynamic.parent ? PAGE_BY_NAME.get(dynamic.parent) : null
  const name = label
    || (dynamic.crumbKey ? t(dynamic.crumbKey) : stripSiteSuffix(t(`routes.${dynamic.routeKey}.title`)))
  return [home, ...(parent ? [crumb(parent)] : []), { name, path: normalizePath(path) }]
}

function breadcrumbSchema(trail) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${ORIGIN}${item.path}`,
    })),
  }
}

const PUBLISHER = { '@type': 'Organization', name: SITE_NAME, url: ORIGIN }

function pageSchema(page, { locale, t, title, description, url }) {
  const base = { '@context': 'https://schema.org', '@type': page.schema, url, inLanguage: locale, description }
  const partOf = { '@type': 'WebSite', name: SITE_NAME, url: localeUrl(locale) }

  if (page.schema === 'WebSite') {
    return { ...base, name: SITE_NAME, alternateName: stripSiteSuffix(title), publisher: PUBLISHER }
  }
  if (page.schema === 'WebApplication') {
    return {
      ...base,
      name: t(page.crumbKey),
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any',
      isAccessibleForFree: true,
      isPartOf: partOf,
    }
  }
  if (page.schema === 'Article') {
    const updated = t(`guides.${page.guide}.updated`)
    return {
      ...base,
      headline: t(`guides.${page.guide}.title`),
      image: OG_IMAGE,
      mainEntityOfPage: url,
      // 文章頁面上有顯示「更新日期」才輸出日期
      ...(/^\d{4}-\d{2}-\d{2}$/.test(updated) ? { dateModified: updated } : {}),
      author: PUBLISHER,
      publisher: PUBLISHER,
    }
  }
  return { ...base, name: t(page.crumbKey), isPartOf: partOf }
}

/**
 * 一個頁面要輸出的 JSON-LD（陣列，每個元素是一個 <script type="application/ld+json">）。
 * page 可以是 null（動態頁）：只輸出麵包屑。內容都取自頁面上看得到的標題、說明與麵包屑。
 */
export function jsonLdFor({ page, locale, t, trail, title, description, url }) {
  const blocks = []
  if (page) blocks.push(pageSchema(page, { locale, t, title, description, url }))
  if (trail.length > 1) blocks.push(breadcrumbSchema(trail))
  return blocks
}

/**
 * 固定頁面在某個語言的完整 SEO 資料（預渲染、檢查腳本、瀏覽器端都用這個）。
 */
export function describeStaticPage(page, locale, t) {
  const { title, description } = pageMeta(page, t)
  const url = localeUrl(locale, page.path)
  const trail = breadcrumbTrail({ routeName: page.name, params: { slug: page.path.split('/').pop() }, locale, t })
  return {
    locale,
    path: `/${locale}${page.path}`,
    url,
    title,
    description,
    robots: ROBOTS_INDEX,
    alternates: alternateLinks(page.path),
    trail,
    jsonLd: jsonLdFor({ page, locale, t, trail, title, description, url }),
  }
}
