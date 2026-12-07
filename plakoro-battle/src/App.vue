<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { SUPPORTED_LOCALES } from './i18n/index.js'
import { theme, toggleTheme } from './theme.js'
import { inBattle } from './game/battleMode.js'
import { account } from './game/account/auth.js'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()

// 手機頁首空間有限，語言選單用短代碼（和主站一致）
const LOCALE_LABELS = { 'zh-TW': 'TW', en: 'EN', ja: 'JP' }
const LOCALE_NAMES = { 'zh-TW': '繁體中文', en: 'English', ja: '日本語' }

// 主站在同一個網域的根目錄；用一般連結整頁切換過去，語言跟著目前的設定
const mainSiteUrl = computed(() => `/${locale.value}`)

// 導覽列依類別分組：首頁、對戰（玩的）、資料（查的）、規則。有子項目的是下拉選單。
const nav = computed(() => [
  { name: 'home', label: t('site.nav.home') },
  {
    group: 'play',
    label: t('site.nav.groupPlay'),
    items: [
      { name: 'battle', label: t('site.nav.battle') },
      { name: 'pvp', label: t('site.nav.pvp'), also: ['pvp-room'] },
    ],
  },
  {
    group: 'data',
    label: t('site.nav.groupData'),
    items: [
      { name: 'moves', label: t('site.nav.moves'), also: ['pokemon-moves'] },
      { name: 'dice', label: t('site.nav.dice') },
      { name: 'chips', label: t('site.nav.chips') },
      { name: 'products', label: t('site.nav.products') },
    ],
  },
  { name: 'rules', label: t('site.nav.rules') },
])
const isCurrent = (item) => route.name === item.name || item.also?.includes(route.name)
/** 目前這一頁在哪個分組裡的哪一項（分組按鈕上會顯示出來，知道自己在哪） */
const currentIn = (entry) => entry.items.find(isCurrent) ?? null

/** 打開的導覽分組；一次只開一個 */
const openGroup = ref('')
const navEl = ref(null)
const toggleGroup = (group) => { openGroup.value = openGroup.value === group ? '' : group }
const closeGroup = () => { openGroup.value = '' }

const OFFICIAL_SITE = 'https://pla-koro.com'

// 左上角的站名是站台選單：Champions（主站）與 PLAKORO（本站首頁）
const siteMenuOpen = ref(false)
const siteMenuEl = ref(null)
const closeSiteMenu = () => { siteMenuOpen.value = false }
function onDocPointerDown(e) {
  if (siteMenuOpen.value && !siteMenuEl.value?.contains(e.target)) closeSiteMenu()
  if (openGroup.value && !navEl.value?.contains(e.target)) closeGroup()
}
function onDocKeydown(e) {
  if (e.key !== 'Escape') return
  closeSiteMenu()
  if (openGroup.value) {
    // 關掉選單後焦點回到它的按鈕
    navEl.value?.querySelector('.nav__link--open')?.focus()
    closeGroup()
  }
}
watch(() => route.fullPath, () => {
  closeSiteMenu()
  closeGroup()
})
onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onDocKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onDocKeydown)
})

function changeLocale(e) {
  router.push({ name: route.name ?? 'home', params: { ...route.params, locale: e.target.value }, query: route.query })
}
</script>

<template>
  <a class="skip-link" href="#main">{{ t('site.skipToContent') }}</a>

  <!-- 對戰中收起這一列，畫面上方只留導覽列 -->
  <header v-show="!inBattle" class="top">
    <div class="container top__inner">
      <div ref="siteMenuEl" class="brand">
        <button
          type="button"
          class="brand__btn"
          :class="{ 'brand__btn--open': siteMenuOpen }"
          :aria-expanded="siteMenuOpen"
          aria-haspopup="true"
          :aria-label="t('site.switcher')"
          @click="siteMenuOpen = !siteMenuOpen"
        >
          <span class="brand__ball" aria-hidden="true" />
          <span class="brand__name">Poké PLAKORO</span>
          <span class="brand__chevron" aria-hidden="true">▾</span>
        </button>
        <nav v-show="siteMenuOpen" class="brand__menu" :aria-label="t('site.switcher')">
          <!-- 主站是另一個獨立建置的站，用一般連結整頁切換，語言跟著目前的設定 -->
          <a class="brand__link" :href="mainSiteUrl">Champions</a>
          <RouterLink class="brand__link brand__link--on" :to="{ name: 'home', params: { locale } }" aria-current="true" @click="closeSiteMenu">PLAKORO</RouterLink>
        </nav>
      </div>

      <div class="top__tools">
        <!-- 帳號：沒登入顯示「登入」，登入後顯示頭像，都連到帳號頁 -->
        <RouterLink
          v-if="account.ready"
          :to="{ name: 'me', params: { locale } }"
          class="top__me"
          :class="{ 'top__me--user': !!account.user }"
          :aria-label="account.user ? t('account.title') : undefined"
          :aria-current="route.name === 'me' ? 'page' : undefined"
        >
          <template v-if="!account.user">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.600 8 7" /></svg>
            <span class="top__me-text">{{ t('account.signIn') }}</span>
          </template>
          <img v-else-if="account.user.photo" :src="account.user.photo" alt="" width="32" height="32" referrerpolicy="no-referrer">
          <span v-else aria-hidden="true">{{ (account.user.name || '?').slice(0, 1) }}</span>
        </RouterLink>
        <button type="button" class="top__theme" :aria-label="t('site.theme')" :aria-pressed="theme === 'light'" @click="toggleTheme">
          <span aria-hidden="true">{{ theme === 'dark' ? '☾' : '☀' }}</span>
        </button>
        <label class="top__lang">
          <span class="sr-only">{{ t('site.language') }}</span>
          <select :value="locale" @change="changeLocale">
            <option v-for="l in SUPPORTED_LOCALES" :key="l" :value="l" :aria-label="LOCALE_NAMES[l]">{{ LOCALE_LABELS[l] }}</option>
          </select>
        </label>
      </div>
    </div>
  </header>

  <!-- 只有導覽列固定在頂端；站台切換那一列會跟著捲走，手機上少佔一半高度 -->
  <div class="navbar">
    <nav ref="navEl" class="container nav" :aria-label="t('site.nav.label')">
      <template v-for="entry in nav" :key="entry.name ?? entry.group">
        <RouterLink
          v-if="entry.name"
          :to="{ name: entry.name, params: { locale } }"
          class="nav__link"
          :class="{ 'nav__link--on': isCurrent(entry) }"
          :aria-current="isCurrent(entry) ? 'page' : undefined"
        >
          {{ entry.label }}
        </RouterLink>
        <div v-else class="nav__group">
          <button
            type="button"
            class="nav__link nav__link--menu"
            :class="{ 'nav__link--on': !!currentIn(entry), 'nav__link--open': openGroup === entry.group }"
            :aria-expanded="openGroup === entry.group"
            aria-haspopup="true"
            @click="toggleGroup(entry.group)"
          >
            {{ entry.label }}
            <span v-if="currentIn(entry)" class="nav__sub">{{ currentIn(entry).label }}</span>
            <span class="nav__chevron" aria-hidden="true">▾</span>
          </button>
          <div v-show="openGroup === entry.group" class="nav__menu" role="group" :aria-label="entry.label">
            <RouterLink
              v-for="item in entry.items"
              :key="item.name"
              :to="{ name: item.name, params: { locale } }"
              class="nav__item"
              :class="{ 'nav__item--on': isCurrent(item) }"
              :aria-current="isCurrent(item) ? 'page' : undefined"
              @click="closeGroup"
            >
              {{ item.label }}
            </RouterLink>
          </div>
        </div>
      </template>
    </nav>
  </div>

  <main id="main" tabindex="-1" class="main">
    <RouterView />
  </main>

  <footer class="foot">
    <div class="container foot__inner">
      <p class="foot__note">{{ t('site.footer.disclaimer') }}</p>
      <p class="foot__links">
        <a :href="OFFICIAL_SITE" target="_blank" rel="noopener">{{ t('site.footer.official') }} ↗</a>
        <a :href="mainSiteUrl">{{ t('site.mainSite') }}</a>
        <!-- 手機頁首放不下深淺色切換，改放在這裡 -->
        <button type="button" class="foot__theme" :aria-pressed="theme === 'light'" @click="toggleTheme">{{ theme === 'dark' ? '☾' : '☀' }} {{ t('site.theme') }}</button>
      </p>
    </div>
  </footer>
</template>

<style scoped>
.skip-link {
  position: absolute; left: 8px; top: -60px; z-index: 10; padding: 8px 12px;
  color: var(--on-accent); background: var(--accent-strong); border-radius: var(--radius-xs);
}
.skip-link:focus { top: 8px; }

.top { background: var(--bg-secondary); }
.navbar { position: sticky; top: 0; z-index: 5; background: var(--bg-secondary); border-bottom: 1px solid var(--border); }
.top__inner { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; }

/* 站名本身是站台選單的按鈕 */
.brand { position: relative; }
.brand__btn {
  display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 10px 0 6px; margin-left: -6px;
  font: inherit; font-size: 1.05rem; font-weight: 800; letter-spacing: -0.02em; white-space: nowrap; color: var(--text-primary);
  background: transparent; border: none; border-radius: var(--radius-sm); cursor: pointer;
}
.brand__btn:hover, .brand__btn--open { background: var(--bg-card-hover); }
.brand__btn:focus-visible, .brand__link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
/* 和主站一樣的寶貝球標誌 */
.brand__ball {
  flex: none; width: 26px; height: 26px; border: 2.5px solid var(--text-muted); border-radius: 50%;
  background:
    radial-gradient(circle, var(--bg-primary) 0 2.5px, var(--text-muted) 3px 5px, transparent 5.5px),
    linear-gradient(to bottom, var(--accent-strong) 0 calc(50% - 1px), var(--text-muted) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px));
}
.brand__chevron { font-size: 0.8rem; color: var(--text-secondary); transition: transform 0.2s ease; }
.brand__btn--open .brand__chevron { transform: rotate(180deg); }
.brand__menu {
  position: absolute; top: calc(100% + 6px); left: -6px; z-index: 20; display: flex; flex-direction: column; gap: 2px; min-width: 180px; padding: 6px;
  background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
}
.brand__link {
  display: flex; align-items: center; min-height: 40px; padding: 0 14px;
  font-size: 0.9rem; font-weight: 700; color: var(--text-secondary); text-decoration: none; border-radius: var(--radius-xs);
}
.brand__link:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.brand__link--on { color: var(--accent-text); background: var(--accent-soft); }
@media (max-width: 420px) {
  .top__inner { gap: 6px; }
  .top__tools { gap: 4px; }
  .top__theme { width: 36px; height: 36px; }
  .top__lang select { height: 36px; padding: 0 2px; }
}

.top__tools { display: flex; align-items: center; gap: 8px; }
.top__theme {
  width: 40px; height: 40px; font-size: 1.1rem; color: var(--text-primary);
  background: transparent; border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
.top__me {
  display: inline-flex; align-items: center; justify-content: center; min-width: 40px; height: 40px; padding: 0 12px;
  font-size: 0.85rem; font-weight: 800; color: var(--text-primary); text-decoration: none; white-space: nowrap;
  border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.top__me { gap: 6px; }
.top__me:hover { background: var(--bg-card-hover); }
.top__me--user { padding: 0; border-radius: 50%; overflow: hidden; background: var(--accent-soft); }
.top__me img { width: 100%; height: 100%; object-fit: cover; }
/* 手機頁首放不下文字：沒登入時只留圖示（文字仍會被螢幕閱讀器讀出） */
@media (max-width: 420px) {
  .top__me { width: 36px; min-width: 36px; height: 36px; padding: 0; }
  .top__me-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .top__theme { display: none; }
}
.top__me:focus-visible, .top__theme:focus-visible, .top__lang select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.top__lang select {
  height: 40px; padding: 0 8px; font-size: 16px; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.nav { display: flex; gap: 4px; padding-top: 6px; padding-bottom: 6px; }
.nav__link {
  flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px;
  font: inherit; font-size: 0.9rem; font-weight: 700; color: var(--text-secondary); text-decoration: none; white-space: nowrap;
  background: transparent; border: 0; border-radius: var(--radius-sm); cursor: pointer;
}
.nav__link:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.nav__link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.nav__link--on { color: var(--accent-text); background: var(--accent-soft); }
.nav__link--open { color: var(--text-primary); background: var(--bg-card-hover); }
/* 分組：按鈕打開下拉選單；目前所在的子頁名稱接在分組名稱後面 */
.nav__group { position: relative; flex: none; }
.nav__sub { padding-left: 6px; font-weight: 600; border-left: 1px solid currentColor; }
.nav__chevron { font-size: 0.75rem; transition: transform 0.2s ease; }
.nav__link--open .nav__chevron { transform: rotate(180deg); }
.nav__menu {
  position: absolute; top: calc(100% + 6px); left: 0; z-index: 20; display: flex; flex-direction: column; gap: 2px; min-width: 180px; padding: 6px;
  background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
}
.nav__item {
  display: flex; align-items: center; min-height: 44px; padding: 0 14px;
  font-size: 0.9rem; font-weight: 700; color: var(--text-secondary); text-decoration: none; white-space: nowrap; border-radius: var(--radius-xs);
}
.nav__item:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.nav__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.nav__item--on { color: var(--accent-text); background: var(--accent-soft); }
/* 手機：四個項目平均分配寬度，子頁名稱省略，選單不超出畫面 */
@media (max-width: 520px) {
  .nav { gap: 2px; }
  .nav__link { padding: 0 10px; font-size: 0.85rem; }
  .nav__sub { display: none; }
}

.main { min-height: 60vh; padding: 24px 0 48px; }
.main:focus { outline: none; }

.foot { padding: 20px 0 28px; border-top: 1px solid var(--border); background: var(--bg-secondary); }
.foot__inner { display: flex; flex-direction: column; gap: 8px; }
.foot__note { max-width: 60em; font-size: 0.78rem; line-height: 1.7; color: var(--text-muted); }
.foot__links { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 0.82rem; font-weight: 700; }
.foot__links a { text-decoration: none; }
.foot__links a:hover { text-decoration: underline; }
.foot__theme { display: none; padding: 0; font: inherit; font-weight: 700; color: var(--accent-text); background: none; border: 0; cursor: pointer; }
.foot__theme:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (max-width: 420px) { .foot__theme { display: inline; } }
</style>
