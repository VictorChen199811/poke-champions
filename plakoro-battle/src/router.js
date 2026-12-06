import { createRouter, createWebHistory } from 'vue-router'
import i18n, { SUPPORTED_LOCALES, detectLocale, setLocale } from './i18n/index.js'
import { db } from './engine/index.js'
import { pokemonName } from './game/names.js'
import HomePage from './pages/HomePage.vue'
import faq from './data/faq.json'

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
        { path: 'battle', name: 'battle', component: () => import('./pages/BattlePage.vue'), meta: { key: 'battle' } },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: () => `/${detectLocale()}` },
  ],
})

router.beforeEach((to) => {
  if (to.params.locale) setLocale(to.params.locale)
})

router.afterEach((to) => {
  const { t, locale } = i18n.global
  const key = to.meta.key ?? 'home'
  const pokemon = db.pokemon.get(to.params.pokemon)
  // 找不到的寶可夢退回圖鑑的標題
  const base = key === 'pokemon' && !pokemon ? 'moves' : key
  const params = pokemon ? { name: pokemonName(pokemon.id, pokemon.nameJa, locale.value) } : { n: faq.items.length }
  document.title = t(`meta.${base}.title`, params)
  document.querySelector('meta[name="description"]')?.setAttribute('content', t(`meta.${base}.description`, params))
})

export default router
