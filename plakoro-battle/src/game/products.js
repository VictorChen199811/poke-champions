// 商品一覽的資料：官方商品清單（products.json）加上各語言的用詞（i18n/terms/products.<語言>.json）。
// 商品名稱不逐一翻譯，而是用分類、編號、寶可夢、顏色等結構組出來。
import data from '../data/products.json'
import termsJa from '../i18n/terms/products.ja.json'

const termFiles = import.meta.glob('../i18n/terms/products.*.json', { eager: true, import: 'default' })

export const PRODUCTS = data.products
export const PRODUCT_CATEGORIES = [...new Set(PRODUCTS.map((p) => p.category))]
export const PRODUCTS_SOURCE = data.source

/** 該語言的用詞；缺檔或缺詞時逐項退回日文 */
export function productTerms(locale) {
  const tr = termFiles[`../i18n/terms/products.${locale}.json`] ?? {}
  return Object.fromEntries(Object.entries(termsJa).map(([group, terms]) => [group, { ...terms, ...(tr[group] ?? {}) }]))
}

export const productImage = (p) => (p.image ? `${import.meta.env.BASE_URL}images/products/${p.image}` : null)
/** 商品詳情要顯示的全部圖片：有另外下載的商品照片（gallery）就用那一組，沒有就只有主圖 */
export const productImages = (p) =>
  (p.gallery?.length ? p.gallery : p.image ? [p.image] : []).map((file) => `${import.meta.env.BASE_URL}images/products/${file}`)

/** 今天之後才發售（只知道月份的，以該月最後一天計） */
export function isUpcoming(p, today = new Date().toISOString().slice(0, 10)) {
  if (!p.release.date) return true
  const d = p.release.precision === 'month' ? `${p.release.date}-31` : p.release.date
  return d > today
}

/** 排序用：只知道月份的排在該月最後 */
export const releaseKey = (p) => (p.release.date ? (p.release.precision === 'month' ? `${p.release.date}-99` : p.release.date) : '9999')

/** 發售日的顯示文字（依語言）；未定時回傳 null */
export function releaseDateText(p, locale) {
  const { date, precision } = p.release
  if (!date) return null
  const opts = precision === 'month' ? { year: 'numeric', month: 'long' } : { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(new Date(precision === 'month' ? `${date}-01` : date))
}
