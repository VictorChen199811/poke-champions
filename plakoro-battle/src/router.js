import { createRouter, createWebHistory } from 'vue-router'
import i18n, { SUPPORTED_LOCALES, detectLocale, setLocale } from './i18n/index.js'
import { db } from './engine/index.js'
import { pokemonName } from './game/names.js'
import HomePage from './pages/HomePage.vue'
import faq from './data/faq.json'
import productData from './data/products.json'
import diceData from './data/dice.json'
import chipData from './data/chips.json'

const LOCALE_RE = SUPPORTED_LOCALES.join('|')

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior(to, from, saved) {
    if (saved) return saved
    // 只改查詢參數（篩選、比較對象）時不要跳回頂部
    if (to.path === from.path) return false
    return { top: 0 }
  },
  routes: [
    { path: '/', redirect: () => `/${detectLocale()}` },
    {
      path: `/:locale(${LOCALE_RE})`,
      children: [
        { path: '', name: 'home', component: HomePage, meta: { key: 'home' } },
        { path: 'moves', name: 'moves', component: () => import('./pages/MovesPage.vue'), meta: { key: 'moves' } },
        { path: 'moves/:pokemon', name: 'pokemon-moves', component: () => import('./pages/PokemonMovesPage.vue'), meta: { key: 'pokemon' } },
        { path: 'rules', name: 'rules', component: () => import('./pages/RulesPage.vue'), meta: { key: 'rules' } },
        { path: 'products', name: 'products', component: () => import('./pages/ProductsPage.vue'), meta: { key: 'products' } },
        { path: 'dice', name: 'dice', component: () => import('./pages/DicePage.vue'), meta: { key: 'dice' } },
        { path: 'chips', name: 'chips', component: () => import('./pages/ChipsPage.vue'), meta: { key: 'chips' } },
        // 晶片資料的人工確認頁：只在本機開發環境註冊，正式站沒有這個網址
        ...(import.meta.env.DEV ? [{ path: 'review/chips', name: 'chip-review', component: () => import('./pages/ChipReviewPage.vue'), meta: { key: 'chips' } }] : []),
        { path: 'battle', name: 'battle', component: () => import('./pages/BattlePage.vue'), meta: { key: 'battle' } },
        { path: 'pvp', name: 'pvp', component: () => import('./pages/PvpPage.vue'), meta: { key: 'pvp' } },
        // 實體對戰時放在桌上記雙方 HP
        { path: 'hp', name: 'hp', component: () => import('./pages/HpCounterPage.vue'), meta: { key: 'hp' } },
        // 模擬組骰：只配寶可夢、招式卡和能量骰，存成構築或匯出分享圖
        { path: 'builder', name: 'builder', component: () => import('./pages/BuilderPage.vue'), meta: { key: 'builder' } },
        // 天梯：和電腦訓練家打三戰兩勝
        { path: 'rank', name: 'rank', component: () => import('./pages/RankPage.vue'), meta: { key: 'rank' } },
        // 勝率：電腦互打的模擬結果
        { path: 'dice-stats', name: 'dice-stats', component: () => import('./pages/WinRatePage.vue'), meta: { key: 'diceStats' } },
        // 登入、收藏進度與自己的構築
        { path: 'me', name: 'me', component: () => import('./pages/AccountPage.vue'), meta: { key: 'me' } },
        // 好友名單與對戰邀請；friends/add/<好友代碼> 是分享給朋友的加好友連結
        { path: 'friends', name: 'friends', component: () => import('./pages/FriendsPage.vue'), meta: { key: 'friends' } },
        { path: 'friends/add/:friendCode', name: 'friends-add', component: () => import('./pages/FriendsPage.vue'), meta: { key: 'friends' } },
        { path: 'pvp/:code', name: 'pvp-room', component: () => import('./pages/PvpPage.vue'), meta: { key: 'pvp' } },
        // 網址打錯時留在原地說明找不到，而不是默默跳回首頁
        { path: ':pathMatch(.*)+', name: 'not-found', component: () => import('./pages/NotFoundPage.vue'), meta: { key: 'notFound' } },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: () => `/${detectLocale()}` },
  ],
})

router.beforeEach((to) => {
  if (to.params.locale) setLocale(to.params.locale)
})

router.afterEach((to, from, failure) => {
  // 導覽被擋下（例如對戰中按了「繼續打」）時還留在原頁，標題不要換成目的地的
  if (failure) return
  const { t, locale } = i18n.global
  const key = to.meta.key ?? 'home'
  const pokemon = db.pokemon.get(to.params.pokemon)
  // 找不到的寶可夢退回圖鑑的標題
  const base = key === 'pokemon' && !pokemon ? 'moves' : key
  const counts = { rules: faq.items.length, products: productData.products.length, dice: diceData.dice.length, chips: Object.keys(chipData.products).length }
  const params = pokemon ? { name: pokemonName(pokemon.id, pokemon.nameJa, locale.value) } : { n: counts[base] ?? 0 }
  document.title = t(`meta.${base}.title`, params)
  document.querySelector('meta[name="description"]')?.setAttribute('content', t(`meta.${base}.description`, params))
  // 帳號頁是個人的內容、還沒做好的功能頁沒有內容，都不需要被收錄
  setRobots(to.name === 'not-found' || to.name === 'me' || to.meta.key === 'friends' || !!to.meta.comingSoon)
  setHeadLinks(to)
})

/** 找不到的頁面不要被搜尋引擎收錄 */
function setRobots(noindex) {
  let el = document.head.querySelector('meta[name="robots"]')
  if (!noindex) return el?.remove()
  if (!el) {
    el = document.createElement('meta')
    el.name = 'robots'
    document.head.appendChild(el)
  }
  el.content = 'noindex'
}

const SITE = 'https://victorpoke-champions.com'
/** 告訴搜尋引擎這一頁的正式網址，以及其他語言的版本在哪裡（和 sitemap.xml 一致） */
function setHeadLinks(to) {
  document.head.querySelectorAll('link[data-plakoro-seo]').forEach((el) => el.remove())
  if (!to.params.locale || to.name === 'not-found') return
  const add = (attrs) => {
    const link = document.createElement('link')
    link.dataset.plakoroSeo = ''
    for (const [k, v] of Object.entries(attrs)) link.setAttribute(k, v)
    document.head.appendChild(link)
  }
  // 房間網址、加好友連結是私人的；查詢參數（篩選、搜尋）不算獨立的頁面
  const privateOf = { 'pvp-room': 'pvp', 'friends-add': 'friends' }[to.name]
  const path = privateOf ? router.resolve({ name: privateOf, params: { locale: to.params.locale } }).path : to.path
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  const href = (locale) => SITE + base + path.replace(`/${to.params.locale}`, `/${locale}`)
  add({ rel: 'canonical', href: href(to.params.locale) })
  for (const l of SUPPORTED_LOCALES) add({ rel: 'alternate', hreflang: l, href: href(l) })
  add({ rel: 'alternate', hreflang: 'x-default', href: href('en') })
}

export default router
