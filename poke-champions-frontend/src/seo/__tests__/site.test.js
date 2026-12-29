import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GUIDE_SLUGS } from '../../constants/guides.js'
import { createI18n } from 'vue-i18n'
import zhTW from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'
import {
  LOCALES,
  NOINDEX_QUERY_PARAMS,
  ORIGIN,
  PRIORITY_PATHS,
  ROBOTS_INDEX,
  ROBOTS_NOINDEX,
  STATIC_PAGES,
  alternateLinks,
  breadcrumbTrail,
  createTranslator,
  describeStaticPage,
  findStaticPage,
  normalizePath,
  pageMeta,
  robotsContent,
  splitLocalePath,
} from '../site.js'
import { buildSitemap, outputFile, renderPage } from '../../../scripts/seoBuild.mjs'

const messages = { 'zh-TW': zhTW, en, ja }
const translators = Object.fromEntries(LOCALES.map((l) => [l, createTranslator(messages[l])]))
const root = resolve(import.meta.dirname, '../../..')

describe('頁面清單', () => {
  it('和路由一致：固定網址、可索引的路由都在清單裡，清單裡也沒有多的', () => {
    const source = readFileSync(resolve(root, 'src/router/index.js'), 'utf8')
    const localeRoutes = source.slice(source.indexOf('children: ['), source.indexOf('// ── Admin routes'))
    const blocks = localeRoutes.split(/\n {8}\{\n/).slice(1).filter((block) => !/redirect:/.test(block))
    const routes = blocks.map((block) => ({
      path: block.match(/path: (['`])(.*?)\1/)?.[2],
      name: block.match(/name: '([^']*)'/)?.[1],
      titleKey: block.match(/titleKey: '([^']*)'/)?.[1],
      noindex: /noindex: true/.test(block),
    }))
    const indexable = routes.filter((r) => r.name && !r.noindex && !r.path.includes(':'))
    expect(indexable.length).toBeGreaterThan(15)

    const listed = STATIC_PAGES.filter((p) => !p.guide)
    expect(listed.map((p) => p.name).sort()).toEqual(indexable.map((r) => r.name).sort())
    for (const route of indexable) {
      const page = findStaticPage(route.name)
      expect(page.path).toBe(route.path ? `/${route.path}` : '')
      expect(`routes.${page.routeKey}.title`).toBe(route.titleKey)
    }

    // 攻略文章：路由的 slug 白名單和清單一致
    expect(localeRoutes).toContain("guide/:slug(${GUIDE_SLUGS.join('|')})")
    expect(new Set(GUIDE_SLUGS).size).toBe(GUIDE_SLUGS.length)
    expect(STATIC_PAGES.filter(p => p.guide).map(p => p.path)).toEqual(GUIDE_SLUGS.map(slug => '/guide/' + slug))
  })

  it('六個優先頁面都在清單裡', () => {
    const paths = STATIC_PAGES.map((p) => p.path)
    PRIORITY_PATHS.forEach((path) => expect(paths).toContain(path))
  })

  it('每個頁面、每個語言都有標題、說明與麵包屑名稱，而且和 vue-i18n 的結果相同', () => {
    const i18n = createI18n({ legacy: false, locale: 'ja', messages })
    for (const locale of LOCALES) {
      i18n.global.locale.value = locale
      for (const page of STATIC_PAGES) {
        const built = pageMeta(page, translators[locale])
        expect(built.title, `${locale} ${page.path} title`).not.toMatch(/^(routes|guides)\./)
        expect(built.description.length, `${locale} ${page.path} description`).toBeGreaterThan(10)
        expect(translators[locale](page.crumbKey), `${locale} ${page.crumbKey}`).not.toBe(page.crumbKey)
        expect(built).toEqual(pageMeta(page, i18n.global.t))
      }
    }
  })
})

describe('canonical 與 hreflang', () => {
  it('normalizePath 去掉查詢參數、hash 與結尾斜線', () => {
    expect(normalizePath('/ja/pokemon/?type=fire#x')).toBe('/ja/pokemon')
    expect(normalizePath('/ja/')).toBe('/ja')
    expect(normalizePath('/')).toBe('/')
  })

  it('splitLocalePath 拆出語系與頁面路徑', () => {
    expect(splitLocalePath('/zh-TW/pokemon/garchomp')).toEqual({ locale: 'zh-TW', pagePath: '/pokemon/garchomp' })
    expect(splitLocalePath('/ja')).toEqual({ locale: 'ja', pagePath: '' })
    expect(splitLocalePath('/pokemon')).toEqual({ locale: null, pagePath: '/pokemon' })
  })

  it('三個語言互指，x-default 指向英文', () => {
    expect(alternateLinks('/types')).toEqual([
      { hreflang: 'zh-TW', href: `${ORIGIN}/zh-TW/types` },
      { hreflang: 'en', href: `${ORIGIN}/en/types` },
      { hreflang: 'ja', href: `${ORIGIN}/ja/types` },
      { hreflang: 'x-default', href: `${ORIGIN}/en/types` },
    ])
  })

  it('同一頁的三個語言版本列出相同的 hreflang，canonical 指向自己', () => {
    for (const page of STATIC_PAGES) {
      const versions = LOCALES.map((l) => describeStaticPage(page, l, translators[l]))
      versions.forEach((v) => {
        expect(v.alternates).toEqual(versions[0].alternates)
        expect(v.alternates.find((a) => a.hreflang === v.locale).href).toBe(v.url)
      })
    }
  })
})

describe('篩選網址的索引策略', () => {
  it('一般篩選參數維持可索引（canonical 會收斂到不帶參數的路徑）', () => {
    expect(robotsContent({ query: { type: 'fire', mega: '1', tab: 'moves', page: '2', sort: 'new' } })).toBe(ROBOTS_INDEX)
    expect(robotsContent({ query: {} })).toBe(ROBOTS_INDEX)
  })

  it('自由輸入與狀態類參數加 noindex', () => {
    NOINDEX_QUERY_PARAMS.forEach((key) => {
      expect(robotsContent({ query: { [key]: 'x' } }), key).toBe(ROBOTS_NOINDEX)
    })
    expect(robotsContent({ query: { q: '' } })).toBe(ROBOTS_INDEX)
  })

  it('路由本身 noindex 時一律 noindex', () => {
    expect(robotsContent({ noindex: true })).toBe(ROBOTS_NOINDEX)
  })
})

describe('麵包屑與 JSON-LD', () => {
  const t = translators.ja

  it('首頁與 404 沒有麵包屑', () => {
    expect(breadcrumbTrail({ routeName: 'home', locale: 'ja', t })).toEqual([])
    expect(breadcrumbTrail({ routeName: 'not-found', locale: 'ja', t })).toEqual([])
  })

  it('工具頁：ホーム › 頁面', () => {
    expect(breadcrumbTrail({ routeName: 'damage-calc', locale: 'ja', t })).toEqual([
      { name: 'ホーム', path: '/ja' },
      { name: 'ダメージ計算', path: '/ja/damage-calc' },
    ])
  })

  it('攻略文章掛在攻略一覽底下', () => {
    const trail = breadcrumbTrail({ routeName: 'guide', params: { slug: 'ev-training' }, locale: 'ja', t })
    expect(trail.map((c) => c.path)).toEqual(['/ja', '/ja/guide', '/ja/guide/ev-training'])
    expect(trail[2].name).toBe(ja.guides.ev_training.title)
  })

  it('寶可夢詳情掛在圖鑑底下，資料載入後用寶可夢名稱', () => {
    const base = { routeName: 'pokemon-detail', params: { apiName: 'garchomp' }, path: '/ja/pokemon/garchomp/', locale: 'ja', t }
    expect(breadcrumbTrail(base).at(-1)).toEqual({ name: 'ポケモン詳細', path: '/ja/pokemon/garchomp' })
    expect(breadcrumbTrail({ ...base, label: 'ガブリアス' }).map((c) => c.name)).toEqual(['ホーム', '図鑑', 'ガブリアス'])
  })

  it('JSON-LD 的麵包屑和畫面上的麵包屑是同一份資料', () => {
    const seo = describeStaticPage(findStaticPage('types'), 'ja', t)
    const list = seo.jsonLd.find((b) => b['@type'] === 'BreadcrumbList')
    expect(list.itemListElement.map((i) => i.name)).toEqual(seo.trail.map((c) => c.name))
    expect(list.itemListElement.map((i) => i.item)).toEqual(seo.trail.map((c) => `${ORIGIN}${c.path}`))
    expect(seo.jsonLd[0]).toMatchObject({ '@type': 'WebApplication', name: 'タイプ相性', inLanguage: 'ja', url: seo.url })
  })

  it('首頁輸出 WebSite、沒有麵包屑；攻略輸出 Article 與更新日期', () => {
    const home = describeStaticPage(findStaticPage('home'), 'ja', t)
    expect(home.jsonLd.map((b) => b['@type'])).toEqual(['WebSite'])
    const guide = describeStaticPage(findStaticPage('guide', { slug: 'vgc-basics' }), 'ja', t)
    expect(guide.jsonLd.map((b) => b['@type'])).toEqual(['Article', 'BreadcrumbList'])
    expect(guide.jsonLd[0]).toMatchObject({ headline: ja.guides.vgc_basics.title, dateModified: ja.guides.vgc_basics.updated })
  })
})

describe('預渲染與 sitemap', () => {
  const template = readFileSync(resolve(root, 'index.html'), 'utf8')

  it('index.html 的每個替換點都存在，產出的 <head> 是該語言的內容', () => {
    for (const locale of LOCALES) {
      for (const page of STATIC_PAGES) {
        const html = renderPage(template, page, locale, { t: translators[locale], messages: messages[locale] })
        const seo = describeStaticPage(page, locale, translators[locale])
        expect(html).toContain(`<html lang="${locale}">`)
        expect(html).toContain(`<link rel="canonical" href="${seo.url}" />`)
        expect(html.match(/rel="alternate" hreflang=/g)).toHaveLength(LOCALES.length + 1)
        expect(html.match(/<script type="application\/ld\+json">/g)).toHaveLength(seo.jsonLd.length)
        expect(html).not.toContain('seo:links')
        expect(html).not.toContain('seo:shell')
        expect(html).toMatch(/<div id="app"><div class="seo-shell">.*<h1>[^<]+<\/h1>/s)
      }
    }
  })

  it.each(LOCALES)('只在 %s 首頁預載首頁模組和樣式，保留各頁的語言檔', locale => {
    const options = { localeChunk: '/lang.js', homeAssets: ['/HomePage.js', '/HomePage.css'] }
    const render = name => renderPage(template, findStaticPage(name), locale,
      { t: translators[locale], messages: messages[locale] }, options)
    const home = render('home')
    expect(home).toContain('rel="modulepreload" crossorigin href="/HomePage.js"')
    expect(home).toContain('rel="preload" as="style" crossorigin href="/HomePage.css"')
    const types = render('types')
    expect(types).not.toContain('/HomePage.')
    for (const html of [home, types]) expect(html).toContain('rel="modulepreload" crossorigin href="/lang.js"')
  })

  it('攻略文章的原始 HTML 包含全文段落', () => {
    const page = findStaticPage('guide', { slug: 'vgc-basics' })
    const html = renderPage(template, page, 'ja', { t: translators.ja, messages: ja })
    ja.guides.vgc_basics.sections.forEach((section) => expect(html).toContain(`<h2>${section.title}</h2>`))
  })

  it('特殊字元會被跳脫，JSON-LD 不會提前結束 <script>', () => {
    const evil = structuredClone(ja)
    evil.routes.types.title = '<b>"x"</b> & </script>'
    const html = renderPage(template, findStaticPage('types'), 'ja', { t: createTranslator(evil), messages: evil })
    expect(html).toContain('<title>&lt;b&gt;&quot;x&quot;&lt;/b&gt; &amp; &lt;/script&gt;</title>')
    expect(html).not.toMatch(/<\/script>[^<]*<\/script>/)
  })

  it('首頁輸出成 <語言>.html，其他頁面輸出成 <語言>/<路徑>.html', () => {
    expect(outputFile('ja', findStaticPage('home'))).toBe('ja.html')
    expect(outputFile('ja', findStaticPage('pokemon-list'))).toBe('ja/pokemon.html')
    expect(outputFile('zh-TW', findStaticPage('guide', { slug: 'ev-training' }))).toBe('zh-TW/guide/ev-training.html')
  })

  it('sitemap 列出每個固定頁面與寶可夢詳情頁的三個語言版本', () => {
    const xml = buildSitemap(['garchomp', 'mr-mime'])
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toHaveLength((STATIC_PAGES.length + 2) * LOCALES.length)
    expect(new Set(locs).size).toBe(locs.length)
    expect(locs).toContain(`${ORIGIN}/ja/pokemon/garchomp`)
    expect(xml.match(/hreflang="x-default"/g)).toHaveLength(locs.length)
  })
})
