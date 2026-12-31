import { readFileSync } from 'node:fs'
import { SUPPORTED_LOCALES, manifestPath } from '../src/utils/appLaunch.js'

// Keep one app identity, scope and icon set across language changes.
export function localizedManifest(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) throw new Error('Unsupported manifest locale')
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
  const base = read('../public/manifest.json')
  const { install } = read(`../src/i18n/locales/${locale}.json`)
  return { ...base, lang: locale, description: install.summary, start_url: `/?app_lang=${locale}` }
}

export function appManifestPlugin() {
  return {
    name: 'localized-app-manifest',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const locale = SUPPORTED_LOCALES.find(lang => manifestPath(lang) === req.url.split('?')[0])
        if (!locale) return next()
        res.setHeader('Content-Type', 'application/manifest+json')
        res.end(JSON.stringify(localizedManifest(locale)))
      })
    },
    generateBundle() {
      for (const locale of SUPPORTED_LOCALES) {
        this.emitFile({
          type: 'asset', fileName: manifestPath(locale).slice(1),
          source: JSON.stringify(localizedManifest(locale), null, 2),
        })
      }
    },
  }
}
