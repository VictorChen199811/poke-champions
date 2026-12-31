<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute } from 'vue-router'
import { loadLocale, setLocale, SUPPORTED_LOCALES } from './i18n'
import { useLocalePath } from './composables/useLocalePath'
import { useTheme } from './composables/useTheme'
import { useAuth } from './composables/useAuth'
import { userApi } from './api/userApi'
import ChangelogBell from './components/ChangelogBell.vue'
import ConsentBanner from './components/ConsentBanner.vue'
import GlobalSearch from './components/GlobalSearch.vue'
import MobileTabBar from './components/MobileTabBar.vue'
import AppBreadcrumb from './components/AppBreadcrumb.vue'
import SiteActions from './components/SiteActions.vue'
import InstallGuide from './components/InstallGuide.vue'
import OfflineNotice from './components/OfflineNotice.vue'
import { useConsent } from './composables/useConsent'
import { trackEvent } from './utils/analytics'

const { t, locale } = useI18n()
const production = import.meta.env.PROD
const { openSettings: openConsentSettings } = useConsent()
const router = useRouter()
const route = useRoute()
const { localePath } = useLocalePath()
const { preference: themePreference, cycleTheme } = useTheme()
const { user: authUser, isLoggedIn, loading: authLoading, signInWithGoogle, signOut } = useAuth()
const themeIcon = computed(() => {
  if (themePreference.value === 'light') return 'light_mode'
  if (themePreference.value === 'dark') return 'dark_mode'
  return 'contrast'
})
const themeLabel = computed(() => t(`nav.theme${themePreference.value.charAt(0).toUpperCase() + themePreference.value.slice(1)}`))
const searchOpen = ref(false)
const contentMenuOpen = ref(false)
const teamMenuOpen = ref(false)
const toolsMenuOpen = ref(false)
const userMenuOpen = ref(false)
const siteMenuOpen = ref(false)
const siteDropdownRef = ref(null)
const contentDropdownRef = ref(null)
const teamDropdownRef = ref(null)
const toolsDropdownRef = ref(null)
const userDropdownRef = ref(null)

async function handleGoogleLogin() {
  try {
    await signInWithGoogle()
    await userApi.syncUser()
  } catch (e) {
    console.error('Login failed', e)
  }
}

async function handleLogout() {
  await signOut()
  userMenuOpen.value = false
}

watch(isLoggedIn, async (val) => {
  if (val) {
    try { await userApi.syncUser() } catch { /* ignore */ }
  }
})

const localeError = ref(false)
const switchingLocale = ref(false)
watch(() => route.fullPath, () => { localeError.value = false })
async function switchLocale(event) {
  const select = event.target
  const newLocale = select.value
  const previous = locale.value
  const original = route.fullPath
  const stripped = route.path.replace(/^\/(zh-TW|en|ja)/, '') || '/'
  localeError.value = false
  switchingLocale.value = true
  try {
    await loadLocale(newLocale)
    if (original !== route.fullPath) return
    const failure = await router.push({
      path: `/${newLocale}${stripped === '/' ? '' : stripped}`,
      query: route.query,
      hash: route.hash,
    })
    if (failure || route.params.locale !== newLocale) return
    setLocale(newLocale, { remember: true })
    trackEvent('language_switch', { from_locale: previous, to_locale: newLocale })
  } catch {
    localeError.value = original === route.fullPath
  } finally {
    switchingLocale.value = false
    select.value = locale.value
  }
}

const isAdminRoute = computed(() => route.path.startsWith('/admin'))

const pathTail = computed(() => {
  const m = route.path.match(/^\/(zh-TW|en|ja)(\/.*)?$/)
  return m && m[2] ? m[2] : '/'
})

const isTeamNavActive = computed(() => {
  const p = pathTail.value
  return (
    p.startsWith('/team-builder') ||
    p.startsWith('/team-overview') ||
    p.startsWith('/battle-advisor') ||
    p.startsWith('/battle-log') ||
    p.startsWith('/teams') ||
    p.startsWith('/my-teams')
  )
})

const isToolsNavActive = computed(() => {
  const p = pathTail.value
  return (
    p.startsWith('/types') ||
    p.startsWith('/speed-tiers') ||
    p.startsWith('/speed-compare') ||
    p.startsWith('/damage-calc')
  )
})

const isContentNavActive = computed(() => {
  const p = pathTail.value
  return (
    p.startsWith('/meta') ||
    p.startsWith('/meta-trends') ||
    p.startsWith('/news') ||
    p.startsWith('/tournaments') ||
    p.startsWith('/guide')
  )
})

const simpleNav = computed(() => [
  { name: t('nav.home'), path: localePath('/'), icon: 'home', exact: true },
  { name: t('nav.pokedex'), path: localePath('/pokemon'), icon: 'menu_book', exact: false },
])

const contentNavChildren = computed(() => [
  { name: t('nav.vgcMeta'), path: localePath('/meta'), icon: 'insights' },
  { name: t('nav.metaTrends'), path: localePath('/meta-trends'), icon: 'monitoring' },
  { name: t('nav.news'), path: localePath('/news'), icon: 'feed' },
  { name: t('nav.tournaments'), path: localePath('/tournaments'), icon: 'emoji_events' },
  { name: t('footer.guide'), path: localePath('/guide'), icon: 'school' },
])

const teamNavChildren = computed(() => [
  { name: t('nav.teamBuilder'), path: localePath('/team-builder'), icon: 'groups' },
  { name: t('nav.battleAdvisor'), path: localePath('/battle-advisor'), icon: 'psychology_alt' },
  { name: t('nav.battleLog'), path: localePath('/battle-log'), icon: 'sports_score' },
  { name: t('nav.teams'), path: localePath('/teams'), icon: 'explore' },
  { name: t('nav.myTeams'), path: localePath('/my-teams'), icon: 'folder_shared' },
])

const toolsNavChildren = computed(() => [
  { name: t('nav.types'), path: localePath('/types'), icon: 'shield' },
  { name: t('nav.speedTiers'), path: localePath('/speed-tiers'), icon: 'speed' },
  { name: t('nav.speedCompare'), path: localePath('/speed-compare'), icon: 'compare_arrows' },
  { name: t('nav.damageCalc'), path: localePath('/damage-calc'), icon: 'calculate' },
])

/** 手機底部分頁列：圖鑑直接前往，其餘分頁展開子選單；「更多」另含主題與語言 */
const mobileTabs = computed(() => {
  const p = pathTail.value
  return [
    { id: 'pokedex', label: t('nav.pokedex'), icon: 'menu_book', to: localePath('/pokemon'), active: p.startsWith('/pokemon') },
    { id: 'team', label: t('nav.teamMenu'), icon: 'groups', children: teamNavChildren.value, active: isTeamNavActive.value },
    { id: 'tools', label: t('nav.tabTools'), icon: 'construction', children: toolsNavChildren.value, active: isToolsNavActive.value },
    { id: 'content', label: t('nav.contentMenu'), icon: 'insights', children: contentNavChildren.value, active: isContentNavActive.value },
    {
      id: 'more',
      label: t('nav.more'),
      icon: 'more_horiz',
      children: [
        { name: t('nav.home'), path: localePath('/'), icon: 'home' },
        { name: t('footer.about'), path: localePath('/about'), icon: 'info' },
      ],
      active: p === '/' || p.startsWith('/about') || p.startsWith('/credits') || p.startsWith('/privacy') || p.startsWith('/terms'),
    },
  ]
})

const footerLinks = computed(() => [
  ...simpleNav.value,
  ...contentNavChildren.value,
  ...teamNavChildren.value,
  ...toolsNavChildren.value,
])

function closeMenus() {
  siteMenuOpen.value = false
  contentMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = false
  userMenuOpen.value = false
}

function toggleSiteMenu() {
  const open = !siteMenuOpen.value
  closeMenus()
  siteMenuOpen.value = open
}

function toggleContentMenu() {
  siteMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = false
  contentMenuOpen.value = !contentMenuOpen.value
}

function toggleTeamMenu() {
  siteMenuOpen.value = false
  contentMenuOpen.value = false
  toolsMenuOpen.value = false
  teamMenuOpen.value = !teamMenuOpen.value
}

function toggleToolsMenu() {
  siteMenuOpen.value = false
  contentMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = !toolsMenuOpen.value
}

function afterNavClick() {
  closeMenus()
}

function toggleUserMenu() {
  siteMenuOpen.value = false
  contentMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = false
  userMenuOpen.value = !userMenuOpen.value
}

function onGlobalPointerDown(e) {
  if (!siteMenuOpen.value && !contentMenuOpen.value && !teamMenuOpen.value && !toolsMenuOpen.value && !userMenuOpen.value) return
  const el = e.target
  if (siteDropdownRef.value?.contains(el)) return
  if (contentDropdownRef.value?.contains(el)) return
  if (teamDropdownRef.value?.contains(el)) return
  if (toolsDropdownRef.value?.contains(el)) return
  if (userDropdownRef.value?.contains(el)) return
  closeMenus()
}

function openSearch() {
  closeMenus()
  searchOpen.value = true
}

/** 全站搜尋快捷鍵：「/」或 Ctrl/⌘+K；正在輸入文字或已有彈窗時不攔截「/」 */
function onGlobalKeydown(e) {
  if (isAdminRoute.value || searchOpen.value) return
  const isCmdK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k'
  if (!isCmdK) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
    const el = e.target
    if (el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return
  }
  if (document.querySelector('[aria-modal="true"]')) return
  e.preventDefault()
  openSearch()
}

onMounted(() => {
  document.addEventListener('mousedown', onGlobalPointerDown)
  document.addEventListener('keydown', onGlobalKeydown)
})
onUnmounted(() => {
  document.removeEventListener('mousedown', onGlobalPointerDown)
  document.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<template>
  <div class="app" :class="{ 'has-tabbar': !isAdminRoute }">
    <a href="#main" class="skip-link">{{ t('common.skipToContent') }}</a>
    <header v-if="!isAdminRoute" class="navbar">
      <div class="container navbar-inner">
        <!-- 左上角的站名是站台選單：Champions（本站首頁）與 PLAKORO（同網域的另一個站） -->
        <div ref="siteDropdownRef" class="nav-dropdown site-dropdown">
          <button
            type="button"
            class="logo site-trigger"
            :class="{ open: siteMenuOpen }"
            :aria-expanded="siteMenuOpen"
            aria-haspopup="true"
            :aria-label="t('nav.siteMenu')"
            @click="toggleSiteMenu"
          >
            <img class="site-icon" src="/favicon.svg?v=2" width="32" height="32" alt="" />
            <span class="logo-text">Poké Champions</span>
            <span translate="no" class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
          </button>
          <div v-show="siteMenuOpen" class="nav-dropdown-panel site-panel">
            <router-link :to="localePath('/')" class="nav-dropdown-link site-link site-link--on" aria-current="true" @click="afterNavClick">
              <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">home</span>
              <span>Champions</span>
            </router-link>
            <!-- PLAKORO 是獨立建置的站（掛在 /plakoro/），用一般連結整頁切換 -->
            <a class="nav-dropdown-link site-link" :href="`/plakoro/${locale}`" @click="afterNavClick">
              <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">casino</span>
              <span>PLAKORO</span>
            </a>
          </div>
        </div>

        <nav id="primary-nav" class="nav-links">
          <router-link
            v-for="link in simpleNav"
            :key="link.path"
            :to="link.path"
            custom
            v-slot="{ href, navigate, isExactActive, isActive }"
          >
            <a
              :href="href"
              class="nav-link"
              :class="link.exact
                ? { 'router-link-exact-active': isExactActive }
                : { 'router-link-active': isActive }"
              @click.prevent="navigate(); afterNavClick()"
            >
              <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">{{ link.icon }}</span>
              <span>{{ link.name }}</span>
            </a>
          </router-link>

          <div ref="contentDropdownRef" class="nav-dropdown">
            <button
              type="button"
              class="nav-dropdown-trigger"
              :class="{ active: isContentNavActive, open: contentMenuOpen }"
              @click.stop="toggleContentMenu"
            >
              <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">insights</span>
              <span>{{ t('nav.contentMenu') }}</span>
              <span translate="no" class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div v-show="contentMenuOpen" class="nav-dropdown-panel">
              <router-link
                v-for="c in contentNavChildren"
                :key="c.path"
                :to="c.path"
                class="nav-dropdown-link"
                @click="afterNavClick"
              >
                <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">{{ c.icon }}</span>
                <span>{{ c.name }}</span>
              </router-link>
            </div>
          </div>

          <div ref="teamDropdownRef" class="nav-dropdown">
            <button
              type="button"
              class="nav-dropdown-trigger"
              :class="{ active: isTeamNavActive, open: teamMenuOpen }"
              @click.stop="toggleTeamMenu"
            >
              <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">groups</span>
              <span>{{ t('nav.teamMenu') }}</span>
              <span translate="no" class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div v-show="teamMenuOpen" class="nav-dropdown-panel">
              <router-link
                v-for="c in teamNavChildren"
                :key="c.path"
                :to="c.path"
                class="nav-dropdown-link"
                @click="afterNavClick"
              >
                <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">{{ c.icon }}</span>
                <span>{{ c.name }}</span>
              </router-link>
            </div>
          </div>

          <div ref="toolsDropdownRef" class="nav-dropdown">
            <button
              type="button"
              class="nav-dropdown-trigger"
              :class="{ active: isToolsNavActive, open: toolsMenuOpen }"
              @click.stop="toggleToolsMenu"
            >
              <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">construction</span>
              <span>{{ t('nav.toolsMenu') }}</span>
              <span translate="no" class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div v-show="toolsMenuOpen" class="nav-dropdown-panel">
              <router-link
                v-for="c in toolsNavChildren"
                :key="c.path"
                :to="c.path"
                class="nav-dropdown-link"
                @click="afterNavClick"
              >
                <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">{{ c.icon }}</span>
                <span>{{ c.name }}</span>
              </router-link>
            </div>
          </div>
        </nav>

        <div class="nav-actions">
          <button
            type="button"
            class="theme-toggle search-toggle"
            :title="t('search.openWithShortcut')"
            :aria-label="t('search.title')"
            aria-haspopup="dialog"
            @click="openSearch"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">search</span>
          </button>
          <ChangelogBell @panel-open="closeMenus" />
          <button type="button" class="theme-toggle pref-desktop" :title="themeLabel" :aria-label="themeLabel" @click="cycleTheme">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ themeIcon }}</span>
          </button>
          <select :value="locale" :disabled="switchingLocale" @change="switchLocale" class="lang-select pref-desktop" :aria-label="t('nav.language')">
            <option v-for="loc in SUPPORTED_LOCALES" :key="loc" :value="loc">{{ t(`langSwitcher.${loc}`) }}</option>
          </select>

          <div v-if="!authLoading" class="user-area">
            <button v-if="!isLoggedIn" type="button" class="login-btn" :aria-label="t('auth.login')" @click="handleGoogleLogin">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">login</span>
              <span class="login-btn-text">{{ t('auth.login') }}</span>
            </button>

            <div v-else ref="userDropdownRef" class="nav-dropdown user-dropdown">
              <button type="button" class="user-avatar-btn" @click.stop="toggleUserMenu">
                <img
                  v-if="authUser?.photoURL"
                  :src="authUser.photoURL"
                  :alt="authUser.displayName"
                  class="user-avatar"
                  referrerpolicy="no-referrer"
                />
                <span v-else translate="no" class="material-symbols-rounded user-avatar-fallback" aria-hidden="true">account_circle</span>
              </button>
              <div v-show="userMenuOpen" class="nav-dropdown-panel user-panel">
                <div class="user-info">
                  <span class="user-name">{{ authUser?.displayName }}</span>
                  <span class="user-email">{{ authUser?.email }}</span>
                </div>
                <router-link :to="localePath('/my-teams')" class="nav-dropdown-link" @click="afterNavClick">
                  <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">folder_shared</span>
                  <span>{{ t('nav.myTeams') }}</span>
                </router-link>
                <button type="button" class="nav-dropdown-link logout-link" @click="handleLogout">
                  <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">logout</span>
                  <span>{{ t('auth.logout') }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

      </div>
    </header>

    <p v-if="localeError" class="language-error desktop-error" role="alert">{{ t('offlineApp.languageError') }}</p>
    <OfflineNotice v-if="production && !isAdminRoute" />
    <main id="main" :data-route="route.name" tabindex="-1" :class="{ 'main-content': !isAdminRoute, 'main-home': route.name === 'home' }">
      <AppBreadcrumb v-if="!isAdminRoute" />
      <!-- Changing team codes must discard the previous card, edit form and share state. -->
      <router-view :key="route.name === 'team-detail' ? route.params.shareCode : undefined" />
    </main>

    <footer v-if="!isAdminRoute" class="footer">
      <div class="container footer-inner">
        <div class="footer-brand">
          <span class="footer-logo">Poké Champions</span>
          <p>{{ t('footer.subtitle') }}</p>
          <SiteActions entry="footer" />
        </div>
        <div class="footer-links">
          <router-link v-for="link in footerLinks" :key="link.path + link.name" :to="link.path">{{ link.name }}</router-link>
          <router-link :to="localePath('/about')">{{ t('footer.about') }}</router-link>
          <router-link :to="localePath('/credits')">{{ t('footer.credits') }}</router-link>
          <router-link :to="localePath('/privacy')">{{ t('footer.privacy') }}</router-link>
          <router-link :to="localePath('/terms')">{{ t('footer.terms') }}</router-link>
          <button type="button" class="footer-link-btn" @click="openConsentSettings">{{ t('consent.settingsLink') }}</button>
        </div>
        <p class="footer-disclaimer">{{ t('footer.disclaimer') }}</p>
      </div>
    </footer>
    <MobileTabBar v-if="!isAdminRoute" :tabs="mobileTabs">
      <template #extra="{ tab }">
        <SiteActions v-if="tab.id === 'more'" entry="more" />
        <!-- 主題與語言放在「更多」分頁 -->
        <div v-if="tab.id === 'more'" class="nav-prefs">
          <button type="button" class="nav-pref-btn" @click="cycleTheme">
            <span translate="no" class="material-symbols-rounded nav-icon" aria-hidden="true">{{ themeIcon }}</span>
            <span>{{ themeLabel }}</span>
          </button>
          <select :value="locale" :disabled="switchingLocale" class="lang-select" :aria-label="t('nav.language')" @change="switchLocale">
            <option v-for="loc in SUPPORTED_LOCALES" :key="loc" :value="loc">{{ t(`langSwitcher.${loc}`) }}</option>
          </select>
        </div>
        <p v-if="tab.id === 'more' && localeError" class="language-error" role="alert">{{ t('offlineApp.languageError') }}</p>
      </template>
    </MobileTabBar>
    <InstallGuide v-if="!isAdminRoute" />
    <GlobalSearch v-if="!isAdminRoute" :open="searchOpen" :pages="footerLinks" @close="searchOpen = false" />
    <ConsentBanner v-if="!isAdminRoute" />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

.navbar {
  position: sticky;
  top: 0;
  z-index: 100;
  /* viewport-fit=cover 時（iPhone 主畫面 App、瀏海機橫向）讓頂列避開狀態列與瀏海 */
  padding-top: env(safe-area-inset-top, 0px);
  padding-left: env(safe-area-inset-left, 0px);
  padding-right: env(safe-area-inset-right, 0px);
  background: var(--navbar-bg, rgba(15, 16, 35, 0.75));
  border-bottom: 1px solid var(--border);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
}

.navbar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 64px;
  position: relative;
}

.logo {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  font-size: var(--fs-lg);
  color: var(--text-primary);
  letter-spacing: -0.02em;
}

/* 站名本身是站台選單的按鈕 */
.site-trigger {
  padding: 6px 8px 6px 4px;
  margin-left: -4px;
  font-family: inherit;
  background: transparent;
  border: none;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background 0.15s;
}
.site-trigger:hover,
.site-trigger.open {
  background: var(--bg-glass);
}
.site-trigger .nav-chevron {
  margin-left: -4px;
  color: var(--text-secondary);
}
.site-trigger.open .nav-chevron {
  transform: rotate(180deg);
}
.site-panel {
  min-width: 180px;
}
.site-link {
  font-weight: 700;
}
.site-link--on {
  background: var(--accent-soft);
  color: var(--accent-text);
}


/* 中等寬度的桌面版放不下「站名 + 站台切換 + 完整導覽」，這個區間只留寶貝球圖示 */
@media (min-width: 769px) and (max-width: 1180px) {
  .logo-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
  }
}

.logo-text {
  white-space: nowrap;
}

/* 小螢幕放不下文字 Logo 時只留圖示；文字仍保留給讀屏軟體 */
@media (max-width: 340px) {
  .logo-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }
}

.site-icon { flex-shrink: 0; }

.nav-links {
  display: flex;
  gap: 4px;
  align-items: stretch;
}

.nav-link {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--text-secondary);
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease, opacity 0.2s ease;
  text-decoration: none;
  white-space: nowrap;
}

.nav-icon {
  font-size: 18px;
}

.nav-link:hover {
  background: var(--bg-glass);
  color: var(--text-primary);
}

.nav-link.router-link-exact-active,
.nav-link.router-link-active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.nav-dropdown {
  position: relative;
}

.nav-dropdown-trigger {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 10px 8px 12px;
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--text-secondary);
  background: transparent;
  border: none;
  font-family: inherit;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease, opacity 0.2s ease;
  white-space: nowrap;
}

.nav-dropdown-trigger:hover {
  background: var(--bg-glass);
  color: var(--text-primary);
}

.nav-dropdown-trigger.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.nav-dropdown-trigger.open {
  background: var(--bg-glass);
  color: var(--text-primary);
}

.nav-chevron {
  font-size: 18px;
  margin-left: -2px;
  transition: transform 0.2s ease;
}

.nav-dropdown-trigger.open .nav-chevron {
  transform: rotate(180deg);
}

.nav-dropdown-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 200px;
  padding: 6px;
  background: var(--dropdown-bg, rgba(22, 24, 48, 0.98));
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  z-index: 200;
}

.nav-dropdown-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--text-secondary);
  text-decoration: none;
  transition: background 0.15s, color 0.15s;
}

.nav-dropdown-link:hover {
  background: var(--bg-glass);
  color: var(--text-primary);
}

.nav-dropdown-link.router-link-active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

/* 頂列圖示按鈕（搜尋、主題）與通知鈴鐺同一套樣式：無框、40px、hover 才有底色 */
.theme-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  transition: background 0.15s, color 0.15s;
}
.theme-toggle:hover {
  color: var(--text-primary);
  background: var(--bg-glass);
}
.theme-toggle .material-symbols-rounded {
  font-size: 22px;
}

.language-error { color: var(--text-primary); background: var(--bg-card); padding: 10px 16px; font-size: var(--fs-sm); }
@media (max-width: 768px) { .desktop-error { display: none; } }
.lang-select {
  height: 36px;
  padding: 0 10px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  outline: none;
  cursor: pointer;
}
.nav-actions .lang-select {
  margin-left: 4px;
}
.lang-select option {
  background: var(--bg-secondary);
}

.user-area {
  display: flex;
  align-items: center;
  margin-left: 6px;
}

.login-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
  background: var(--accent-strong);
  color: var(--on-accent);
  border: none;
  font-size: var(--fs-sm);
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 0.2s;
}
.login-btn:hover { opacity: 0.85; }
.login-btn .material-symbols-rounded { font-size: 18px; }

.user-avatar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 2px solid var(--border);
  background: transparent;
  cursor: pointer;
  padding: 0;
  overflow: hidden;
  transition: border-color 0.2s;
}
.user-avatar-btn:hover { border-color: var(--accent); }

.user-avatar {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 50%;
}

.user-avatar-fallback {
  font-size: 28px;
  color: var(--text-muted);
}

.user-dropdown .user-panel {
  right: 0;
  left: auto;
  min-width: 220px;
}

.user-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
}

.user-name {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.user-email {
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.logout-link {
  width: 100%;
  background: transparent;
  border: none;
  font-family: inherit;
  cursor: pointer;
  color: var(--text-secondary);
}
.logout-link:hover {
  color: var(--danger);
}

.main-content {
  flex: 1;
  /* 資料載入前主內容很短，頁尾會先出現在畫面內，內容載入後再被推走（CLS）。
     讓主內容至少佔滿一個畫面高度，頁尾一開始就在畫面外。 */
  min-height: 100vh;
  padding: 40px 0;
  animation: fadeIn 0.4s ease;
}

.footer {
  border-top: 1px solid var(--border);
  padding: 36px 0;
  margin-top: 40px;
}

.footer-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}

.footer-brand {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.footer-logo {
  font-weight: 700;
  font-size: var(--fs-md);
  color: var(--text-secondary);
}

.footer-brand p {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 20px;
}

.footer-links a {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  transition: color 0.2s;
}

.footer-link-btn {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: var(--fs-sm);
  color: var(--text-muted);
  cursor: pointer;
}
.footer-link-btn:hover { color: var(--text-primary); }

.footer-links a:hover {
  color: var(--text-primary);
}

.footer-disclaimer {
  flex-basis: 100%;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  line-height: 1.7;
}

@media (max-width: 768px) {
  .navbar-inner { padding-inline: 14px; height: 56px; }
  .logo { font-size: var(--fs-md); gap: 6px; }
  .site-trigger, .theme-toggle, .login-btn { min-height: 44px; }
  .theme-toggle, .login-btn { min-width: 44px; }
  /* 手機版導覽改由底部分頁列負責，頂列只留 Logo、搜尋、通知與登入 */
  .nav-links {
    display: none;
  }

  .has-tabbar {
    padding-bottom: var(--tabbar-h);
  }

  /* 主題與語言移到底部分頁列的「更多」 */
  .nav-actions .pref-desktop {
    display: none;
  }

  .nav-prefs {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }

  .nav-pref-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 12px;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--fs-sm);
    font-weight: 500;
    cursor: pointer;
  }

  .nav-pref-btn:hover {
    background: var(--bg-glass);
    color: var(--text-primary);
  }

  .nav-prefs .lang-select {
    height: 44px;
    padding: 0 14px;
  }

  /* 選單按鈕與 Logo 靠左，其餘按鈕靠右 */
  .logo {
    margin-right: auto;
  }

  .login-btn-text {
    display: none;
  }

  .user-dropdown .user-panel {
    position: fixed;
    top: 56px;
    right: 8px;
    left: auto;
  }

  .main-content {
    padding: 24px 0;
  }

  .footer-inner {
    flex-direction: column;
    text-align: center;
  }

  .footer-links {
    justify-content: center;
  }

  .footer-disclaimer {
    text-align: center;
  }
}
.main-content.main-home { padding-top: 0; }

@media (min-width: 769px) and (max-width: 999px) {
  .navbar-inner { padding-inline: 12px; }
  .nav-links { gap: 0; }
  .nav-link, .nav-dropdown-trigger { padding-inline: 7px; min-height: 44px; }
  .nav-link .nav-icon, .nav-dropdown-trigger .nav-icon, .login-btn-text { display: none; }
}
</style>
