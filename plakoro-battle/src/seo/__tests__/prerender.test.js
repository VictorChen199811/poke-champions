import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { LOCALES, seoPages, pageFile, pageUrl } from '../pages.js'
import { renderPage } from '../render.js'
import cards from '../../data/cards.json'
import faq from '../../data/faq.json'

const template = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8')

describe('seoPages', () => {
  it('每個語言都有首頁、各區塊與每隻寶可夢的招式頁', () => {
    for (const locale of LOCALES) {
      const paths = seoPages(locale).map((p) => p.path)
      expect(paths).toContain('')
      for (const s of ['battle', 'pvp', 'moves', 'dice', 'chips', 'products', 'rules']) expect(paths).toContain(s)
      for (const p of cards.pokemon) expect(paths).toContain(`moves/${p.id}`)
      expect(new Set(paths).size).toBe(paths.length)
    }
  })

  it('標題與說明都已代入參數，沒有殘留的 {name}、{n}', () => {
    for (const locale of LOCALES) {
      for (const p of seoPages(locale)) {
        expect(p.title).toBeTruthy()
        expect(p.description).toBeTruthy()
        expect(p.title + p.description).not.toMatch(/\{\w+\}/)
      }
    }
  })

  it('寶可夢頁用該語言的名稱，並列出全部招式', () => {
    const page = seoPages('zh-TW').find((p) => p.path === 'moves/moltres')
    expect(page.title).toContain('火焰鳥')
    expect(page.image).toMatch(/^https:\/\/victorpoke-champions\.com\/plakoro\/images\/dice\//)
    const rows = page.body.match(/<tr><td>/g) ?? []
    expect(rows.length).toBe(cards.moves.filter((m) => m.pokemon === 'moltres').length)
  })

  it('規則頁收錄全部問答', () => {
    const page = seoPages('en').find((p) => p.path === 'rules')
    expect((page.body.match(/<h2>/g) ?? []).length).toBe(faq.items.length)
    expect(page.jsonLd.some((d) => d['@type'] === 'FAQPage')).toBe(true)
  })

  it('檔名對應 cleanUrls 的網址', () => {
    expect(pageFile('zh-TW', '')).toBe('zh-TW.html')
    expect(pageFile('en', 'moves/pikachu')).toBe('en/moves/pikachu.html')
  })
})

describe('renderPage', () => {
  const page = seoPages('ja').find((p) => p.path === 'moves/pikachu')
  const html = renderPage(template, 'ja', page)

  it('換上語言、標題、說明、canonical 與 hreflang', () => {
    expect(html).toContain('<html lang="ja">')
    expect(html).toMatch(/<title>[^<]*ピカチュウ[^<]*<\/title>/)
    expect(html).toContain(`<link rel="canonical" href="${pageUrl('ja', 'moves/pikachu')}"`)
    for (const l of LOCALES) expect(html).toContain(`hreflang="${l}" href="${pageUrl(l, 'moves/pikachu')}"`)
    expect(html).toContain('hreflang="x-default"')
  })

  it('預設的分享資訊整段換成這一頁的，不會重複', () => {
    expect(html).not.toContain('<!-- og -->')
    expect(html.match(/property="og:title"/g)).toHaveLength(1)
    expect(html).toContain(`property="og:url" content="${pageUrl('ja', 'moves/pikachu')}"`)
  })

  it('內容摘要放進 #app，JSON-LD 不會被內容提早結束', () => {
    expect(html).toContain('<div id="app"><div class="prerender">')
    const evil = { ...page, jsonLd: [{ name: '</script><script>alert(1)</script>' }], body: '' }
    expect(renderPage(template, 'ja', evil)).not.toContain('</script><script>alert(1)')
  })

  it('取代字串裡的 $ 照原樣保留', () => {
    const out = renderPage(template, 'en', { ...page, title: "Cost $' and $&" })
    expect(out).toContain("<title>Cost $' and $&amp;</title>")
  })
})
