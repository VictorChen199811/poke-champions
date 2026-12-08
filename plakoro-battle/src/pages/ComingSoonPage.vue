<script setup>
// 預計推出、還沒做的功能：先在導覽列佔位，點進來說明還在開發。
// 顯示哪個功能由路由的 meta.key 決定（rank、diceStats），項目清單見 PLAN.md。
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

const { t, locale } = useI18n()
const route = useRoute()
const feature = computed(() => route.meta.key)
</script>

<template>
  <div class="container soon">
    <p class="soon__badge">{{ t('comingSoon.badge') }}</p>
    <h1 class="soon__title">{{ t(`comingSoon.${feature}.title`) }}</h1>
    <p class="soon__desc">{{ t(`comingSoon.${feature}.desc`) }}</p>
    <p class="soon__note">{{ t('comingSoon.note') }}</p>
    <RouterLink :to="{ name: 'home', params: { locale } }" class="soon__home">{{ t('notFound.home') }}</RouterLink>
  </div>
</template>

<style scoped>
.soon { display: flex; flex-direction: column; align-items: center; gap: 10px; padding-top: 32px; padding-bottom: 32px; text-align: center; }
.soon__badge {
  padding: 4px 14px; font-size: var(--fs-md); font-weight: 800; letter-spacing: 0.08em;
  color: var(--accent-text); background: var(--accent-soft); border-radius: 999px;
}
.soon__title { font-size: var(--fs-2xl); }
.soon__desc { max-width: 32em; color: var(--text-secondary); line-height: 1.7; }
.soon__note { max-width: 32em; font-size: var(--fs-md); color: var(--text-secondary); }
.soon__home {
  display: inline-flex; align-items: center; min-height: 44px; margin-top: 8px; padding: 0 20px;
  font-weight: 700; color: var(--on-accent); text-decoration: none; background: var(--accent-strong); border-radius: var(--radius-sm);
}
.soon__home:hover { filter: brightness(1.12); }
.soon__home:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
