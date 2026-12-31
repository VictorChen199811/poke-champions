import { createI18n } from 'vue-i18n'
import zhTW from './locales/zh-TW.json'
import en from './locales/en.json'
import ja from './locales/ja.json'

// 與主站同網域，共用同一個語言設定，切換站台時語言會跟著走
const STORAGE_KEY = 'poke-lang'
export const SUPPORTED_LOCALES = ['zh-TW', 'en', 'ja']

export function detectLocale() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (SUPPORTED_LOCALES.includes(saved)) return saved
  } catch {
    // 讀不到儲存空間時改看瀏覽器語言
  }
  const nav = navigator.language || ''
  if (nav.startsWith('ja')) return 'ja'
  if (nav.startsWith('en')) return 'en'
  return 'zh-TW'
}

const i18n = createI18n({
  legacy: false,
  locale: 'zh-TW',
  fallbackLocale: 'zh-TW',
  messages: { 'zh-TW': zhTW, en, ja },
})

export function setLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) return
  i18n.global.locale.value = locale
  document.documentElement.lang = locale
}

// 兩站共用偏好，開啟外語分享網址只影響當頁，不改變主畫面啟動語言。
export function rememberLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) return
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // 記不住也不影響使用
  }
}

export default i18n
