/**
 * 瀏覽器端的 <head> 管理：每次換頁依 src/seo/site.js 的定義寫入 title、description、robots、
 * canonical、hreflang、Open Graph 與 JSON-LD，並提供麵包屑給 AppBreadcrumb.vue。
 *
 * 內容要等資料載入才知道的頁面（寶可夢詳情、賽事詳情…）用 setPageSeo() 補上名稱。
 */
import { shallowRef } from 'vue'
import i18n, { detectLocale } from '../i18n'
import {
  LOCALES,
  OG_LOCALE,
  ORIGIN,
  SITE_NAME,
  alternateLinks,
  breadcrumbTrail,
  findStaticPage,
  jsonLdFor,
  normalizePath,
  ogImageFor,
  pageMeta,
  robotsContent,
  splitLocalePath,
} from './site.js'

/** 目前頁面的麵包屑（[{ name, path }]）；首頁、404、後台是空陣列 */
export const currentTrail = shallowRef([])

let activeRoute = null
let pageOverride = {}

function upsertMeta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]')
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', 'canonical')
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

function setAlternates(links) {
  document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove())
  links.forEach(({ hreflang, href }) => {
    const el = document.createElement('link')
    el.setAttribute('rel', 'alternate')
    el.setAttribute('hreflang', hreflang)
    el.setAttribute('href', href)
    document.head.appendChild(el)
  })
}

function setJsonLd(blocks) {
  document.head.querySelectorAll('script[type="application/ld+json"]').forEach((el) => el.remove())
  blocks.forEach((block) => {
    const el = document.createElement('script')
    el.setAttribute('type', 'application/ld+json')
    el.textContent = JSON.stringify(block)
    document.head.appendChild(el)
  })
}

function apply() {
  const to = activeRoute
  if (!to) return
  const { t } = i18n.global
  const locale = to.params.locale || detectLocale()
  const page = findStaticPage(to.name, to.params)
  const routeMeta = page
    ? pageMeta(page, t)
    : {
        title: to.meta.titleKey ? t(to.meta.titleKey) : SITE_NAME,
        description: to.meta.descKey ? t(to.meta.descKey) : '',
      }
  const title = pageOverride.title || routeMeta.title
  const description = pageOverride.description || routeMeta.description

  const path = normalizePath(to.path)
  const url = `${ORIGIN}${path}`
  const trail = breadcrumbTrail({
    routeName: to.name,
    params: to.params,
    path,
    locale,
    t,
    label: pageOverride.crumbLabel || '',
  })
  const noindex = Boolean(to.meta.noindex || pageOverride.noindex)

  document.documentElement.lang = locale
  document.title = title
  upsertMeta('name', 'description', description)
  const robots = robotsContent({ noindex, query: to.query })
  upsertMeta('name', 'robots', robots)
  setCanonical(url)
  setAlternates(alternateLinks(splitLocalePath(path).pagePath))

  upsertMeta('property', 'og:title', title)
  upsertMeta('property', 'og:description', description)
  upsertMeta('property', 'og:url', url)
  upsertMeta('property', 'og:locale', OG_LOCALE[locale] || locale)
  upsertMeta('property', 'og:image', ogImageFor(locale))
  upsertMeta('name', 'twitter:image', ogImageFor(locale))
  // og:locale:alternate 有兩個同名標籤，要整組重寫
  document.head.querySelectorAll('meta[property="og:locale:alternate"]').forEach((el) => el.remove())
  LOCALES.filter((l) => l !== locale).forEach((alt) => {
    const el = document.createElement('meta')
    el.setAttribute('property', 'og:locale:alternate')
    el.setAttribute('content', OG_LOCALE[alt] || alt)
    document.head.appendChild(el)
  })
  upsertMeta('name', 'twitter:title', title)
  upsertMeta('name', 'twitter:description', description)

  // noindex 的頁面（含帶搜尋字串的網址）不輸出結構化資料
  setJsonLd(robots.startsWith('noindex') ? [] : jsonLdFor({ page, locale, t, trail, title, description, url }))
  currentTrail.value = trail
  return title
}

/**
 * 換頁後由路由呼叫；回傳寫入的標題（給 GA page_view 用）。
 * 只改查詢參數（篩選、分頁籤）時保留頁面先前用 setPageSeo() 提供的名稱。
 */
export function applyRouteSeo(to, from) {
  if (!from || normalizePath(from.path) !== normalizePath(to.path)) pageOverride = {}
  activeRoute = to
  return apply()
}

/** 後台：不索引、不輸出麵包屑與結構化資料 */
export function applyAdminSeo() {
  activeRoute = null
  pageOverride = {}
  document.title = `Admin — ${SITE_NAME}`
  upsertMeta('name', 'robots', 'noindex,nofollow')
  setJsonLd([])
  currentTrail.value = []
}

/**
 * 頁面載入資料後補上自己的名稱：{ crumbLabel, title, description }，沒給的欄位沿用路由預設值。
 * 換到另一個網址時自動清掉。
 */
export function setPageSeo(patch) {
  pageOverride = { ...pageOverride, ...patch }
  apply()
}
