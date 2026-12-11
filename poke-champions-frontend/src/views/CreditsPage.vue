<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'

const { t, tm, rt } = useI18n()
const { localePath } = useLocalePath()

function strArray(key) {
  const rows = tm(key)
  return Array.isArray(rows) ? rows.map((r) => rt(r)) : []
}

const trademarkParas = computed(() => strArray('credits.trademark.body'))

const sources = computed(() => {
  const rows = tm('credits.sources.items')
  return Array.isArray(rows)
    ? rows.map((s) => ({
        name: rt(s.name),
        desc: rt(s.desc),
        url: s.url ? rt(s.url) : '',
        license: s.license ? rt(s.license) : '',
      }))
    : []
})

const editorialParas = computed(() => strArray('credits.editorial.body'))
const reportParas = computed(() => strArray('credits.report.body'))
</script>

<template>
  <div class="credits-page container">
    <section class="hero-section">
      <div class="hero-badge">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">copyright</span>
      </div>
      <h1>{{ t('credits.title') }}</h1>
      <p class="hero-subtitle">{{ t('credits.subtitle') }}</p>
    </section>

    <section class="credits-section">
      <h2>
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">verified</span>
        {{ t('credits.trademark.title') }}
      </h2>
      <div class="credits-card">
        <p v-for="p in trademarkParas" :key="p">{{ p }}</p>
      </div>
    </section>

    <section class="credits-section">
      <h2>
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">database</span>
        {{ t('credits.sources.title') }}
      </h2>
      <div class="source-list">
        <article v-for="s in sources" :key="s.name" class="credits-card source-card">
          <h3>{{ s.name }}</h3>
          <p>{{ s.desc }}</p>
          <p v-if="s.license" class="source-license">{{ s.license }}</p>
          <a v-if="s.url" :href="s.url" target="_blank" rel="noopener noreferrer" class="source-link">
            {{ s.url }}
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
          </a>
        </article>
      </div>
    </section>

    <section class="credits-section">
      <h2>
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">edit_note</span>
        {{ t('credits.editorial.title') }}
      </h2>
      <div class="credits-card">
        <p v-for="p in editorialParas" :key="p">{{ p }}</p>
      </div>
    </section>

    <section class="credits-section">
      <h2>
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">contact_support</span>
        {{ t('credits.report.title') }}
      </h2>
      <div class="credits-card">
        <p v-for="p in reportParas" :key="p">{{ p }}</p>
        <div class="report-links">
          <a href="mailto:lujiang.scout@gmail.com" class="report-link">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">mail</span>
            lujiang.scout@gmail.com
          </a>
          <a
            href="https://github.com/VictorChen199811/poke-champions"
            target="_blank"
            rel="noopener noreferrer"
            class="report-link"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">code</span>
            GitHub
          </a>
          <router-link :to="localePath('/about')" class="report-link">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">person</span>
            {{ t('credits.report.aboutLink') }}
          </router-link>
        </div>
      </div>
    </section>

    <p class="credits-disclaimer">{{ t('credits.disclaimer') }}</p>
  </div>
</template>

<style scoped>
.credits-page {
  max-width: 800px;
  display: flex;
  flex-direction: column;
  gap: 36px;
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
  font-size: var(--fs-md);
  max-width: 560px;
}

.credits-section h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 16px;
}

.credits-section h2 .material-symbols-rounded {
  font-size: 24px;
  color: var(--accent-text);
}

.credits-card {
  padding: 24px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.credits-card p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.8;
}

.credits-card p + p {
  margin-top: 10px;
}

.source-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.source-card h3 {
  font-size: var(--fs-md);
  font-weight: 700;
  margin-bottom: 8px;
}

.source-license {
  margin-top: 8px;
  font-size: var(--fs-sm) !important;
  color: var(--text-muted) !important;
}

.source-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  font-size: var(--fs-sm);
  color: var(--accent-text);
  word-break: break-all;
}

.source-link .material-symbols-rounded {
  font-size: 16px;
}

.report-links {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
}

.report-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--text-secondary);
  padding: 8px 16px;
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease, opacity 0.2s ease;
}

.report-link:hover {
  color: var(--accent-text);
  border-color: var(--accent);
}

.report-link .material-symbols-rounded {
  font-size: 18px;
}

.credits-disclaimer {
  text-align: center;
  font-size: var(--fs-sm);
  color: var(--text-muted);
  line-height: 1.7;
}
</style>
