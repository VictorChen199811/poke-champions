import { createI18n } from 'vue-i18n'

const STORAGE_KEY = 'poke-lang'
const SUPPORTED_LOCALES = ['zh-TW', 'en', 'ja']

// 語言檔各自一個 chunk，只下載目前要顯示的語言（三個語言全載約 510 KB，每一頁都要付這個成本）。
// 三個語言的 key 由 scripts/check_i18n_parity.py 保證一致，所以不需要另外載入備援語言。
const LOADERS = {
  'zh-TW': () => import('./locales/zh-TW.json'),
  en: () => import('./locales/en.json'),
  ja: () => import('./locales/ja.json'),
}
const loading = new Map()

export function detectLocale() {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved && SUPPORTED_LOCALES.includes(saved)) return saved

  const nav = navigator.language || navigator.userLanguage || ''
  if (nav.startsWith('ja')) return 'ja'
  if (nav.startsWith('en')) return 'en'
  return 'zh-TW'
}

const i18n = createI18n({
  legacy: false,
  locale: detectLocale(),
  fallbackLocale: 'zh-TW',
  messages: {},
})

/**
 * 下載並註冊某個語言的文字；已經載入過就直接完成。
 * 切換語言或進入某個語言的網址之前都要先 await 這個函式，畫面才不會先露出 key。
 */
export function loadLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) return Promise.resolve()
  if (!loading.has(locale)) {
    const task = LOADERS[locale]()
      .then((mod) => { i18n.global.setLocaleMessage(locale, mod.default) })
      .catch((err) => {
        // 下載失敗（斷線等）：下次再試，不要把失敗結果留在快取裡
        loading.delete(locale)
        throw err
      })
    loading.set(locale, task)
  }
  return loading.get(locale)
}

export function setLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) return
  i18n.global.locale.value = locale
  localStorage.setItem(STORAGE_KEY, locale)
  document.documentElement.lang = locale
}

export { SUPPORTED_LOCALES }
export default i18n
