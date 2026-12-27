<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import PageHeader from './PageHeader.vue'

const props = defineProps({ icon: String, title: String, date: String, dateKey: String })
const { t, locale } = useI18n()
const dateLabel = computed(() => new Intl.DateTimeFormat(locale.value, {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(props.date)))
</script>

<template>
  <div class="container arena-page">
    <PageHeader :icon="icon" :title="title" :desc="t(dateKey, { date: dateLabel })" />
    <section class="policy-card"><slot /></section>
  </div>
</template>

<style scoped>
.policy-card :deep(.contact-link) {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  text-decoration: underline;
}
.policy-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  padding: 36px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.policy-card :deep(article h2) {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 10px;
}

.policy-card :deep(article h2 .material-symbols-rounded) {
  font-size: 22px;
  color: var(--accent-text);
}

.policy-card :deep(article p) {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.7;
  margin-bottom: 8px;
}

.policy-card :deep(article p:last-child) {
  margin-bottom: 0;
}

.policy-card :deep(article ul) {
  margin: 8px 0 0 20px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.8;
}

.policy-card :deep(article a) {
  color: var(--accent-text);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.policy-card :deep(article a:hover) {
  color: var(--accent-hover);
}

@media (max-width: 768px) {
  .policy-card {
    padding: 24px;
  }
}
</style>
