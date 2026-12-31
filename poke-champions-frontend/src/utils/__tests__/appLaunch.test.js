import { describe, expect, it } from 'vitest'
import { localizedManifest } from '../../../scripts/appManifest.mjs'
import base from '../../../public/manifest.json?raw'
import { SUPPORTED_LOCALES, launchLocale, manifestPath } from '../appLaunch'

describe('home screen launch', () => {
  it.each(SUPPORTED_LOCALES)('preserves app identity and falls back to the %s installation language', locale => {
    const manifest = localizedManifest(locale)
    const { id, icons, scope, display } = JSON.parse(base)
    expect(manifest).toMatchObject({ id, icons, scope, display, lang: locale })
    expect(manifest.start_url).toBe('/?app_lang=' + locale)
    expect(manifestPath(locale)).toBe('/manifest-' + locale + '.json')
    expect(launchLocale(null, locale, 'de-DE')).toBe(locale)
  })

  it('prefers a later language choice and ignores invalid hints', () => {
    expect(launchLocale('ja', 'en', 'zh-TW')).toBe('ja')
    expect(launchLocale('unknown', ['ja', 'en'], 'en-GB')).toBe('en')
    expect(launchLocale(null, '/admin', 'ja-JP')).toBe('ja')
    expect(launchLocale(null, undefined, 'fr')).toBe('zh-TW')
    expect(manifestPath('bad')).toBe('/manifest.json')
  })
})
