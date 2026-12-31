import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import zhTW from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'
import { LOCALES, LOCALE_SHELLS, OG_IMAGES, createTranslator, localeShellFile, ogImageFor } from '../site.js'
import { renderLocaleShell, renderPage } from '../../../scripts/seoBuild.mjs'
import { findStaticPage } from '../site.js'

const template = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8')
const firebase = JSON.parse(readFileSync(resolve(__dirname, '../../../firebase.json'), 'utf8'))
const messages = { 'zh-TW': zhTW, en, ja }
const translator = (locale) => ({ t: createTranslator(messages[locale]), messages: messages[locale] })
const meta = (html, attr, key) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1]

describe('locale shells for dynamic urls', () => {
  it('localizes the title, description and preview image', () => {
    const shell = LOCALE_SHELLS.find((s) => s.file === 'team-detail')
    const html = renderLocaleShell(template, shell, 'ja', translator('ja'))
    expect(html).toContain('<html lang="ja">')
    expect(html).toContain(`<title>${ja.routes.teamDetail.title}</title>`)
    expect(meta(html, 'property', 'og:title')).toBe(ja.routes.teamDetail.title)
    expect(meta(html, 'name', 'twitter:description')).toBe(ja.routes.teamDetail.description)
    expect(meta(html, 'property', 'og:locale')).toBe('ja_JP')
    expect(meta(html, 'property', 'og:image')).toBe(OG_IMAGES.ja)
    expect(meta(html, 'name', 'twitter:image')).toBe(OG_IMAGES.ja)
  })

  it.each(LOCALES)('links the %s app manifest from both static and dynamic pages', locale => {
    const shell = LOCALE_SHELLS.find(s => s.file === 'team-detail')
    const html = renderLocaleShell(template, shell, locale, translator(locale))
    expect(html).toContain(`rel="manifest" href="/manifest-${locale}.json"`)
    const home = renderPage(template, findStaticPage('home'), locale, translator(locale))
    expect(home).toContain(`rel="manifest" href="/manifest-${locale}.json"`)
  })

  it.each(LOCALES)('keeps %s team previews generic and out of the search index', locale => {
    const shell = LOCALE_SHELLS.find(s => s.file === 'team-detail')
    const html = renderLocaleShell(template, shell, locale, translator(locale))
    expect(meta(html, 'name', 'robots')).toBe('noindex,follow')
    for (const [attr, key] of [['name', 'twitter'], ['property', 'og']]) {
      expect(meta(html, attr, key + ':title')).toBe(messages[locale].routes.teamDetail.title)
      expect(meta(html, attr, key + ':description')).toBe(messages[locale].routes.teamDetail.description)
      expect(meta(html, attr, key + ':image')).toBe(OG_IMAGES[locale])
    }
  })

  it('drops og:url and keeps the runtime canonical script, because one file answers many urls', () => {
    for (const locale of LOCALES) {
      for (const shell of LOCALE_SHELLS) {
        const html = renderLocaleShell(template, shell, locale, translator(locale))
        expect(html).not.toContain('property="og:url"')
        expect(html).not.toContain('rel="canonical" href=')
        expect(html).toContain('ensureCanonical(')
        expect(html).toContain('<!--seo:shell-->')
      }
    }
  })

  it('every shell has a route title and description in every language', () => {
    for (const locale of LOCALES) {
      for (const shell of LOCALE_SHELLS) {
        expect(typeof messages[locale].routes[shell.routeKey].title).toBe('string')
        expect(typeof messages[locale].routes[shell.routeKey].description).toBe('string')
      }
    }
  })

  it('firebase.json rewrites each shell before the catch-all, most specific first', () => {
    const rewrites = firebase.hosting.rewrites
    const catchAll = rewrites.findIndex((r) => r.source === '**')
    for (const locale of LOCALES) {
      const indexes = LOCALE_SHELLS.map((shell) => rewrites.findIndex((r) =>
        r.source === `/${locale}${shell.source}` && r.destination === `/${localeShellFile(locale, shell)}`))
      expect(indexes.every((i) => i >= 0 && i < catchAll)).toBe(true)
      // /ja/** 要排在 /ja/teams/**、/ja/tournaments/** 之後，否則會先被它接走
      expect([...indexes].sort((a, b) => a - b)).toEqual(indexes)
    }
  })
})

describe('preview image per language', () => {
  it('prerendered pages point at the image for their language', () => {
    const page = findStaticPage('damage-calc')
    for (const locale of LOCALES) {
      const html = renderPage(template, page, locale, translator(locale))
      expect(meta(html, 'property', 'og:image')).toBe(ogImageFor(locale))
      expect(meta(html, 'name', 'twitter:image')).toBe(ogImageFor(locale))
    }
  })

  it('the image files exist in public/', () => {
    for (const url of Object.values(OG_IMAGES)) {
      const file = resolve(__dirname, '../../../public', url.split('/').pop())
      expect(readFileSync(file).length).toBeGreaterThan(1000)
    }
  })
})
