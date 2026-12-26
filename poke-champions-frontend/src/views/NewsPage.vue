<script setup>
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { fetchOfficialNews, newsSourceHref as sourceHref } from '../api/officialNews'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const loading = ref(false)
const error = ref('')
const items = ref([])
const category = ref('')
const visibleNews = computed(() => category.value
  ? items.value.filter(item => categoryKey(item.category) === category.value)
  : items.value)

const localeMap = { 'zh-TW': 'tc', en: 'en', ja: 'ja' }
const remoteLocale = computed(() => localeMap[locale.value] || 'en')

async function load() {
  category.value = ''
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
  <div class="news-page container arena-page">
    <PageHeader icon="feed" :title="t('newsPage.title')" />

    <AsyncState v-if="loading" />
    <AsyncState v-else-if="error" state="error" :message="error" />

    <section v-else class="news-list">
      <section class="summary-card arena-strip">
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
          <div class="category-chips" role="group" :aria-label="t('newsPage.categoryBreakdown')">
            <button type="button" class="chip" :aria-pressed="!category" @click="category = ''">
              {{ t('common.allCategories') }}
            </button>
            <button v-for="row in categoryBreakdown" :key="row.name" type="button" class="chip"
              :aria-pressed="category === categoryKey(row.name)" @click="category = categoryKey(row.name)">
              {{ row.name }} · {{ row.count }}
            </button>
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

      <article v-for="item in visibleNews" :key="item.id || item.sourceUrl" class="news-card">
        <div class="news-head">
          <span class="news-date">{{ formatDate(item) }}</span>
          <span class="news-category">{{ normalizeCategory(item.category) }}</span>
        </div>
        <h2>{{ item.title }}</h2>
        <!-- 官方來源沒有內文摘要時，後端會把分類名稱填進 summary；與分類相同就不重複顯示 -->
        <p v-if="item.summary && item.summary !== item.category">{{ item.summary }}</p>
        <a :href="sourceHref(item)" target="_blank" rel="noopener noreferrer" class="news-link">
          {{ t('newsPage.readSource') }}
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
        </a>
      </article>

      <AsyncState v-if="items.length === 0" state="empty" :message="t('newsPage.empty')" />
    </section>
  </div>
</template>

<style scoped>
.news-page {
  max-width: 980px;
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
  font-size: var(--fs-md);
  margin-bottom: 14px;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.summary-item {
  border-left: 2px solid var(--border-light);
  padding: 2px 12px;
}

.summary-label {
  color: var(--text-muted);
  font-size: var(--fs-xs);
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
  background: var(--arena-surface);
  min-height: 40px;
  font-weight: 700;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 4px 10px;
  font-size: var(--fs-xs);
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
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

.news-category {
  font-size: var(--fs-xs);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 2px 10px;
  color: var(--text-secondary);
}

.news-card h2 {
  font-size: var(--fs-md);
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

.chip[aria-pressed=true] { background: var(--accent-strong); color: white; }
.chip:hover { border-color: var(--accent-text); }
.summary-item:not(:last-child) .summary-value { font: italic 900 30px/1.1 var(--arena-numbers); }
.news-link { min-height: 44px; }
.quick-link-row a { display: inline-flex; align-items: center; min-height: 40px; font-size: var(--fs-sm); }
.news-list .news-card { gap: 6px; padding: 14px 18px; }
@media(min-width: 769px) {
  .news-list .news-card { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px 20px; }
  .news-card .news-head { justify-content: start; }
  .news-card h2, .news-card p { grid-column: 1; }
  .news-card .news-link { grid-column: 2; grid-row: 1 / 3; }
}
@media(max-width: 640px) {
  .summary-card { padding: 12px; }
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary-item { padding-inline: 6px; }
  .category-chips { flex-wrap: nowrap; overflow-x: auto; padding: 3px; }
  .category-chips .chip { flex: none; min-height: 44px; }
  .quick-link-row { margin-top: 0; gap: 0 12px; }
}
</style>
