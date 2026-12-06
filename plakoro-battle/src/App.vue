<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { SUPPORTED_LOCALES } from './i18n/index.js'
import { theme, toggleTheme } from './theme.js'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()

const LOCALE_LABELS = { 'zh-TW': '繁體中文', en: 'English', ja: '日本語' }

// 主站在同一個網域的根目錄；用一般連結整頁切換過去，語言跟著目前的設定
const mainSiteUrl = computed(() => `/${locale.value}`)

function changeLocale(e) {
  router.push({ name: route.name ?? 'battle', params: { ...route.params, locale: e.target.value } })
}
</script>

<template>
  <a class="skip-link" href="#main">{{ t('site.skipToContent') }}</a>

  <header class="top">
    <div class="container top__inner">
      <nav class="switcher" :aria-label="t('site.switcher')">
        <a class="switcher__item" :href="mainSiteUrl">{{ t('site.mainSite') }}</a>
        <span class="switcher__item switcher__item--on" aria-current="page">PLAKORO</span>
      </nav>

      <div class="top__tools">
        <button type="button" class="top__theme" :aria-label="t('site.theme')" :aria-pressed="theme === 'light'" @click="toggleTheme">
          <span aria-hidden="true">{{ theme === 'dark' ? '☾' : '☀' }}</span>
        </button>
        <label class="top__lang">
          <span class="sr-only">{{ t('site.language') }}</span>
          <select :value="locale" @change="changeLocale">
            <option v-for="l in SUPPORTED_LOCALES" :key="l" :value="l">{{ LOCALE_LABELS[l] }}</option>
          </select>
        </label>
      </div>
    </div>
  </header>

  <main id="main" tabindex="-1" class="main">
    <RouterView />
  </main>
</template>

<style scoped>
.skip-link {
  position: absolute; left: 8px; top: -60px; z-index: 10; padding: 8px 12px;
  color: var(--on-accent); background: var(--accent-strong); border-radius: var(--radius-xs);
}
.skip-link:focus { top: 8px; }

.top { position: sticky; top: 0; z-index: 5; background: var(--bg-secondary); border-bottom: 1px solid var(--border); }
.top__inner { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; }

/* 站台切換：兩個站並排，目前所在的站反白 */
.switcher { display: inline-flex; padding: 3px; background: var(--bg-primary); border: 1px solid var(--border); border-radius: 999px; }
.switcher__item {
  display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px;
  font-size: 0.85rem; font-weight: 800; color: var(--text-secondary); text-decoration: none; border-radius: 999px;
}
a.switcher__item:hover { color: var(--text-primary); background: var(--bg-card-hover); }
a.switcher__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.switcher__item--on { color: var(--on-accent); background: var(--accent-strong); }

.top__tools { display: flex; align-items: center; gap: 8px; }
.top__theme {
  width: 40px; height: 40px; font-size: 1.1rem; color: var(--text-primary);
  background: transparent; border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
.top__theme:focus-visible, .top__lang select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.top__lang select {
  height: 40px; padding: 0 8px; font-size: 16px; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.main { padding: 24px 0 48px; }
.main:focus { outline: none; }
</style>
