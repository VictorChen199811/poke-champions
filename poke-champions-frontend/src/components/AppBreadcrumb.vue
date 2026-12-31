<script setup>
// 全站麵包屑：層級定義在 src/seo/site.js，和 JSON-LD 的 BreadcrumbList 是同一份資料。
// 首頁與 404 沒有麵包屑（trail 是空的）。
import { useI18n } from 'vue-i18n'
import { currentTrail } from '../seo/runtime'

const { t } = useI18n()
</script>

<template>
  <nav v-if="currentTrail.length > 1" class="crumbs container" :aria-label="t('common.breadcrumb')">
    <ol class="crumbs-list">
      <li v-for="(item, index) in currentTrail" :key="item.path" class="crumbs-item">
        <span v-if="index > 0" class="crumbs-sep" aria-hidden="true">›</span>
        <span v-if="index === currentTrail.length - 1" class="crumbs-current" aria-current="page">{{ item.name }}</span>
        <router-link v-else :to="item.path" class="crumbs-link">{{ item.name }}</router-link>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.crumbs {
  /* 放在 .main-content 上方留白（桌機 40px、手機 24px）裡，盡量不把頁面內容往下推 */
  margin-top: -28px;
  margin-bottom: var(--space-2);
  /* 固定一行高：資料載入後換成寶可夢名稱時不推動下方內容 */
  min-height: 1.6em;
  font-size: var(--fs-sm);
  line-height: 1.6;
}

@media (max-width: 768px) {
  .crumbs {
    margin-top: -16px;
  }
}

.crumbs-list {
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0;
  list-style: none;
  white-space: nowrap;
  /* 手機上太長時橫向捲動，不換行 */
  overflow-x: auto;
  scrollbar-width: none;
}

.crumbs-list::-webkit-scrollbar {
  display: none;
}

.crumbs-item {
  display: flex;
  align-items: center;
  min-width: 0;
}

.crumbs-sep {
  margin: 0 var(--space-2);
  color: var(--text-muted, var(--text-secondary));
}

.crumbs-link {
  /* 觸控目標：上下留出可點範圍 */
  padding: var(--space-1) 0;
  color: var(--text-secondary);
  text-decoration: none;
}

.crumbs-link:hover,
.crumbs-link:focus-visible {
  color: var(--accent-text);
  text-decoration: underline;
}

@media (display-mode: standalone), (display-mode: minimal-ui) {
  .crumbs-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
  }
}

.crumbs-current {
  overflow: hidden;
  color: var(--text-primary);
  font-weight: 600;
  text-overflow: ellipsis;
}
</style>
