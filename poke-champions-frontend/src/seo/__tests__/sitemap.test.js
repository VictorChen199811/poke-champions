import { describe, expect, it } from 'vitest'
import { buildSitemap } from '../../../scripts/seoBuild.mjs'
import { checkSitemap } from '../../../scripts/checkSitemap.mjs'
import { LOCALES, ORIGIN, STATIC_PAGES } from '../site.js'

const xml = buildSitemap(['garchomp', 'mr-mime', 'garchomp-mega'])
const entries = xml.match(/<url>[\s\S]*?<\/url>/g)

describe('建置後的 sitemap 檢查', () => {
  it('checks every page and allows a static-only local build with a warning', () => {
    expect(checkSitemap(xml)).toMatchObject({
      total: (STATIC_PAGES.length + 3) * LOCALES.length, pokemonCount: 3, problems: [], warnings: [],
    })
    expect(checkSitemap(buildSitemap())).toMatchObject({ problems: [], warnings: [expect.any(String)] })
  })

  it.each([
    ['x-default', 'href', ORIGIN + '/ja'],
    ['ja', 'hreflang', 'en'],
    ['zh-TW', 'href', ORIGIN + '/zh-TW/types'],
    ['en', 'rel', 'canonical'],
  ])('rejects an incorrect %s %s even with four links', (lang, field, value) => {
    const tag = entries[0].match(/<xhtml:link [^>]*>/g).find(t => t.includes(`hreflang="${lang}"`))
    const changed = tag.replace(new RegExp(field + '="[^"]*"'), `${field}="${value}"`)
    expect(checkSitemap(xml.replace(tag, changed)).problems).toEqual([expect.stringContaining('hreflang')])
  })

  it('detects missing translations even when the total is divisible by three', () => {
    const broken = entries.slice(-9).filter((_, i) => i % 3 === 2).reduce((s, entry) => s.replace(entry, ''), xml)
    const result = checkSitemap(broken)
    expect(result.pokemonUrls).toHaveLength(6)
    expect(result.problems).toEqual([expect.stringContaining('/ja/pokemon/garchomp')])
  })

  it.each(['https://other.example/ja/pokemon/mr-mime', ORIGIN + '/ja/pokemon/mr-mime?q=a',
    ORIGIN + '/xx/pokemon/mr-mime', ORIGIN + '/ja/pokemon/mr-mime/', 'bad'])('rejects %s before sampling', url => {
    const result = checkSitemap(xml.replace(`<loc>${ORIGIN}/ja/pokemon/mr-mime</loc>`, `<loc>${url}</loc>`))
    expect(result.pokemonUrls).not.toContain(url)
    expect(result.problems.join()).toContain('loc')
  })

  it('flags duplicates, truncated output and a missing namespace', () => {
    expect(checkSitemap(xml.replace(entries[0], entries[1])).problems.join()).toContain('重複')
    expect(checkSitemap(xml.replace('</urlset>', '')).problems).not.toEqual([])
    expect(checkSitemap(xml.replace('xmlns:xhtml', 'xmlns:broken')).problems).not.toEqual([])
  })
})
