export const SUPPORTED_LOCALES = ['zh-TW', 'en', 'ja']

export function manifestPath(locale) {
  return SUPPORTED_LOCALES.includes(locale) ? `/manifest-${locale}.json` : '/manifest.json'
}

// The installation language is a fallback for an app with separate storage.
// Explicitly localized links never go through the root redirect.
export function launchLocale(saved, hint, language = '') {
  if (SUPPORTED_LOCALES.includes(saved)) return saved
  if (SUPPORTED_LOCALES.includes(hint)) return hint
  if (language.startsWith('ja')) return 'ja'
  if (language.startsWith('en')) return 'en'
  return 'zh-TW'
}
