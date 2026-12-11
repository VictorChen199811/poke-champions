import { createRouter, createWebHistory } from 'vue-router'
import i18n from '../i18n'
import { SUPPORTED_LOCALES, detectLocale, setLocale } from '../i18n'
import { useAuth } from '../composables/useAuth'
import HomePage from '../views/HomePage.vue'
import PokemonListPage from '../views/PokemonListPage.vue'
import PokemonDetailPage from '../views/PokemonDetailPage.vue'
import TypesPage from '../views/TypesPage.vue'
import SpeedTiersPage from '../views/SpeedTiersPage.vue'
import SpeedComparePage from '../views/SpeedComparePage.vue'
import DamageCalcPage from '../views/DamageCalcPage.vue'
import TeamBuilder from '../views/TeamBuilder.vue'
import TeamOverview from '../views/TeamOverview.vue'
import BattleAdvisorPage from '../views/BattleAdvisorPage.vue'
import TeamListPage from '../views/TeamListPage.vue'
import TeamDetailPage from '../views/TeamDetailPage.vue'
import VgcMetaPage from '../views/VgcMetaPage.vue'
import TournamentsPage from '../views/TournamentsPage.vue'
import TournamentDetailPage from '../views/TournamentDetailPage.vue'
import AboutPage from '../views/AboutPage.vue'
import PrivacyPage from '../views/PrivacyPage.vue'

const SITE = 'Poké Champions'
const ORIGIN = 'https://victorpoke-champions.com'
const GA_MEASUREMENT_ID = 'G-MN3EEBL4Y1'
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
      redirect: () => `/${detectLocale()}`,
    },
    {
      path: `/:locale(${LOCALE_RE})`,
      children: [
        {
          path: '',
          name: 'home',
          component: HomePage,
          meta: { titleKey: 'routes.home.title', descKey: 'routes.home.description' },
        },
        {
          path: 'pokemon',
          name: 'pokemon-list',
          component: PokemonListPage,
          meta: { titleKey: 'routes.pokemonList.title', descKey: 'routes.pokemonList.description' },
        },
        {
          path: 'pokemon/:apiName',
          name: 'pokemon-detail',
          component: PokemonDetailPage,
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
          component: TypesPage,
          meta: { titleKey: 'routes.types.title', descKey: 'routes.types.description' },
        },
        {
          path: 'speed-tiers',
          name: 'speed-tiers',
          component: SpeedTiersPage,
          meta: { titleKey: 'routes.speedTiers.title', descKey: 'routes.speedTiers.description' },
        },
        {
          path: 'speed-compare',
          name: 'speed-compare',
          component: SpeedComparePage,
          meta: { titleKey: 'routes.speedCompare.title', descKey: 'routes.speedCompare.description' },
        },
        {
          path: 'damage-calc',
          name: 'damage-calc',
          component: DamageCalcPage,
          meta: { titleKey: 'routes.damageCalc.title', descKey: 'routes.damageCalc.description' },
        },
        {
          path: 'team-builder',
          name: 'team-builder',
          component: TeamBuilder,
          meta: { titleKey: 'routes.teamBuilder.title', descKey: 'routes.teamBuilder.description' },
        },
        {
          path: 'team-overview',
          name: 'team-overview',
          component: TeamOverview,
          meta: { titleKey: 'routes.teamOverview.title', descKey: 'routes.teamOverview.description' },
        },
        {
          path: 'battle-advisor',
          name: 'battle-advisor',
          component: BattleAdvisorPage,
          meta: { titleKey: 'routes.battleAdvisor.title', descKey: 'routes.battleAdvisor.description' },
        },
        {
          path: 'teams',
          name: 'team-list',
          component: TeamListPage,
          meta: { titleKey: 'routes.teamList.title', descKey: 'routes.teamList.description' },
        },
        {
          path: 'teams/:shareCode',
          name: 'team-detail',
          component: TeamDetailPage,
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
          component: VgcMetaPage,
          meta: { titleKey: 'routes.vgcMeta.title', descKey: 'routes.vgcMeta.description' },
        },
        {
          path: 'tournaments',
          name: 'tournament-list',
          component: TournamentsPage,
          meta: { titleKey: 'routes.tournamentList.title', descKey: 'routes.tournamentList.description' },
        },
        {
          path: 'tournaments/:tournamentId',
          name: 'tournament-detail',
          component: TournamentDetailPage,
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
          component: AboutPage,
          meta: { titleKey: 'routes.about.title', descKey: 'routes.about.description' },
        },
        {
          path: 'guide',
          name: 'guide-index',
          component: () => import('../views/GuideIndexPage.vue'),
          meta: { titleKey: 'routes.guideIndex.title', descKey: 'routes.guideIndex.description' },
        },
        {
          path: 'guide/:slug(vgc-basics|team-building|ev-training|speed-tiers|speed-control-doubles|damage-factors|team-analysis|meta-reading|showdown-export|common-mistakes)',
          name: 'guide',
          component: () => import('../views/GuidePage.vue'),
          meta: { titleKey: 'routes.guide.title', descKey: 'routes.guide.description' },
        },
        {
          path: 'privacy',
          name: 'privacy',
          component: PrivacyPage,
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

router.beforeEach(async (to) => {
  if (to.path.startsWith('/admin')) return
  const locale = to.params.locale
  if (locale && SUPPORTED_LOCALES.includes(locale)) {
    if (i18n.global.locale.value !== locale) {
      setLocale(locale)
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

function setMeta(name, content) {
  let el = document.querySelector(`meta[name="${name}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute('name', name)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setProperty(property, content) {
  let el = document.querySelector(`meta[property="${property}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute('property', property)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setCanonical(href) {
  let el = document.querySelector('link[rel="canonical"]')
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', 'canonical')
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

const OG_LOCALE_MAP = { 'zh-TW': 'zh_TW', en: 'en_US', ja: 'ja_JP' }

function updateHreflang(routePath) {
  document.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove())

  const localePrefix = new RegExp(`^/(${SUPPORTED_LOCALES.map(l => l.replace('-', '\\-')).join('|')})`)
  const pathWithoutLocale = routePath.replace(localePrefix, '') || '/'

  SUPPORTED_LOCALES.forEach((loc) => {
    const link = document.createElement('link')
    link.rel = 'alternate'
    link.hreflang = loc
    link.href = `${ORIGIN}/${loc}${pathWithoutLocale === '/' ? '' : pathWithoutLocale}`
    document.head.appendChild(link)
  })

  const xDefault = document.createElement('link')
  xDefault.rel = 'alternate'
  xDefault.hreflang = 'x-default'
  xDefault.href = `${ORIGIN}/en${pathWithoutLocale === '/' ? '' : pathWithoutLocale}`
  document.head.appendChild(xDefault)
}

router.afterEach((to) => {
  if (to.path.startsWith('/admin')) {
    document.title = 'Admin — Poké Champions'
    setMeta('robots', 'noindex,nofollow')
    return
  }

  // noindex：UGC 動態頁、需登入頁；其餘恢復預設 index
  setMeta('robots', to.meta.noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large')
  const { t } = i18n.global
  const title = to.meta.titleKey ? t(to.meta.titleKey) : SITE
  const description = to.meta.descKey ? t(to.meta.descKey) : ''
  const locale = to.params.locale || detectLocale()

  document.documentElement.lang = locale

  if (typeof window.gtag === 'function') {
    window.gtag('event', 'page_view', {
      page_title: title,
      page_path: to.fullPath,
      page_location: `${window.location.origin}${to.fullPath}`,
    })
  }

  document.title = title
  setMeta('description', description)

  setCanonical(`${ORIGIN}${to.path}`)

  setProperty('og:title', title)
  setProperty('og:description', description)
  setProperty('og:url', `${ORIGIN}${to.path}`)
  setProperty('og:locale', OG_LOCALE_MAP[locale] || locale)

  SUPPORTED_LOCALES.filter((l) => l !== locale).forEach((alt) => {
    setProperty('og:locale:alternate', OG_LOCALE_MAP[alt] || alt)
  })

  setMeta('twitter:title', title)
  setMeta('twitter:description', description)

  updateHreflang(to.path)
})

export default router
