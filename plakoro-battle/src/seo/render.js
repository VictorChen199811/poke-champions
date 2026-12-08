// 把建置好的 index.html 套上單一頁面的 <head> 資訊與內容摘要，產生該頁的靜態 HTML。
import { LOCALES, OG_LOCALE, pageUrl } from './pages.js'

const attr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// JSON-LD 放在 <script> 裡：避免內容出現 </script> 提早結束標籤
const jsonLd = (data) => JSON.stringify(data).replace(/</g, '\\u003c')

/**
 * @param {string} template 建置後的 index.html
 * @param {string} locale
 * @param {{ path: string, title: string, description: string, image: string, imageLarge: boolean, jsonLd: object[], body: string }} page
 */
export function renderPage(template, locale, page) {
  const url = pageUrl(locale, page.path)
  // data-plakoro-seo：router.js 換頁時會移除這些 link，改放新頁面的
  const head = [
    `<link rel="canonical" href="${attr(url)}" data-plakoro-seo />`,
    ...LOCALES.map((l) => `<link rel="alternate" hreflang="${l}" href="${attr(pageUrl(l, page.path))}" data-plakoro-seo />`),
    `<link rel="alternate" hreflang="x-default" href="${attr(pageUrl('en', page.path))}" data-plakoro-seo />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="Poké PLAKORO Dex" />`,
    `<meta property="og:locale" content="${OG_LOCALE[locale]}" />`,
    ...LOCALES.filter((l) => l !== locale).map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`),
    `<meta property="og:title" content="${attr(page.title)}" />`,
    `<meta property="og:description" content="${attr(page.description)}" />`,
    `<meta property="og:url" content="${attr(url)}" />`,
    `<meta property="og:image" content="${attr(page.image)}" />`,
    ...(page.imageLarge ? ['<meta property="og:image:width" content="1200" />', '<meta property="og:image:height" content="630" />'] : []),
    `<meta name="twitter:card" content="${page.imageLarge ? 'summary_large_image' : 'summary'}" />`,
    ...page.jsonLd.map((data) => `<script type="application/ld+json">${jsonLd(data)}</script>`),
  ].join('\n    ')
  if (!/<!-- og -->[\s\S]*?<!-- \/og -->/.test(template)) throw new Error('index.html 缺少 <!-- og --> 區塊，無法產生靜態頁')

  const out = template
    .replace(/<html lang="[^"]*">/, () => `<html lang="${locale}">`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${attr(page.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, () => `<meta name="description" content="${attr(page.description)}" />`)
    .replace(/<!-- og -->[\s\S]*?<!-- \/og -->/, () => head)
    .replace('<div id="app"></div>', () => `<div id="app"><div class="prerender">${page.body}</div></div>`)
  if (out === template || !out.includes('class="prerender"')) throw new Error('index.html 的結構和預期不同，無法產生靜態頁')
  return out
}
