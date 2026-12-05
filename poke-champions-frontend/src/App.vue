<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute } from 'vue-router'
import { setLocale, SUPPORTED_LOCALES } from './i18n'
import { useLocalePath } from './composables/useLocalePath'
import { useTheme } from './composables/useTheme'
import { useAuth } from './composables/useAuth'
import { userApi } from './api/userApi'
import ChangelogBell from './components/ChangelogBell.vue'
import ConsentBanner from './components/ConsentBanner.vue'
import GlobalSearch from './components/GlobalSearch.vue'
import { useConsent } from './composables/useConsent'

const { t, locale } = useI18n()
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
const mobileMenuOpen = ref(false)
const searchOpen = ref(false)
const contentMenuOpen = ref(false)
const teamMenuOpen = ref(false)
const toolsMenuOpen = ref(false)
const userMenuOpen = ref(false)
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

function switchLocale(newLocale) {
  const currentPath = route.path
  const stripped = currentPath.replace(/^\/(zh-TW|en|ja)/, '') || '/'
  setLocale(newLocale)
  router.push(`/${newLocale}${stripped === '/' ? '' : stripped}`)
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
  { name: t('footer.guide'), path: localePath('/guide/vgc-basics'), icon: 'school' },
])

const teamNavChildren = computed(() => {
  const items = [
    { name: t('nav.teamBuilder'), path: localePath('/team-builder'), icon: 'groups' },
    { name: t('nav.battleAdvisor'), path: localePath('/battle-advisor'), icon: 'psychology_alt' },
    { name: t('nav.teams'), path: localePath('/teams'), icon: 'explore' },
  ]
  if (isLoggedIn.value) {
    items.push({ name: t('nav.myTeams'), path: localePath('/my-teams'), icon: 'folder_shared' })
  }
  return items
})

const toolsNavChildren = computed(() => [
  { name: t('nav.types'), path: localePath('/types'), icon: 'shield' },
  { name: t('nav.speedTiers'), path: localePath('/speed-tiers'), icon: 'speed' },
  { name: t('nav.speedCompare'), path: localePath('/speed-compare'), icon: 'compare_arrows' },
  { name: t('nav.damageCalc'), path: localePath('/damage-calc'), icon: 'calculate' },
])

const footerLinks = computed(() => [
  ...simpleNav.value,
  ...contentNavChildren.value,
  ...teamNavChildren.value,
  ...toolsNavChildren.value,
])

function closeMenus() {
  contentMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = false
  userMenuOpen.value = false
}

function toggleContentMenu() {
  teamMenuOpen.value = false
  toolsMenuOpen.value = false
  contentMenuOpen.value = !contentMenuOpen.value
}

function toggleTeamMenu() {
  contentMenuOpen.value = false
  toolsMenuOpen.value = false
  teamMenuOpen.value = !teamMenuOpen.value
}

function toggleToolsMenu() {
  contentMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = !toolsMenuOpen.value
}

function afterNavClick() {
  mobileMenuOpen.value = false
  closeMenus()
}

function toggleUserMenu() {
  contentMenuOpen.value = false
  teamMenuOpen.value = false
  toolsMenuOpen.value = false
  userMenuOpen.value = !userMenuOpen.value
}

function onGlobalPointerDown(e) {
  if (!contentMenuOpen.value && !teamMenuOpen.value && !toolsMenuOpen.value && !userMenuOpen.value) return
  const el = e.target
  if (contentDropdownRef.value?.contains(el)) return
  if (teamDropdownRef.value?.contains(el)) return
  if (toolsDropdownRef.value?.contains(el)) return
  if (userDropdownRef.value?.contains(el)) return
  closeMenus()
}

function openSearch() {
  mobileMenuOpen.value = false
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
    if (document.querySelector('[aria-modal="true"]')) return
  }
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
  <div class="app">
    <a href="#main" class="skip-link">{{ t('common.skipToContent') }}</a>
    <header v-if="!isAdminRoute" class="navbar">
      <div class="container navbar-inner">
        <!-- 手機選單按鈕放在最左側（Logo 之前） -->
        <button type="button" class="menu-toggle"
          :aria-label="t(mobileMenuOpen ? 'nav.closeMenu' : 'nav.openMenu')"
          :aria-expanded="mobileMenuOpen"
          aria-controls="primary-nav"
          @click="mobileMenuOpen = !mobileMenuOpen">
          <span class="hamburger" :class="{ open: mobileMenuOpen }"></span>
        </button>
        <router-link to="/" class="logo" @click="afterNavClick">
          <div class="logo-pokeball">
            <div class="pokeball-top"></div>
            <div class="pokeball-center"></div>
          </div>
          <span class="logo-text">Poké Champions</span>
        </router-link>

        <nav id="primary-nav" class="nav-links" :class="{ open: mobileMenuOpen }">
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
              <span class="material-symbols-rounded nav-icon" aria-hidden="true">{{ link.icon }}</span>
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
              <span class="material-symbols-rounded nav-icon" aria-hidden="true">insights</span>
              <span>{{ t('nav.contentMenu') }}</span>
              <span class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div v-show="contentMenuOpen" class="nav-dropdown-panel">
              <router-link
                v-for="c in contentNavChildren"
                :key="c.path"
                :to="c.path"
                class="nav-dropdown-link"
                @click="afterNavClick"
              >
                <span class="material-symbols-rounded nav-icon" aria-hidden="true">{{ c.icon }}</span>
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
              <span class="material-symbols-rounded nav-icon" aria-hidden="true">groups</span>
              <span>{{ t('nav.teamMenu') }}</span>
              <span class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div v-show="teamMenuOpen" class="nav-dropdown-panel">
              <router-link
                v-for="c in teamNavChildren"
                :key="c.path"
                :to="c.path"
                class="nav-dropdown-link"
                @click="afterNavClick"
              >
                <span class="material-symbols-rounded nav-icon" aria-hidden="true">{{ c.icon }}</span>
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
              <span class="material-symbols-rounded nav-icon" aria-hidden="true">construction</span>
              <span>{{ t('nav.toolsMenu') }}</span>
              <span class="material-symbols-rounded nav-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div v-show="toolsMenuOpen" class="nav-dropdown-panel">
              <router-link
                v-for="c in toolsNavChildren"
                :key="c.path"
                :to="c.path"
                class="nav-dropdown-link"
                @click="afterNavClick"
              >
                <span class="material-symbols-rounded nav-icon" aria-hidden="true">{{ c.icon }}</span>
                <span>{{ c.name }}</span>
              </router-link>
            </div>
          </div>

          <!-- 手機版：主題與語言收進選單，頂列只留搜尋、通知與登入 -->
          <div class="nav-prefs">
            <button type="button" class="nav-pref-btn" @click="cycleTheme">
              <span class="material-symbols-rounded nav-icon" aria-hidden="true">{{ themeIcon }}</span>
              <span>{{ themeLabel }}</span>
            </button>
            <select :value="locale" class="lang-select" :aria-label="t('nav.language')" @change="switchLocale($event.target.value)">
              <option v-for="loc in SUPPORTED_LOCALES" :key="loc" :value="loc">{{ t(`langSwitcher.${loc}`) }}</option>
            </select>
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
            <span class="material-symbols-rounded" aria-hidden="true">search</span>
          </button>
          <ChangelogBell @panel-open="closeMenus" />
          <button type="button" class="theme-toggle pref-desktop" :title="themeLabel" :aria-label="themeLabel" @click="cycleTheme">
            <span class="material-symbols-rounded" aria-hidden="true">{{ themeIcon }}</span>
          </button>
          <select :value="locale" @change="switchLocale($event.target.value)" class="lang-select pref-desktop" :aria-label="t('nav.language')">
            <option v-for="loc in SUPPORTED_LOCALES" :key="loc" :value="loc">{{ t(`langSwitcher.${loc}`) }}</option>
          </select>

          <div v-if="!authLoading" class="user-area">
            <button v-if="!isLoggedIn" type="button" class="login-btn" :aria-label="t('auth.login')" @click="handleGoogleLogin">
              <span class="material-symbols-rounded" aria-hidden="true">login</span>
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
                <span v-else class="material-symbols-rounded user-avatar-fallback" aria-hidden="true">account_circle</span>
              </button>
              <div v-show="userMenuOpen" class="nav-dropdown-panel user-panel">
                <div class="user-info">
                  <span class="user-name">{{ authUser?.displayName }}</span>
                  <span class="user-email">{{ authUser?.email }}</span>
                </div>
                <router-link :to="localePath('/my-teams')" class="nav-dropdown-link" @click="afterNavClick">
                  <span class="material-symbols-rounded nav-icon" aria-hidden="true">folder_shared</span>
                  <span>{{ t('nav.myTeams') }}</span>
                </router-link>
                <button type="button" class="nav-dropdown-link logout-link" @click="handleLogout">
                  <span class="material-symbols-rounded nav-icon" aria-hidden="true">logout</span>
                  <span>{{ t('auth.logout') }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

      </div>
    </header>

    <main id="main" tabindex="-1" :class="isAdminRoute ? '' : 'main-content'">
      <router-view />
    </main>

    <footer v-if="!isAdminRoute" class="footer">
      <div class="container footer-inner">
        <div class="footer-brand">
          <span class="footer-logo">Poké Champions</span>
          <p>{{ t('footer.subtitle') }}</p>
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
  font-size: 1.15rem;
  color: var(--text-primary);
  letter-spacing: -0.02em;
}

.logo-text {
  white-space: nowrap;
}

/* 小螢幕放不下文字 Logo 時只留圖示；文字仍保留給讀屏軟體 */
@media (max-width: 480px) {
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

.logo-pokeball {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 2.5px solid var(--text-muted);
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
}

.pokeball-top {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 50%;
  background: var(--accent-strong);
  border-bottom: 2px solid var(--text-muted);
}

.pokeball-center {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--bg-primary);
  border: 2px solid var(--text-muted);
  z-index: 1;
}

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
  border-radius: 12px;
  font-size: 0.84rem;
  font-weight: 500;
  color: var(--text-secondary);
  transition: all 0.2s ease;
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
  border-radius: 12px;
  font-size: 0.84rem;
  font-weight: 500;
  color: var(--text-secondary);
  background: transparent;
  border: none;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.2s ease;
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
  border-radius: 12px;
  box-shadow: var(--shadow-lg);
  z-index: 200;
}

.nav-dropdown-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 0.86rem;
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
  border-radius: 10px;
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

.nav-prefs {
  display: none;
}

.lang-select {
  height: 36px;
  padding: 0 10px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text-secondary);
  font-size: 0.82rem;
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
  border-radius: 10px;
  background: var(--accent-strong);
  color: var(--on-accent);
  border: none;
  font-size: 0.82rem;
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
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--text-primary);
}

.user-email {
  font-size: 0.76rem;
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

.menu-toggle {
  display: none;
  /* 不讓 Logo 或右側按鈕把漢堡鈕擠成 0 寬（正式站 375px 曾發生） */
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  background: none;
  border-radius: 10px;
  position: relative;
  transition: background 0.2s;
}

.menu-toggle:hover {
  background: var(--bg-glass);
}

.hamburger,
.hamburger::before,
.hamburger::after {
  display: block;
  width: 20px;
  height: 2px;
  background: var(--text-primary);
  position: absolute;
  left: 10px;
  transition: all 0.3s ease;
  border-radius: 2px;
}

.hamburger { top: 19px; }
.hamburger::before { content: ''; top: -6px; left: 0; }
.hamburger::after { content: ''; top: 6px; left: 0; }
.hamburger.open { background: transparent; }
.hamburger.open::before { top: 0; transform: rotate(45deg); }
.hamburger.open::after { top: 0; transform: rotate(-45deg); }

.main-content {
  flex: 1;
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
  font-size: 0.95rem;
  color: var(--text-secondary);
}

.footer-brand p {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 20px;
}

.footer-links a {
  font-size: 0.82rem;
  color: var(--text-muted);
  transition: color 0.2s;
}

.footer-link-btn {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 0.82rem;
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
  font-size: 0.74rem;
  line-height: 1.7;
}

@media (max-width: 768px) {
  .menu-toggle {
    display: block;
    margin-left: -10px;
    margin-right: 6px;
  }

  .nav-actions .pref-desktop {
    display: none;
  }

  .nav-prefs {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 8px;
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
    border-radius: 10px;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: 0.9rem;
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

  .nav-links {
    display: none;
    position: absolute;
    top: 64px;
    left: 0;
    right: 0;
    flex-direction: column;
    /* 完全不透明的底色：半透明的 --navbar-bg 在淺色主題會讓頁面內容透出來 */
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border);
    padding: 12px 20px;
    gap: 4px;
    align-items: stretch;
  }

  .nav-links.open {
    display: flex;
    animation: slideUp 0.25s ease;
  }

  .nav-dropdown-panel {
    position: static;
    margin-top: 4px;
    margin-bottom: 8px;
    box-shadow: none;
    border: 1px solid var(--border);
    background: var(--bg-glass);
  }

  .nav-dropdown-trigger {
    width: 100%;
    justify-content: flex-start;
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
</style>
