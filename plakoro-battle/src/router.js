import { createRouter, createWebHistory } from 'vue-router'
import i18n, { SUPPORTED_LOCALES, detectLocale, setLocale } from './i18n/index.js'
import BattlePage from './pages/BattlePage.vue'

const LOCALE_RE = SUPPORTED_LOCALES.join('|')

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', redirect: () => `/${detectLocale()}` },
    { path: `/:locale(${LOCALE_RE})`, name: 'battle', component: BattlePage },
    { path: '/:pathMatch(.*)*', redirect: () => `/${detectLocale()}` },
  ],
})

router.beforeEach((to) => {
  if (to.params.locale) setLocale(to.params.locale)
})

router.afterEach(() => {
  const { t } = i18n.global
  document.title = t('meta.title')
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('meta.description'))
})

export default router
