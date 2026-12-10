// 規則 Q&A 的資料：日文原文（faq.json）加上各語言的翻譯檔（faq.<語言>.json，以 id 對應）。
// 翻譯檔用 glob 載入，缺檔或缺題時退回日文原文，不會讓頁面壞掉。
import faq from '../data/faq.json'
import setupJa from '../data/rules-setup.ja.json'

const faqFiles = import.meta.glob('../data/faq.*.json', { eager: true, import: 'default' })
const setupFiles = import.meta.glob('../data/rules-setup.*.json', { eager: true, import: 'default' })
const byLocale = (files, prefix, locale) => files[`../data/${prefix}.${locale}.json`]

export const FAQ_CATEGORIES = [...new Set(faq.items.map((i) => i.category))]
export const FAQ_SOURCE = faq.source
export const SETUP_SOURCE = setupJa.source

/** @returns {{ id, category, question, answer, cards, translated, official }[]} */
export function faqItems(locale) {
  const tr = locale === 'ja' ? null : byLocale(faqFiles, 'faq', locale)
  return faq.items.map((item) => {
    const t = tr?.[item.id]
    const ok = !!(t?.question && t?.answer)
    return {
      ...item,
      question: ok ? t.question : item.question,
      answer: ok ? t.answer : item.answer,
      translated: locale === 'ja' || ok,
      // 官方原文是日文，連結的文字片段一律用日文題目
      official: officialFaqUrl(item),
    }
  })
}

// 官方 FAQ 各分類的網址路徑（和 scripts/import-faq.mjs 相同）
const CATEGORY_PATHS = { basic: 'basic/', moves: '' }

/**
 * 這一題在官方 FAQ 的連結。官方沒有單題錨點，所以連到原文所在的分頁，
 * 再加上文字片段（#:~:text=）讓支援的瀏覽器直接捲到並標出這一題；不支援時只是停在該分頁。
 * 舊資料沒有記錄分頁時，退回該分類的第一頁。
 */
export function officialFaqUrl(item) {
  const page = item.url || `${FAQ_SOURCE}${CATEGORY_PATHS[item.category] ?? ''}`
  // 取題目開頭一段純文字（遇到圖示就停），太短就不加片段
  const head = item.question.split('\n')[0].split('{{')[0].trim().slice(0, 24)
  return head.length >= 6 ? `${page}#:~:text=${encodeURIComponent(head).replace(/-/g, '%2D')}` : page
}

export function setupText(locale) {
  const tr = locale === 'ja' ? null : byLocale(setupFiles, 'rules-setup', locale)
  const pick = (key) => (Array.isArray(tr?.[key]) && tr[key].length === setupJa[key].length ? tr[key] : setupJa[key])
  return { steps: pick('steps'), turn: pick('turn') }
}

/** 把內文拆成文字、換行、方向與能量圖示、其他官方圖示（icon，例如進化圖案），交給畫面元件顯示 */
export function tokenize(text) {
  const parts = []
  for (const [i, line] of text.split('\n').entries()) {
    if (i > 0) parts.push({ kind: 'break' })
    let last = 0
    for (const m of line.matchAll(/\{\{(face|type|icon):([a-z]+)\}\}/g)) {
      if (m.index > last) parts.push({ kind: 'text', value: line.slice(last, m.index) })
      parts.push({ kind: m[1], value: m[2] })
      last = m.index + m[0].length
    }
    if (last < line.length) parts.push({ kind: 'text', value: line.slice(last) })
  }
  return parts
}
