import { LOCALES, ORIGIN, STATIC_PAGES, alternateLinks, splitLocalePath } from '../src/seo/site.js'

// Audit the XML format emitted by buildSitemap. Check the actual targets, not
// just the link count: a copy/pasted language cluster can have four wrong URLs.
const attribute = (tag, key) => tag.match(new RegExp(`\\s${key}="([^"]*)"`))?.[1]

export function checkSitemap(xml) {
  const problems = []
  const expected = LOCALES.flatMap(locale => STATIC_PAGES.map(page => `${ORIGIN}/${locale}${page.path}`))
  const fixed = new Set(expected)
  const seen = new Set()
  const pokemonUrls = []
  const pokemonPaths = new Set()
  const invalid = []
  const badLinks = []
  const blocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)]
  if (!blocks.length || !/<urlset\s[^>]*xmlns:xhtml="http:\/\/www.w3.org\/1999\/xhtml"/.test(xml) ||
      !xml.trimEnd().endsWith('</urlset>') || blocks.length !== (xml.match(/<url>/g) || []).length) {
    problems.push('讀不到完整的 sitemap.xml 或缺少 XHTML 命名空間')
  }
  for (const [, block] of blocks) {
    const locs = [...block.matchAll(/<loc>([^<]+)<\/loc>/g)]
    const url = locs[0]?.[1]
    if (locs.length !== 1) {
      invalid.push(url || '缺少 loc')
      continue
    }
    const { locale, pagePath } = splitLocalePath(url.slice(ORIGIN.length))
    const detail = /^\/pokemon\/[a-z0-9-]+$/.test(pagePath)
    if (!locale || url !== `${ORIGIN}/${locale}${pagePath}` || (!fixed.has(url) && !detail)) {
      invalid.push(url)
      continue
    }
    if (seen.has(url)) problems.push(`重複網址：${url}`)
    seen.add(url)
    if (detail) {
      pokemonUrls.push(url)
      pokemonPaths.add(pagePath)
    }
    const links = block.match(/<xhtml:link\s[^>]*>/g) || []
    const wanted = alternateLinks(pagePath)
    if (links.length !== wanted.length || !wanted.every(({ hreflang, href }) =>
      links.some(tag => attribute(tag, 'rel') === 'alternate' &&
        attribute(tag, 'hreflang') === hreflang && attribute(tag, 'href') === href))) {
      badLinks.push(url)
    }
  }
  const missing = expected.filter(url => !seen.has(url))
  const missingDetails = [...pokemonPaths].flatMap(path => LOCALES.map(locale => `${ORIGIN}/${locale}${path}`))
    .filter(url => !seen.has(url))
  for (const [label, urls] of [
    ['缺少固定頁面', missing], ['缺少寶可夢語言版本', missingDetails],
    ['不合法或未知的 loc', invalid], ['hreflang 或 x-default 指向錯誤', badLinks],
  ]) {
    if (urls.length) problems.push(`${label}（${urls.length}）：${urls.slice(0, 5).join(', ')}`)
  }
  return {
    pokemonUrls, total: blocks.length, staticCount: expected.length - missing.length,
    pokemonCount: pokemonPaths.size, problems,
    warnings: pokemonUrls.length ? [] : ['沒有寶可夢詳情頁（建置時沒有 VITE_API_BASE_URL 或取不到名冊 API）'],
  }
}
