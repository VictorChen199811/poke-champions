<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t, tm, rt } = useI18n()

const lastUpdated = '2026-05-11'
const sections = computed(() => {
  const rows = tm('terms.sections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        icon: section.icon,
        body: Array.isArray(section.body) ? section.body.map((p) => rt(p)) : [],
      }))
    : []
})
</script>

<template>
  <div class="terms-page container">
    <section class="hero-section">
      <div class="hero-badge">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">contract</span>
      </div>
      <h1>{{ t('terms.title') }}</h1>
      <p class="hero-subtitle">{{ t('terms.lastUpdated', { date: lastUpdated }) }}</p>
    </section>

    <section class="terms-card">
      <article v-for="section in sections" :key="section.title" class="terms-section">
        <h2>
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ section.icon }}</span>
          {{ section.title }}
        </h2>
        <p v-for="paragraph in section.body" :key="paragraph">{{ paragraph }}</p>
      </article>
    </section>
  </div>
</template>

<style scoped>
.terms-page {
  max-width: 840px;
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.hero-section {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.hero-badge {
  width: 64px;
  height: 64px;
  border-radius: var(--radius-xl);
  background: var(--accent-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}

.hero-badge .material-symbols-rounded {
  font-size: 32px;
  color: var(--accent-text);
}

.hero-section h1 {
  font-size: var(--fs-2xl);
  font-weight: 800;
  letter-spacing: -0.03em;
}

.hero-subtitle {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.terms-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  padding: 36px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.terms-section h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 10px;
}

.terms-section h2 .material-symbols-rounded {
  font-size: 22px;
  color: var(--accent-text);
}

.terms-section p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.8;
}

.terms-section p + p {
  margin-top: 8px;
}

@media (max-width: 768px) {
  .terms-card {
    padding: 24px;
  }

  .hero-section h1 {
    font-size: var(--fs-2xl);
  }
}
</style>
