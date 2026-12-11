// 建置時產生靜態頁用的內容：每個語言、每個公開頁面的標題、說明、分享圖、結構化資料，
// 以及放進 #app 的純 HTML 內容摘要（給不執行 JavaScript 的爬蟲與社群分享預覽看；
// 瀏覽器載入後 Vue 會直接換成完整的畫面）。
// 由 scripts/prerender.mjs 在 vite build 之後透過 Vite 載入，所以可以用 import.meta.glob。
import { createI18n } from 'vue-i18n'
import zhTW from '../i18n/locales/zh-TW.json'
import en from '../i18n/locales/en.json'
import ja from '../i18n/locales/ja.json'
import cards from '../data/cards.json'
import diceData from '../data/dice.json'
import chipData from '../data/chips.json'
import { pokemonName, moveName } from '../game/names.js'
import { pokemonDicePhotoFile } from '../game/dice.js'
import { faqItems } from '../game/faq.js'
import { PRODUCTS, productTerms, releaseKey, releaseDateText } from '../game/products.js'
import { formatProductName } from '../game/productName.js'
import { EVENTS_SITE } from '../links.js'
import { WIN_RATES } from '../game/winRates.js'

export const SITE = 'https://victorpoke-champions.com'
export const BASE = '/plakoro'
export const LOCALES = ['zh-TW', 'en', 'ja']
/** 各語言的分享預覽圖（1200×630，放在 public/og/，由 scripts/make-og-images.mjs 產生） */
export const ogImage = (locale) => `${SITE}${BASE}/og/${locale}.jpg`
/** og:locale 用底線格式 */
export const OG_LOCALE = { 'zh-TW': 'zh_TW', en: 'en_US', ja: 'ja_JP' }

/** 一般頁面（不含每隻寶可夢的招式頁）：和 router.js 的路徑、meta 的 key 對應 */
const SECTIONS = [
  { path: 'battle', key: 'battle' },
  { path: 'pvp', key: 'pvp' },
  { path: 'rank', key: 'rank' },
  { path: 'hp', key: 'hp' },
  { path: 'builder', key: 'builder' },
  { path: 'moves', key: 'moves' },
  { path: 'dice', key: 'dice' },
  { path: 'chips', key: 'chips' },
  { path: 'dice-stats', key: 'diceStats' },
  { path: 'products', key: 'products' },
  { path: 'rules', key: 'rules' },
]

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const paragraphs = (text) => String(text).split('\n').map((line) => esc(line)).join('<br>')

export const pageUrl = (locale, path) => `${SITE}${BASE}/${locale}${path ? `/${path}` : ''}`
const href = (locale, path) => `${BASE}/${locale}${path ? `/${path}` : ''}`

function makeT(locale) {
  const i18n = createI18n({ legacy: false, locale, fallbackLocale: 'zh-TW', messages: { 'zh-TW': zhTW, en, ja } })
  return i18n.global.t
}

/**
 * 某個語言的全部公開頁面。
 * @returns {{ path: string, title: string, description: string, image: string, imageLarge: boolean, jsonLd: object[], body: string }[]}
 */
export function seoPages(locale) {
  const t = makeT(locale)
  const pokemonLabel = (id) => pokemonName(id, cards.pokemon.find((p) => p.id === id)?.nameJa ?? id, locale)
  const typeLabel = (type) => t(`plakoro.types.${type}`)
  const terms = productTerms(locale)
  const productLabel = (p) => formatProductName(p, { locale, t, terms, pokemonLabel })
  const productById = new Map(PRODUCTS.map((p) => [p.id, p]))
  const faq = faqItems(locale)
  const counts = { rules: faq.length, products: PRODUCTS.length, dice: diceData.dice.length, chips: Object.keys(chipData.products).length }

  const siteName = t('site.name')
  const homeUrl = pageUrl(locale, '')
  const breadcrumb = (items) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  })
  const crumbs = (...items) => breadcrumb([{ name: t('site.nav.home'), url: homeUrl }, ...items])
  const page = (path, key, params, body, extra = {}) => ({
    path,
    title: t(`meta.${key}.title`, params),
    description: t(`meta.${key}.description`, params),
    image: ogImage(locale),
    imageLarge: true,
    jsonLd: [],
    body,
    ...extra,
  })
  const colon = locale === 'en' ? ': ' : '：'
  const paren = (x) => (locale === 'en' ? ` (${x})` : `（${x}）`)
  const header = (title, lead) => `<h1>${esc(title)}</h1>${lead ? `<p>${esc(lead)}</p>` : ''}`
  const nav = `<nav><ul>${[{ path: '', label: t('site.nav.home') }, ...SECTIONS.map((s) => ({ path: s.path, label: t(`site.nav.${s.key}`) }))]
    .map((l) => `<li><a href="${href(locale, l.path)}">${esc(l.label)}</a></li>`).join('')}</ul></nav>`
  const wrap = (inner) => `${nav}<main>${inner}</main>`

  // 首頁
  const homeCards = ['moves', 'dice', 'chips', 'products', 'rules']
  const home = page('', 'home', {}, wrap([
    header(t('home.title'), t('home.lead')),
    `<p><a href="${href(locale, 'battle')}">${esc(t('home.cta.battle'))}</a> · <a href="${href(locale, 'pvp')}">${esc(t('home.cta.pvp'))}</a> · <a href="${href(locale, 'builder')}">${esc(t('home.cta.builder'))}</a></p>`,
    `<h2>${esc(t('home.dataTitle'))}</h2><ul>`,
    ...homeCards.map((k) => `<li><a href="${href(locale, k)}">${esc(t(`home.cards.${k}.title`))}</a>${colon}${esc(t(`home.cards.${k}.desc`))}</li>`),
    '</ul>',
    `<h2>${esc(t('home.events.title'))}</h2><p>${esc(t('home.events.desc'))}</p><p><a href="${EVENTS_SITE}" rel="noopener">${esc(t('home.events.cta'))}</a></p>`,
  ].join('')), {
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: siteName, url: homeUrl, inLanguage: locale, description: t('meta.home.description') }],
  })

  const sectionTitle = (key) => t(`site.nav.${key}`)
  const sectionCrumbs = (s) => [crumbs({ name: sectionTitle(s.key), url: pageUrl(locale, s.path) })]

  // 招式圖鑑：寶可夢一覽
  const pokemonList = cards.pokemon.map((p) =>
    `<li><a href="${href(locale, `moves/${p.id}`)}">${esc(pokemonLabel(p.id))}</a>${esc(paren(`${typeLabel(p.type)} · ${t('plakoro.hp', { n: p.hp })}`))}</li>`).join('')

  const bodies = {
    battle: header(t('plakoro.title'), t('plakoro.desc')) + `<p>${esc(t('plakoro.disclaimer'))}</p>`,
    pvp: header(t('site.nav.pvp'), t('meta.pvp.description')),
    rank: header(t('rankPage.title'), t('rankPage.desc')) + `<ul>${['format', 'points', 'loss', 'drop', 'champion', 'season'].map((k) => `<li>${esc(t(`rankPage.rules.${k}`, { win: 20, bonus: 5, max: 35, max2: 100, poke: 10, great: 15, ultra: 15, master: 20 }))}</li>`).join('')}</ul>`,
    hp: header(t('hp.title'), t('hp.desc')) + `<p>${esc(t('hp.note'))}</p>`,
    builder: header(t('builder.title'), t('builder.desc')) + `<p>${esc(t('plakoro.disclaimer'))}</p>`,
    moves: header(t('dex.title'), t('dex.desc')) + `<ul>${pokemonList}</ul>`,
    dice: header(t('dice.title'), t('dice.desc')) + `<ul>${cards.pokemon.map((p) => {
      const n = diceData.dice.filter((d) => d.pokemon === p.id).length
      return n ? `<li><a href="${href(locale, `moves/${p.id}`)}">${esc(pokemonLabel(p.id))}</a>${colon}${esc(t('dice.count', { n }))}</li>` : ''
    }).join('')}</ul>`,
    chips: header(t('chips.title'), t('chips.desc')) + `<p>${esc(t('chips.structure'))}</p>`,
    diceStats: header(t('winRate.title'), t('winRate.desc')) + `<p>${esc(t('winRate.method', { n: WIN_RATES.gamesPerPair }))}</p><h2>${esc(t('winRate.ranking'))}</h2><ol>${WIN_RATES.ranking
      .map((r) => `<li><a href="${href(locale, `moves/${r.id}`)}">${esc(pokemonLabel(r.id))}</a>${colon}${r.tier} · ${(r.rate * 100).toFixed(1)}%</li>`).join('')}</ol>`,
    products: header(t('products.title'), t('products.desc')) + `<ul>${[...PRODUCTS].sort((a, b) => releaseKey(b).localeCompare(releaseKey(a))).map((p) => {
      const date = releaseDateText(p, locale)
      const price = p.priceTaxIncluded ? t('products.yen', { n: p.priceTaxIncluded.toLocaleString('en') }) : null
      return `<li>${esc(productLabel(p))}${[date, price].filter(Boolean).map((x) => ` · ${esc(x)}`).join('')}</li>`
    }).join('')}</ul>`,
    rules: header(t('rules.title'), t('rules.desc')) + faq.map((q) => `<h2>${esc(q.question)}</h2><p>${paragraphs(q.answer)}</p>`).join(''),
  }

  const sections = SECTIONS.map((s) => page(s.path, s.key, { n: counts[s.key] ?? 0 }, wrap(bodies[s.key]), { jsonLd: sectionCrumbs(s) }))

  // 規則 Q&A：只把已翻譯的題目放進結構化資料
  const rules = sections.find((p) => p.path === 'rules')
  rules.jsonLd.push({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: faq.filter((q) => q.translated).map((q) => ({
      '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer },
    })),
  })

  // 每隻寶可夢的招式頁
  const pokemonPages = cards.pokemon.map((p) => {
    const name = pokemonLabel(p.id)
    const moves = cards.moves.filter((m) => m.pokemon === p.id)
    const products = p.products.map((id) => productById.get(id)).filter(Boolean)
    const photo = pokemonDicePhotoFile(p.id)
    const body = [
      header(name),
      `<p>${esc(typeLabel(p.type))} · ${esc(t('plakoro.hp', { n: p.hp }))} · ${esc(t('plakoro.weakness'))}${colon}${esc(typeLabel(p.weakness))}</p>`,
      `<table><thead><tr><th>${esc(t('home.updates.kinds.moves'))}</th><th>${esc(t('dex.detail.cost'))}</th><th>${esc(t('dex.detail.damage'))}</th></tr></thead><tbody>`,
      ...moves.map((m) => `<tr><td>${esc(moveName(m.nameJa, locale))}</td><td>${esc(m.cost.map(typeLabel).join(' '))}</td><td>${m.damage}</td></tr>`),
      '</tbody></table>',
      products.length ? `<h2>${esc(t('dex.detail.source'))}</h2><ul>${products.map((x) => `<li>${esc(productLabel(x))}</li>`).join('')}</ul>` : '',
      `<p><a href="${href(locale, 'battle')}">${esc(t('dex.battleWith'))}</a></p>`,
    ].join('')
    return page(`moves/${p.id}`, 'pokemon', { name }, wrap(body), {
      image: photo ? `${SITE}${BASE}/images/dice/${photo}` : ogImage(locale),
      imageLarge: !photo,
      jsonLd: [crumbs({ name: sectionTitle('moves'), url: pageUrl(locale, 'moves') }, { name, url: pageUrl(locale, `moves/${p.id}`) })],
    })
  })

  return [home, ...sections, ...pokemonPages]
}

/** 建置結果裡的檔案位置：/plakoro/zh-TW → zh-TW.html、/plakoro/zh-TW/moves/x → zh-TW/moves/x.html（Hosting 開 cleanUrls） */
export const pageFile = (locale, path) => `${locale}${path ? `/${path}` : ''}.html`
