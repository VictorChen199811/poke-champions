<script setup>
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import TypeMatchups from '../components/TypeMatchups.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'

const { t, tm, rt } = useI18n()
const route = useRoute()
const router = useRouter()

// 檢視模式存在網址（?view=attack｜chart），可分享、可用上一頁返回
const MODES = ['defense', 'attack', 'chart']
const mode = computed(() => (MODES.includes(String(route.query.view)) ? String(route.query.view) : 'defense'))

function setMode(next) {
  if (next === mode.value) return
  const query = { ...route.query }
  if (next === 'defense') delete query.view
  else query.view = next
  router.replace({ query })
}

const explainerSections = computed(() => {
  const rows = tm('typesPage.explainer.sections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        body: rt(section.body),
      }))
    : []
})
</script>

<template>
  <div class="container arena-page">
    <PageHeader icon="shield" :title="t('typesPage.title')" />

    <TypeMatchups :mode="mode" @update:mode="setMode" />

    <CollapsibleCard class="guide-collapse" icon="menu_book" :title="t('typesPage.explainer.title')">
      <p class="guide-lead">{{ t('typesPage.explainer.lead') }}</p>
      <div class="guide-grid">
        <article v-for="section in explainerSections" :key="section.title" class="guide-item">
          <h3>{{ section.title }}</h3>
          <p>{{ section.body }}</p>
        </article>
      </div>
    </CollapsibleCard>

    <ToolInfoPanel section-key="types" />
  </div>
</template>

<style scoped>
.guide-collapse {
  margin-top: var(--space-6);
  margin-bottom: 0;
}

/* 教學卡片與工具說明面板連在一起時縮小間距 */
.guide-collapse + .tool-info {
  margin-top: var(--space-3);
}

.guide-lead {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.75;
  margin-bottom: 18px;
}

.guide-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.guide-item {
  padding: 18px;
  border-radius: var(--radius-md);
  background: var(--bg-glass);
  border: 1px solid var(--border);
}

.guide-item h3 {
  font-size: var(--fs-md);
  margin-bottom: 8px;
}

.guide-item p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.65;
}

@media (max-width: 768px) {
  .guide-grid {
    grid-template-columns: 1fr;
  }
}
</style>
