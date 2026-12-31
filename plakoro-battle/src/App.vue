<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { SUPPORTED_LOCALES, rememberLocale } from './i18n/index.js'
import { theme, toggleTheme } from './theme.js'
import { inBattle } from './game/battleMode.js'
import { account, signIn, signOut } from './game/account/auth.js'
import { pendingCount } from './game/account/friends.js'
import FriendInviteToast from './components/FriendInviteToast.vue'
import { OFFICIAL_SITE, EVENTS_SITE } from './links.js'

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
      { name: 'hp', label: t('site.nav.hp') },
      { name: 'builder', label: t('site.nav.builder') },
      { name: 'rank', label: t('site.nav.rank') },
      // 站外連結：BANDAI 官方活動網站（另開分頁）
      { name: 'events', label: t('site.nav.events'), href: EVENTS_SITE },
    ],
  },
  // 有還沒處理的好友邀請、對戰邀請時，旁邊顯示數量
  { name: 'friends', label: t('site.nav.friends'), also: ['friends-add'], badge: pendingCount.value },
  {
    group: 'data',
    label: t('site.nav.groupData'),
    items: [
      { name: 'moves', label: t('site.nav.moves'), also: ['pokemon-moves'] },
      { name: 'dice', label: t('site.nav.dice') },
      { name: 'chips', label: t('site.nav.chips') },
      { name: 'products', label: t('site.nav.products') },
      { name: 'dice-stats', label: t('site.nav.diceStats') },
    ],
  },
  // 手機導覽列放五項比較擠，規則用短一點的名稱
  { name: 'rules', label: t('site.nav.rules'), short: t('site.nav.rulesShort') },
])
const isCurrent = (item) => route.name === item.name || item.also?.includes(route.name)
/** 目前這一頁在哪個分組裡的哪一項（分組按鈕上會顯示出來，知道自己在哪） */
const currentIn = (entry) => entry.items.find(isCurrent) ?? null
const badgeOf = (entry) => entry.items.reduce((n, item) => n + (item.badge || 0), 0)

/** 打開的導覽分組；一次只開一個 */
const openGroup = ref('')
const navEl = ref(null)
const toggleGroup = (group) => { openGroup.value = openGroup.value === group ? '' : group }
const closeGroup = () => { openGroup.value = '' }

// 左上角的站名是站台選單：Champions（主站）與 PLAKORO（本站首頁）
const siteMenuOpen = ref(false)
const siteMenuEl = ref(null)
const closeSiteMenu = () => { siteMenuOpen.value = false }
// 帳號：登入按鈕與頭像選單，做法和主站一樣（按鈕直接開 Google 登入）
const userMenuOpen = ref(false)
const userMenuEl = ref(null)
async function login() {
  try {
    await signIn()
  } catch {
    // 登入失敗時帶到帳號頁，那裡可以再試一次
    router.push({ name: 'me', params: { locale: locale.value } })
  }
}
async function logout() {
  userMenuOpen.value = false
  await signOut().catch(() => {})
}

function onDocPointerDown(e) {
  if (siteMenuOpen.value && !siteMenuEl.value?.contains(e.target)) closeSiteMenu()
  if (userMenuOpen.value && !userMenuEl.value?.contains(e.target)) userMenuOpen.value = false
  if (openGroup.value && !navEl.value?.contains(e.target)) closeGroup()
}
function onDocKeydown(e) {
  if (e.key !== 'Escape') return
  closeSiteMenu()
  userMenuOpen.value = false
  if (openGroup.value) {
    // 關掉選單後焦點回到它的按鈕
    navEl.value?.querySelector('.nav__link--open')?.focus()
    closeGroup()
  }
}
watch(() => route.fullPath, () => {
  userMenuOpen.value = false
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

async function changeLocale(e) {
  const select = e.target
  const next = select.value
  try {
    const failure = await router.push({
      name: route.name, params: { ...route.params, locale: next }, query: route.query, hash: route.hash,
    })
    if (!failure && route.params.locale === next) rememberLocale(next)
  } finally {
    select.value = locale.value
  }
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
        <button type="button" class="top__theme" :aria-label="t('site.theme')" :aria-pressed="theme === 'light'" @click="toggleTheme">
          <span aria-hidden="true">{{ theme === 'dark' ? '☾' : '☀' }}</span>
        </button>
        <label class="top__lang">
          <span class="sr-only">{{ t('site.language') }}</span>
          <!-- 等首次路由就緒，避免快速切換時丟失分享連結的頁面與參數。 -->
          <select :value="locale" :disabled="!route.name" @change="changeLocale">
            <option v-for="l in SUPPORTED_LOCALES" :key="l" :value="l" :aria-label="LOCALE_NAMES[l]">{{ LOCALE_LABELS[l] }}</option>
          </select>
        </label>
        <!-- 帳號：和主站同一套樣式。沒登入是「登入」按鈕，登入後是頭像，點開有帳號頁與登出 -->
        <template v-if="account.ready">
          <button v-if="!account.user" type="button" class="login-btn" :aria-label="t('account.signIn')" @click="login">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" /></svg>
            <span class="login-btn__text">{{ t('account.signIn') }}</span>
          </button>
          <div v-else ref="userMenuEl" class="user">
            <button type="button" class="user__btn" :aria-expanded="userMenuOpen" aria-haspopup="true" :aria-label="t('account.title')" @click="userMenuOpen = !userMenuOpen">
              <img v-if="account.user.photo" class="user__avatar" :src="account.user.photo" alt="" referrerpolicy="no-referrer">
              <span v-else class="user__initial" aria-hidden="true">{{ (account.user.name || '?').slice(0, 1) }}</span>
            </button>
            <div v-show="userMenuOpen" class="user__panel">
              <div class="user__info">
                <span class="user__name">{{ account.user.name || t('account.player') }}</span>
                <span v-if="account.user.email" class="user__email">{{ account.user.email }}</span>
              </div>
              <RouterLink :to="{ name: 'me', params: { locale } }" class="user__link" :class="{ 'user__link--on': route.name === 'me' }" @click="userMenuOpen = false">{{ t('account.title') }}</RouterLink>
              <RouterLink :to="{ name: 'friends', params: { locale } }" class="user__link" :class="{ 'user__link--on': route.name === 'friends' }" @click="userMenuOpen = false">
                {{ t('site.nav.friends') }}
                <span v-if="pendingCount" class="nav__badge" :aria-label="t('friends.pending', { n: pendingCount })">{{ pendingCount }}</span>
              </RouterLink>
              <button type="button" class="user__link user__link--logout" @click="logout">{{ t('account.signOut') }}</button>
            </div>
          </div>
        </template>
      </div>
    </div>
  </header>

  <!-- 只有導覽列固定在頂端；站台切換那一列會跟著捲走，手機上少佔一半高度 -->
  <div class="navbar" :class="{ 'navbar--battle': inBattle }">
    <nav ref="navEl" class="container nav" :aria-label="t('site.nav.label')">
      <template v-for="entry in nav" :key="entry.name ?? entry.group">
        <RouterLink
          v-if="entry.name"
          :to="{ name: entry.name, params: { locale } }"
          class="nav__link"
          :class="{ 'nav__link--on': isCurrent(entry) }"
          :aria-current="isCurrent(entry) ? 'page' : undefined"
        >
          <template v-if="entry.short"><span class="nav__full">{{ entry.label }}</span><span class="nav__short" aria-hidden="true">{{ entry.short }}</span></template>
          <template v-else>{{ entry.label }}</template>
          <span v-if="entry.badge" class="nav__badge" :aria-label="t('friends.pending', { n: entry.badge })">{{ entry.badge }}</span>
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
            <span v-if="badgeOf(entry)" class="nav__badge" :aria-label="t('friends.pending', { n: badgeOf(entry) })">{{ badgeOf(entry) }}</span>
            <span class="nav__chevron" aria-hidden="true">▾</span>
          </button>
          <div v-show="openGroup === entry.group" class="nav__menu" role="group" :aria-label="entry.label">
            <template v-for="item in entry.items" :key="item.name">
              <a v-if="item.href" :href="item.href" target="_blank" rel="noopener" class="nav__item" @click="closeGroup">{{ item.label }}<span aria-hidden="true" class="nav__ext">↗</span></a>
              <RouterLink
                v-else
                :to="{ name: item.name, params: { locale } }"
                class="nav__item"
                :class="{ 'nav__item--on': isCurrent(item) }"
                :aria-current="isCurrent(item) ? 'page' : undefined"
                @click="closeGroup"
              >
                {{ item.label }}
                <span v-if="item.soon" class="nav__soon">{{ t('comingSoon.badge') }}</span>
                <span v-if="item.badge" class="nav__badge" :aria-label="t('friends.pending', { n: item.badge })">{{ item.badge }}</span>
              </RouterLink>
            </template>
          </div>
        </div>
      </template>
    </nav>
  </div>

  <main id="main" tabindex="-1" class="main" :class="{ 'main--battle': inBattle }">
    <RouterView />
  </main>

  <FriendInviteToast />

  <footer class="foot">
    <div class="container foot__inner">
      <p class="foot__note">{{ t('site.footer.disclaimer') }}</p>
      <p class="foot__links">
        <a :href="OFFICIAL_SITE" target="_blank" rel="noopener">{{ t('site.footer.official') }} ↗</a>
        <a :href="EVENTS_SITE" target="_blank" rel="noopener">{{ t('site.footer.events') }} ↗</a>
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
  font: inherit; font-size: var(--fs-lg); font-weight: 800; letter-spacing: -0.02em; white-space: nowrap; color: var(--text-primary);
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
.brand__chevron { font-size: var(--fs-sm); color: var(--text-secondary); transition: transform 0.2s ease; }
.brand__btn--open .brand__chevron { transform: rotate(180deg); }
.brand__menu {
  position: absolute; top: calc(100% + 6px); left: -6px; z-index: 20; display: flex; flex-direction: column; gap: 2px; min-width: 180px; padding: 6px;
  background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
}
.brand__link {
  display: flex; align-items: center; min-height: 40px; padding: 0 14px;
  font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary); text-decoration: none; border-radius: var(--radius-xs);
}
.brand__link:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.brand__link--on { color: var(--accent-text); background: var(--accent-soft); }
@media (max-width: 420px) {
  .top__inner { gap: 6px; }
  .top__tools { gap: 4px; }
  .top__theme { width: 36px; height: 36px; }
}

.top__tools { display: flex; align-items: center; gap: 8px; }
.top__theme {
  width: 40px; height: 40px; font-size: var(--fs-lg); color: var(--text-primary);
  background: transparent; border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
/* 登入按鈕與頭像選單：尺寸、顏色和主站一致 */
.login-btn {
  display: flex; align-items: center; gap: 6px; height: 36px; padding: 0 14px; margin-left: 6px;
  font: inherit; font-size: var(--fs-md); font-weight: 600; color: var(--on-accent); white-space: nowrap;
  background: var(--accent-strong); border: none; border-radius: var(--radius-sm); cursor: pointer; transition: opacity 0.2s;
}
.login-btn:hover { opacity: 0.85; }
.user { position: relative; margin-left: 6px; }
.user__btn {
  display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; overflow: hidden;
  background: transparent; border: 2px solid var(--border); border-radius: 50%; cursor: pointer; transition: border-color 0.2s;
}
.user__btn:hover { border-color: var(--accent); }
.user__avatar { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }
.user__initial { font-size: var(--fs-base); font-weight: 800; color: var(--text-secondary); }
.user__panel {
  position: absolute; top: calc(100% + 6px); right: 0; z-index: 20; min-width: 220px; padding: 6px;
  background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
}
.user__info { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; margin-bottom: 4px; border-bottom: 1px solid var(--border); }
.user__name { font-size: var(--fs-md); font-weight: 600; color: var(--text-primary); overflow-wrap: anywhere; }
.user__email { font-size: var(--fs-xs); color: var(--text-muted); overflow-wrap: anywhere; }
.user__link {
  display: flex; align-items: center; width: 100%; padding: 10px 14px; text-align: left;
  font: inherit; font-size: var(--fs-md); font-weight: 500; color: var(--text-secondary); text-decoration: none;
  background: transparent; border: none; border-radius: var(--radius-xs); cursor: pointer; transition: background 0.15s, color 0.15s;
}
.user__link:hover { color: var(--text-primary); background: var(--bg-glass); }
.user__link--on { color: var(--accent-text); background: var(--accent-soft); }
.user__link--logout:hover { color: var(--danger, var(--warning)); }
.user__link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
/* 手機：登入按鈕只留圖示（和主站一樣）；頁首放不下深淺色切換，移到頁尾。
   大尺寸手機（430、440px 寬）也放不下，所以界線設在 520px */
@media (max-width: 520px) {
  .login-btn { padding: 0 10px; margin-left: 2px; }
  .login-btn__text { display: none; }
  .user { margin-left: 2px; }
  .top__theme { display: none; }
  /* 和旁邊的登入按鈕、頭像一樣高 */
  .top__tools .top__lang select { height: 36px; padding: 0 26px 0 10px; }
}
.login-btn:focus-visible, .user__btn:focus-visible, .top__theme:focus-visible, .top__lang select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.top__lang { display: flex; }
/* 不用瀏覽器內建的外觀（各家的箭頭位置、內距都不一樣，手機上會歪掉），箭頭自己畫 */
.top__lang select {
  appearance: none; -webkit-appearance: none;
  height: 40px; padding: 0 28px 0 12px; font: inherit; font-size: 16px; font-weight: 700; line-height: 1; color: var(--text-primary);
  background: var(--bg-card) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%238a90a6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 4.5 6 8l3.500-3.500'/%3E%3C/svg%3E") no-repeat right 10px center / 12px 12px;
  border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
.nav { display: flex; gap: 4px; padding-top: 6px; padding-bottom: 6px; }
.nav__link {
  flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px;
  font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary); text-decoration: none; white-space: nowrap;
  background: transparent; border: 0; border-radius: var(--radius-sm); cursor: pointer;
}
.nav__link:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.nav__link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.nav__link--on { color: var(--accent-text); background: var(--accent-soft); }
.nav__link--open { color: var(--text-primary); background: var(--bg-card-hover); }
/* 分組：按鈕打開下拉選單；目前所在的子頁名稱接在分組名稱後面 */
.nav__group { position: relative; flex: none; }
.nav__sub { padding-left: 6px; font-weight: 600; border-left: 1px solid currentColor; }
.nav__chevron { font-size: var(--fs-xs); transition: transform 0.2s ease; }
.nav__link--open .nav__chevron { transform: rotate(180deg); }
.nav__menu {
  position: absolute; top: calc(100% + 6px); left: 0; z-index: 20; display: flex; flex-direction: column; gap: 2px; min-width: 180px; padding: 6px;
  background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.3);
}
.nav__ext { margin-left: 4px; color: var(--text-muted); }
.nav__soon { margin-left: 8px; padding: 1px 8px; font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); border: 1px solid var(--border-light); border-radius: 999px; white-space: nowrap; }
.nav__item {
  display: flex; align-items: center; min-height: 44px; padding: 0 14px;
  font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary); text-decoration: none; white-space: nowrap; border-radius: var(--radius-xs);
}
.nav__item:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.nav__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.nav__item--on { color: var(--accent-text); background: var(--accent-soft); }
/* 還沒處理的好友邀請、對戰邀請數量 */
.nav__badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 6px; margin-left: 6px;
  font-size: var(--fs-xs); font-weight: 800; font-variant-numeric: tabular-nums; color: var(--on-accent); background: var(--accent-strong); border-radius: 999px;
}
.nav__link .nav__badge { margin-left: 0; }
/* 很窄的手機（320px）：站名再縮一點 */
@media (max-width: 350px) {
  .brand__btn { gap: 6px; padding-right: 4px; font-size: var(--fs-base); }
  .brand__ball { width: 22px; height: 22px; }
}
/* 規則的短名稱只在手機上用 */
.nav__short { display: none; }
/* 手機：五個項目平均分掉整列的寬度，每一項都有足夠的點擊範圍；子頁名稱省略，數量改成疊在右上角的小圓點 */
@media (max-width: 520px) {
  .nav { gap: 2px; }
  .nav > .nav__link, .nav__group { flex: 1 1 auto; }
  .nav__link { position: relative; justify-content: center; gap: 4px; padding: 0 4px; font-size: var(--fs-md); }
  .nav__group > .nav__link { width: 100%; }
  .nav__sub, .nav__full { display: none; }
  .nav__short { display: inline; }
  /* 「資料」排在右半邊，選單靠右對齊才不會超出畫面 */
  .nav__group:nth-of-type(2) .nav__menu { left: auto; right: 0; }
  .nav > .nav__link > .nav__badge { position: absolute; top: 2px; right: 2px; min-width: 16px; height: 16px; padding: 0 3px; font-size: var(--fs-xs); line-height: 16px; }
}
/* 很窄的手機（320px） */
@media (max-width: 350px) {
  .nav { gap: 0; }
  .nav .nav__link { gap: 2px; padding: 0 2px; font-size: var(--fs-sm); }
}

.main { min-height: 60vh; padding: 24px 0 48px; }
.main:focus { outline: none; }
/* 對戰中：導覽列壓薄、主內容上方不留白，高度都讓給對戰盤面 */
.main--battle { padding-top: 8px; }
.navbar--battle .nav { padding-top: 2px; padding-bottom: 2px; }
.navbar--battle .nav__link { min-height: 34px; font-size: var(--fs-sm); }

.foot { padding: 20px 0 28px; border-top: 1px solid var(--border); background: var(--bg-secondary); }
.foot__inner { display: flex; flex-direction: column; gap: 8px; }
.foot__note { max-width: 60em; font-size: var(--fs-sm); line-height: 1.7; color: var(--text-muted); }
.foot__links { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: var(--fs-sm); font-weight: 700; }
.foot__links a { text-decoration: none; }
.foot__links a:hover { text-decoration: underline; }
.foot__theme { display: none; padding: 0; font: inherit; font-weight: 700; color: var(--accent-text); background: none; border: 0; cursor: pointer; }
.foot__theme:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (max-width: 520px) { .foot__theme { display: inline; } }
</style>
