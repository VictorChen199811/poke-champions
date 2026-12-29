import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import ja from '../../i18n/locales/ja.json'
import en from '../../i18n/locales/en.json'
import zh from '../../i18n/locales/zh-TW.json'
import { GUIDE_SLUGS, guideKey, guideTool } from '../../constants/guides'
import { rainPreviewEnabled } from '../../utils/teamFeatureFlags'
import { starterTeams } from '../../data/starterTeams'
import { STATIC_PAGES, ORIGIN, createTranslator, describeStaticPage, findStaticPage } from '../site'
import { renderPage } from '../../../scripts/seoBuild.mjs'

const template = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8')
const languages = [
  ['ja', ja, 'ランクバトル', '採用率'],
  ['en', en, 'ranked', 'tournament'],
  ['zh-TW', zh, '積分', '採用率'],
]

it.each(languages)('%s renders ranked and tournament descriptions consistently', (locale, messages, rank, usage) => {
  const t = createTranslator(messages)
  const page = findStaticPage('vgc-meta')
  const seo = describeStaticPage(page, locale, t)
  const html = renderPage(template, page, locale, { t, messages })
  expect(seo.description).toContain(rank)
  expect(seo.description).toContain(usage)
  expect(seo.jsonLd[0].description).toBe(seo.description)
  for (const key of ['description', 'og:description', 'twitter:description']) {
    expect(html).toContain(`"${key}" content="${seo.description}"`)
  }
  expect(html).toContain(`href="/${locale}/guide/meta-reading"`)
  expect(messages.guides.meta_reading.sources.map(r => r.url)).toEqual(expect.arrayContaining([
    'https://championsbattledata.com/', 'https://play.limitlesstcg.com/',
  ]))
})

it.each(languages)('%s links the guide index to every translated article and valid destinations', (locale, messages) => {
  const t = createTranslator(messages)
  const index = renderPage(template, findStaticPage('guide-index'), locale, { t, messages })
  expect(GUIDE_SLUGS).toHaveLength(18)
  for (const slug of GUIDE_SLUGS) {
    const article = messages.guides[guideKey(slug)]
    expect(index).toContain(`href="/${locale}/guide/${slug}"`)
    const page = findStaticPage('guide', { slug })
    const seo = describeStaticPage(page, locale, t)
    const html = renderPage(template, page, locale, { t, messages }, { allowRain: true })
    expect(seo.url).toBe(`${ORIGIN}/${locale}/guide/${slug}`)
    expect(seo.jsonLd[0]).toMatchObject({ '@type': 'Article', headline: article.title, dateModified: article.updated })
    expect(html).toContain(`<time datetime="${article.updated}">${article.updated}</time>`)
    if (['rain-selection', 'rillaboom-partners', 'meta-reading', 'team-analysis', 'doubles-selection'].includes(slug)) {
      expect(article.related.map(r => r.path)).toEqual(ja.guides[guideKey(slug)].related.map(r => r.path))
    }
    for (const { path } of article.related) {
      expect(html).toContain(`href="/${locale}${path}"`)
      if (!path.startsWith('/pokemon/')) expect(STATIC_PAGES.some(p => p.path === path.split('?')[0]), path).toBe(true)
      if (path.startsWith('/guide/')) expect(guideTool(path)).toBeUndefined()
      else expect(guideTool(path)).toBeTruthy()
    }
  }
})

it.each([
  ['off', '', false], ['ja', '', true], ['all', 'tailwind, rain', false], ['all', 'tailwind', true],
])('keeps the rain preview in sync with rollout %s and exclusions %s', (flag, disabled, expected) => {
  const allowRain = rainPreviewEnabled('ja', flag, disabled)
  expect(allowRain).toBe(expected)
  expect(rainPreviewEnabled('en', 'ja', '')).toBe(false)
  const render = slug => renderPage(template, findStaticPage('guide', { slug }), 'ja',
    { t: createTranslator(ja), messages: ja }, { allowRain })
  const html = render('rain-selection')
  expect(html.includes('/ja/team-builder?starter=rain')).toBe(expected)
  expect(html).toContain('href="/ja/team-builder"')
  expect(render('rillaboom-partners')).toContain('href="/ja/team-builder?add=rillaboom"')
  expect(guideTool('/team-builder?add=private')).toBeUndefined()
  expect(guideTool('/team-builder?starter=rain')).toBe('rain_preview')
  expect(guideTool('/team-builder?add=rillaboom')).toBe('rillaboom_core')
})

it('keeps the example consistent with the rain lesson', () => {
  const rain = starterTeams.find(team => team.id === 'rain')
  expect(rain.basic).toEqual({ lead: ['pelipper', 'basculegion-female'], back: ['archaludon', 'raichu'] })
  expect(rain.alternative.lead).toEqual(['raichu', 'archaludon'])
  expect(rain.turns[0].map(action => action.move)).toEqual(['wide-guard', 'ice-beam'])
  for (const [, messages] of languages) {
    const article = messages.guides.rain_selection
    expect(article.sources[0].url).toBe(rain.sourceUrl)
    expect(article.sections[0].body[0]).toContain(rain.rulesVersion)
  }
})
