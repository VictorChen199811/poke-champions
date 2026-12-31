import { createRouter, createWebHistory } from 'vue-router'
import i18n from '../i18n'
import { SUPPORTED_LOCALES, detectLocale, loadLocale, setLocale } from '../i18n'
import { useAuth } from '../composables/useAuth'
import { GUIDE_SLUGS } from '../constants/guides'
import { applyAdminSeo, applyRouteSeo } from '../seo/runtime'
import { captureGaDebug, sharePagePath } from '../utils/analytics'

const LOCALE_RE = SUPPORTED_LOCALES.map(l => l.replace('-', '\\-')).join('|')

function waitForScrollable(position, timeout = 3000) {
  return new Promise((resolve) => {
    const start = performance.now()
    const check = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight
      if (maxScroll >= position.top || performance.now() - start > timeout) {
        resolve(position)
      } else {
        requestAnimationFrame(check)
      }
    }
    check()
  })
}

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(to, from, savedPosition) {
    // 只改 query（例如圖鑑篩選同步到網址）時不要跳回頂部
    if (from.matched.length && to.path === from.path) return false
    // 上一頁／下一頁：等非同步內容撐開高度後再還原捲動位置
    if (savedPosition) return waitForScrollable(savedPosition)
    return { top: 0 }
  },
  routes: [
    {
      path: '/',
      redirect: ({ query: { app_lang, ...query }, hash }) => ({
        path: `/${detectLocale(app_lang)}`, query, hash,
      }),
    },
    {
      path: `/:locale(${LOCALE_RE})`,
      children: [
        {
          path: '',
          name: 'home',
          // 首頁另行打包，僅在三語首頁 HTML 預載。
          component: () => import('../views/HomePage.vue'),
          meta: { titleKey: 'routes.home.title', descKey: 'routes.home.description' },
        },
        {
          path: 'pokemon',
          name: 'pokemon-list',
          component: () => import('../views/PokemonListPage.vue'),
          meta: { titleKey: 'routes.pokemonList.title', descKey: 'routes.pokemonList.description' },
        },
        {
          path: 'pokemon/:apiName',
          name: 'pokemon-detail',
          component: () => import('../views/PokemonDetailPage.vue'),
          meta: { titleKey: 'routes.pokemonDetail.title', descKey: 'routes.pokemonDetail.description' },
        },
        {
          // 舊的招式列表網址：導向環境統計的招式分頁（積分模式用 Smogon 全環境招式使用率）
          path: 'moves',
          redirect: (to) => ({
            name: 'vgc-meta',
            params: to.params,
            query: { tab: 'moves' },
          }),
        },
        {
          path: 'types',
          name: 'types',
          component: () => import('../views/TypesPage.vue'),
          meta: { titleKey: 'routes.types.title', descKey: 'routes.types.description' },
        },
        {
          path: 'speed-tiers',
          name: 'speed-tiers',
          component: () => import('../views/SpeedTiersPage.vue'),
          meta: { titleKey: 'routes.speedTiers.title', descKey: 'routes.speedTiers.description' },
        },
        {
          path: 'speed-compare',
          name: 'speed-compare',
          component: () => import('../views/SpeedComparePage.vue'),
          meta: { titleKey: 'routes.speedCompare.title', descKey: 'routes.speedCompare.description' },
        },
        {
          path: 'damage-calc',
          name: 'damage-calc',
          component: () => import('../views/DamageCalcPage.vue'),
          meta: { titleKey: 'routes.damageCalc.title', descKey: 'routes.damageCalc.description' },
        },
        {
          path: 'team-builder',
          name: 'team-builder',
          component: () => import('../views/TeamBuilder.vue'),
          meta: { titleKey: 'routes.teamBuilder.title', descKey: 'routes.teamBuilder.description' },
        },
        {
          path: 'team-overview',
          name: 'team-overview',
          component: () => import('../views/TeamOverview.vue'),
          meta: { titleKey: 'routes.teamOverview.title', descKey: 'routes.teamOverview.description' },
        },
        {
          path: 'battle-advisor',
          name: 'battle-advisor',
          component: () => import('../views/BattleAdvisorPage.vue'),
          meta: { titleKey: 'routes.battleAdvisor.title', descKey: 'routes.battleAdvisor.description' },
        },
        {
          path: 'battle-log',
          name: 'battle-log',
          component: () => import('../views/BattleLogRoute.vue'),
          meta: { titleKey: 'routes.battleLog.title', descKey: 'routes.battleLog.description', noindex: true },
        },
        {
          path: 'teams',
          name: 'team-list',
          component: () => import('../views/TeamListPage.vue'),
          meta: { titleKey: 'routes.teamList.title', descKey: 'routes.teamList.description' },
        },
        {
          path: 'teams/:shareCode',
          name: 'team-detail',
          component: () => import('../views/TeamDetailPage.vue'),
          // UGC 動態頁：內容薄且可能失效，避免被大量索引
          meta: { titleKey: 'routes.teamDetail.title', descKey: 'routes.teamDetail.description', noindex: true },
        },
        {
          path: 'my-teams',
          name: 'my-teams',
          component: () => import('../views/MyTeamsPage.vue'),
          meta: {
            titleKey: 'routes.myTeams.title',
            descKey: 'routes.myTeams.description',
            // 不在路由擋未登入：頁面自己顯示「請先登入」，登入後留在原頁（原本會被默默導回首頁）
            noindex: true,
          },
        },
        {
          path: 'meta',
          name: 'vgc-meta',
          component: () => import('../views/VgcMetaPage.vue'),
          meta: { titleKey: 'routes.vgcMeta.title', descKey: 'routes.vgcMeta.description' },
        },
        {
          path: 'tournaments',
          name: 'tournament-list',
          component: () => import('../views/TournamentsPage.vue'),
          meta: { titleKey: 'routes.tournamentList.title', descKey: 'routes.tournamentList.description' },
        },
        {
          path: 'tournaments/:tournamentId',
          name: 'tournament-detail',
          component: () => import('../views/TournamentDetailPage.vue'),
          meta: { titleKey: 'routes.tournamentDetail.title', descKey: 'routes.tournamentDetail.description' },
        },
        {
          path: 'news',
          name: 'news',
          component: () => import('../views/NewsPage.vue'),
          meta: { titleKey: 'routes.news.title', descKey: 'routes.news.description' },
        },
        {
          path: 'meta-trends',
          name: 'meta-trends',
          component: () => import('../views/MetaTrendsPage.vue'),
          meta: { titleKey: 'routes.metaTrends.title', descKey: 'routes.metaTrends.description' },
        },
        {
          path: 'about',
          name: 'about',
          component: () => import('../views/AboutPage.vue'),
          meta: { titleKey: 'routes.about.title', descKey: 'routes.about.description' },
        },
        {
          path: 'guide',
          name: 'guide-index',
          component: () => import('../views/GuideIndexPage.vue'),
          meta: { titleKey: 'routes.guideIndex.title', descKey: 'routes.guideIndex.description' },
        },
        {
          path: `guide/:slug(${GUIDE_SLUGS.join('|')})`,
          name: 'guide',
          component: () => import('../views/GuidePage.vue'),
          meta: { titleKey: 'routes.guide.title', descKey: 'routes.guide.description' },
        },
        {
          path: 'privacy',
          name: 'privacy',
          component: () => import('../views/PrivacyPage.vue'),
          meta: { titleKey: 'routes.privacy.title', descKey: 'routes.privacy.description' },
        },
        {
          path: 'terms',
          name: 'terms',
          component: () => import('../views/TermsPage.vue'),
          meta: { titleKey: 'routes.terms.title', descKey: 'routes.terms.description' },
        },
        {
          path: 'credits',
          name: 'credits',
          component: () => import('../views/CreditsPage.vue'),
          meta: { titleKey: 'routes.credits.title', descKey: 'routes.credits.description' },
        },
        {
          // 語系底下找不到的網址：顯示 404 頁（noindex），不再默默導回首頁
          path: ':pathMatch(.*)*',
          name: 'not-found',
          component: () => import('../views/NotFoundPage.vue'),
          meta: { titleKey: 'routes.notFound.title', descKey: 'routes.notFound.description', noindex: true },
        },
      ],
    },
    // ── Admin routes (no locale prefix) ──
    {
      path: '/admin/login',
      name: 'admin-login',
      component: () => import('../views/admin/AdminLogin.vue'),
      meta: { isAdmin: true },
    },
    {
      path: '/admin',
      component: () => import('../views/admin/AdminLayout.vue'),
      meta: { isAdmin: true },
      beforeEnter: (to, from, next) => {
        if (!sessionStorage.getItem('admin_token')) {
          next('/admin/login')
        } else {
          next()
        }
      },
      children: [
        {
          path: '',
          name: 'admin-dashboard',
          component: () => import('../views/admin/AdminDashboard.vue'),
        },
        {
          path: 'teams',
          name: 'admin-teams',
          component: () => import('../views/admin/AdminTeams.vue'),
        },
        {
          path: 'schedule',
          name: 'admin-schedule',
          component: () => import('../views/admin/AdminSchedule.vue'),
        },
        {
          path: 'weekly-card',
          name: 'admin-weekly-card',
          component: () => import('../views/admin/AdminWeeklyCard.vue'),
        },
        {
          path: 'plakoro',
          name: 'admin-plakoro',
          component: () => import('../views/admin/AdminPlakoro.vue'),
        },
        {
          path: 'plakoro/data',
          name: 'admin-plakoro-data',
          component: () => import('../views/admin/AdminPlakoroData.vue'),
        },
        {
          path: 'plakoro/chips',
          name: 'admin-plakoro-chips',
          component: () => import('../views/admin/AdminPlakoroChips.vue'),
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      // 沒帶語系的網址：補上語系再比對一次；仍找不到就會落到語系底下的 404 頁
      redirect: (to) => `/${detectLocale()}${to.path}`,
    },
  ],
})

router.beforeEach(async (to, from) => {
  captureGaDebug(to.fullPath.split('?')[1]?.split('#')[0] || '')
  if (to.path.startsWith('/admin')) return
  const locale = to.params.locale
  if (locale && SUPPORTED_LOCALES.includes(locale)) {
    // Keep the current page usable if the next language chunk is unavailable.
    try {
      await loadLocale(locale)
    } catch {
      if (from.name) return false
    }
  }

  if (to.meta.requiresAuth) {
    const { waitForInit, isLoggedIn } = useAuth()
    await waitForInit()
    if (!isLoggedIn.value) {
      return { name: 'home', params: { locale: locale || detectLocale() } }
    }
  }
})

router.afterEach((to, from, failure) => {
  if (failure) return
  const locale = to.params.locale
  if (SUPPORTED_LOCALES.includes(locale) && i18n.global.locale.value !== locale) setLocale(locale)
  if (to.path.startsWith('/admin')) {
    applyAdminSeo()
    return
  }

  // title、description、robots、canonical、hreflang、Open Graph、JSON-LD 與麵包屑：見 src/seo/runtime.js
  const title = applyRouteSeo(to, from)

  // Shared replay capabilities belong only in the URL fragment.
  if (!to.hash.startsWith('#replay=') && typeof window.gtag === 'function') {
    const safePath = sharePagePath(to.path, to.query)
    const path = safePath || to.fullPath
    window.gtag('event', 'page_view', {
      ...(SUPPORTED_LOCALES.includes(to.params.locale) ? { site_locale: to.params.locale } : {}),
      page_title: to.name === 'team-detail' ? 'Team' : title,
      page_path: path,
      page_location: `${window.location.origin}${path}`,
      ...(safePath || sharePagePath(from.path) ? { page_referrer: '' } : {}),
    })
  }
})

export default router
