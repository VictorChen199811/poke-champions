<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { fetchOfficialNews } from '../api/officialNews'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const loading = ref(false)
const error = ref('')
const items = ref([])

const localeMap = { 'zh-TW': 'tc', en: 'en', ja: 'ja' }
const remoteLocale = computed(() => localeMap[locale.value] || 'en')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await fetchOfficialNews(remoteLocale.value, 50)
    items.value = Array.isArray(data?.items) ? data.items : []
  } catch (e) {
    error.value = t('newsPage.loadError')
  } finally {
    loading.value = false
  }
}

function formatDate(item) {
  const raw = itemTimestamp(item)
  if (!raw) return t('newsPage.unknownDate')
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return d.toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}

function sourceHref(item) {
  const raw = String(item?.sourceUrl || '').trim()
  if (!raw) return ''
  return raw.replace(
    /^https:\/\/www\.pokemonchampions\.jp\/([a-z-]+)\/news\/page\/(.+)$/i,
    'https://champions-news.pokemon-home.com/$1/page/$2',
  )
}

function itemTimestamp(item) {
  return item?.publishedAt || item?.publishedAtText || item?.fetchedAt || null
}

function normalizeCategory(category) {
  const value = String(category || '').trim()
  return value || t('newsPage.uncategorized')
}

function categoryKey(category) {
  return normalizeCategory(category).toLowerCase()
}

const categoryBreakdown = computed(() => {
  const counts = new Map()
  for (const item of items.value) {
    const key = categoryKey(item?.category)
    const entry = counts.get(key) || { name: normalizeCategory(item?.category), count: 0 }
    entry.count += 1
    counts.set(key, entry)
  }
  return Array.from(counts.values()).sort((a, b) => b.count - a.count)
})

const recent7dCount = computed(() => {
  const now = Date.now()
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
  return items.value.filter((item) => {
    const raw = itemTimestamp(item)
    if (!raw) return false
    const ts = new Date(raw).getTime()
    if (Number.isNaN(ts)) return false
    return now - ts <= sevenDaysMs
  }).length
})

const latestDateLabel = computed(() => {
  let latestTs = null
  for (const item of items.value) {
    const raw = itemTimestamp(item)
    if (!raw) continue
    const ts = new Date(raw).getTime()
    if (Number.isNaN(ts)) continue
    if (latestTs == null || ts > latestTs) {
      latestTs = ts
    }
  }
  if (latestTs == null) return t('newsPage.unknownDate')
  return new Date(latestTs).toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
})

onMounted(load)
watch(locale, load)
</script>

<template>
  <div class="news-page container">
    <header class="page-header">
      <h1 class="page-title">
        <span class="material-symbols-rounded title-icon" aria-hidden="true">feed</span>
        {{ t('newsPage.title') }}
      </h1>
      <p class="page-desc">{{ t('newsPage.subtitle') }}</p>
    </header>

    <div v-if="loading" class="loading">{{ t('common.loading') }}</div>
    <p v-else-if="error" class="error-msg">{{ error }}</p>

    <section v-else class="news-list">
      <section class="summary-card">
        <h2>{{ t('newsPage.summaryTitle') }}</h2>
        <div class="summary-grid">
          <article class="summary-item">
            <p class="summary-label">{{ t('newsPage.kpiTotal') }}</p>
            <p class="summary-value">{{ items.length }}</p>
          </article>
          <article class="summary-item">
            <p class="summary-label">{{ t('newsPage.kpiRecent7d') }}</p>
            <p class="summary-value">{{ recent7dCount }}</p>
          </article>
          <article class="summary-item">
            <p class="summary-label">{{ t('newsPage.kpiCategories') }}</p>
            <p class="summary-value">{{ categoryBreakdown.length }}</p>
          </article>
          <article class="summary-item">
            <p class="summary-label">{{ t('newsPage.kpiLastUpdate') }}</p>
            <p class="summary-value">{{ latestDateLabel }}</p>
          </article>
        </div>

        <div class="category-list" v-if="categoryBreakdown.length">
          <span class="summary-label">{{ t('newsPage.categoryBreakdown') }}</span>
          <div class="category-chips">
            <span v-for="row in categoryBreakdown.slice(0, 6)" :key="row.name" class="chip">
              {{ row.name }} · {{ row.count }}
            </span>
          </div>
        </div>

        <div class="quick-links">
          <span class="summary-label">{{ t('newsPage.quickActions') }}</span>
          <div class="quick-link-row">
            <router-link :to="localePath('/meta-trends')">{{ t('newsPage.goMetaTrends') }}</router-link>
            <router-link :to="localePath('/team-builder')">{{ t('newsPage.goTeamBuilder') }}</router-link>
            <router-link :to="localePath('/tournaments')">{{ t('newsPage.goTournaments') }}</router-link>
          </div>
        </div>
      </section>

      <article v-for="item in items" :key="item.id || item.sourceUrl" class="news-card">
        <div class="news-head">
          <span class="news-date">{{ formatDate(item) }}</span>
          <span class="news-category">{{ normalizeCategory(item.category) }}</span>
        </div>
        <h2>{{ item.title }}</h2>
        <p v-if="item.summary">{{ item.summary }}</p>
        <a :href="sourceHref(item)" target="_blank" rel="noopener noreferrer" class="news-link">
          {{ t('newsPage.readSource') }}
          <span class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
        </a>
      </article>

      <p v-if="items.length === 0" class="empty">{{ t('newsPage.empty') }}</p>
    </section>
  </div>
</template>

<style scoped>
.news-page {
  max-width: 980px;
}

.page-header {
  margin-bottom: 24px;
}

.page-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 1.7rem;
  margin-bottom: 8px;
}

.title-icon {
  color: var(--accent-text);
}

.page-desc {
  color: var(--text-muted);
}

.news-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.summary-card {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  padding: 20px;
}

.summary-card h2 {
  font-size: 1.05rem;
  margin-bottom: 14px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.summary-item {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
}

.summary-label {
  color: var(--text-muted);
  font-size: 0.78rem;
}

.summary-value {
  margin-top: 4px;
  font-weight: 700;
}

.category-list {
  margin-bottom: 12px;
}

.category-chips {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chip {
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 0.76rem;
  color: var(--text-secondary);
}

.quick-link-row {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.quick-link-row a {
  color: var(--accent-text);
  font-weight: 600;
}

.news-card {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.news-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.news-date {
  font-size: 0.8rem;
  color: var(--text-muted);
}

.news-category {
  font-size: 0.74rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 2px 10px;
  color: var(--text-secondary);
}

.news-card h2 {
  font-size: 1.04rem;
}

.news-card p {
  color: var(--text-secondary);
  line-height: 1.7;
}

.news-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--accent-text);
  font-weight: 600;
  width: fit-content;
}

.news-link .material-symbols-rounded {
  font-size: 16px;
}

.empty {
  text-align: center;
  color: var(--text-muted);
  padding: 24px;
}
</style>
