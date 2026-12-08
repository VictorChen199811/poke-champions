<script setup>
// 找不到的網址：說明狀況，並給回到主要頁面的路。
import { useI18n } from 'vue-i18n'

const { t, locale } = useI18n()
const links = ['battle', 'moves', 'dice', 'products', 'rules']
</script>

<template>
  <div class="container nf">
    <p class="nf__code" aria-hidden="true">404</p>
    <h1 class="nf__title">{{ t('notFound.title') }}</h1>
    <p class="nf__desc">{{ t('notFound.desc') }}</p>
    <RouterLink :to="{ name: 'home', params: { locale } }" class="nf__home">{{ t('notFound.home') }}</RouterLink>
    <ul class="nf__links">
      <li v-for="name in links" :key="name">
        <RouterLink :to="{ name, params: { locale } }">{{ t(`site.nav.${name}`) }}</RouterLink>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.nf { display: flex; flex-direction: column; align-items: center; gap: 10px; padding-top: 32px; padding-bottom: 32px; text-align: center; }
.nf__code { font-size: 3.2rem; font-weight: 800; line-height: 1; color: var(--accent-text); font-variant-numeric: tabular-nums; }
.nf__title { font-size: var(--fs-2xl); }
.nf__desc { max-width: 32em; color: var(--text-secondary); line-height: 1.7; }
.nf__home {
  display: inline-flex; align-items: center; min-height: 44px; margin-top: 8px; padding: 0 20px;
  font-weight: 700; color: var(--on-accent); text-decoration: none; background: var(--accent-strong); border-radius: var(--radius-sm);
}
.nf__home:hover { filter: brightness(1.12); }
.nf__home:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.nf__links { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 18px; margin-top: 8px; list-style: none; font-size: var(--fs-md); font-weight: 700; }
.nf__links a { text-decoration: none; }
.nf__links a:hover { text-decoration: underline; }
</style>
