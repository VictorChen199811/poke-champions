<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { vgcMetaApi } from '../api/vgcMeta'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const route = useRoute()
const router = useRouter()

const loading = ref(true)
const tournaments = ref([])
const size = ref(18)
const totalPages = ref(0)
const totalElements = ref(0)
const CURRENT_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const FORMAT_OPTIONS = [...new Set(['M-A', 'M-B', 'M-C', CURRENT_FORMAT])]
const error = ref('')
/** 預設賽制沒有資料、自動改看其他賽制時，記下原本的賽制以便提示 */
const fallbackFrom = ref('')

// 賽制與頁碼都存在網址（?format=M-C&page=2，頁碼從 1 開始），返回或分享時能還原
const format = computed(() => {
  const q = String(route.query.format || '')
  return FORMAT_OPTIONS.includes(q) ? q : CURRENT_FORMAT
})
const page = computed(() => {
  const n = Number.parseInt(String(route.query.page || '1'), 10)
  return Number.isFinite(n) && n > 1 ? n - 1 : 0
})
const hasFormatInUrl = computed(() => FORMAT_OPTIONS.includes(String(route.query.format || '')))

const hasRows = computed(() => tournaments.value.length > 0)

function updateQuery(next) {
  const query = { ...route.query, ...next }
  if (!query.page || query.page === 1 || query.page === '1') delete query.page
  return router.replace({ query })
}

function onFormatChange(e) {
  fallbackFrom.value = ''
  // 換賽制時回到第 1 頁
  updateQuery({ format: e.target.value, page: undefined })
}

async function fetchPage(fmt, pg) {
  const { data } = await vgcMetaApi.listTournaments({ format: fmt, page: pg, size: size.value })
  return data
}

let reqId = 0
async function fetchTournaments() {
  const id = ++reqId
  loading.value = true
  error.value = ''
  try {
    let data = await fetchPage(format.value, page.value)
    if (id !== reqId) return
    // 網址沒指定賽制、而預設賽制還沒有賽事時，改看最近一個有資料的賽制，避免一進來就是空頁
    if (!hasFormatInUrl.value && page.value === 0 && !(data?.content?.length)) {
      for (const alt of [...FORMAT_OPTIONS].reverse()) {
        if (alt === format.value) continue
        const altData = await fetchPage(alt, 0)
        if (id !== reqId) return
        if (altData?.content?.length) {
          fallbackFrom.value = format.value
          await updateQuery({ format: alt, page: undefined })
          return
        }
      }
    }
    tournaments.value = Array.isArray(data?.content) ? data.content : []
    totalPages.value = Number(data?.totalPages || 0)
    totalElements.value = Number(data?.totalElements || 0)
  } catch {
    if (id !== reqId) return
    tournaments.value = []
    error.value = t('tournaments.list.loadError')
  } finally {
    if (id === reqId) loading.value = false
  }
}

function goPage(next) {
  if (next < 0 || next >= totalPages.value || next === page.value) return
  updateQuery({ page: next + 1 })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function formatDate(raw) {
  if (!raw) return '-'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString(locale.value)
}

function limitlessUrl(row) {
  return `https://play.limitlesstcg.com/tournament/${encodeURIComponent(row.tournamentId)}/standings`
}

watch([page, format], fetchTournaments, { immediate: true })
</script>

<template>
  <div class="container tournaments-page">
    <div class="page-header">
      <h1 class="page-title">
        <span class="material-symbols-rounded title-icon" aria-hidden="true">emoji_events</span>
        {{ t('tournaments.list.title') }}
      </h1>
      <div class="header-actions">
        <label class="format-field">
          <span>{{ t('tournaments.list.formatLabel') }}</span>
          <select :value="format" class="format-select" @change="onFormatChange">
            <option v-for="opt in FORMAT_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
          </select>
        </label>
      </div>
    </div>

    <p class="subtitle">{{ t('tournaments.list.subtitle') }}</p>

    <div v-if="loading" class="loading-state">
      <span class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="error" class="error-state">
      <span class="material-symbols-rounded" aria-hidden="true">error</span>
      <span>{{ error }}</span>
    </div>

    <div v-else-if="!hasRows" class="empty-state">
      <span class="material-symbols-rounded empty-icon" aria-hidden="true">event_busy</span>
      <p>{{ t('tournaments.list.emptyForFormat', { format }) }}</p>
      <p class="empty-hint">{{ t('tournaments.list.emptyHint') }}</p>
    </div>

    <template v-else>
      <p v-if="fallbackFrom" class="fallback-note" role="status">
        <span class="material-symbols-rounded" aria-hidden="true">info</span>
        {{ t('tournaments.list.fallbackNote', { from: fallbackFrom, to: format }) }}
      </p>
      <div class="meta-line">
        {{ t('tournaments.list.total', { count: totalElements }) }}
      </div>

      <div class="card-grid">
        <router-link
          v-for="row in tournaments"
          :key="row.tournamentId"
          :to="{ path: localePath('/tournaments/' + row.tournamentId), query: { format: row.format || format } }"
          class="tournament-card"
        >
          <div class="card-top">
            <div class="card-title-block">
              <span class="material-symbols-rounded trophy-icon" aria-hidden="true">emoji_events</span>
              <h3 class="card-title">{{ row.name || '-' }}</h3>
            </div>
            <a
              :href="limitlessUrl(row)"
              target="_blank"
              rel="noopener noreferrer"
              class="ext-link"
              :title="t('tournaments.list.viewOnLimitless')"
              @click.stop
            >
              <span class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
            </a>
          </div>

          <div class="card-tags">
            <span class="tag format-tag">
              <span class="material-symbols-rounded" aria-hidden="true">sell</span>
              {{ row.format || '-' }}
            </span>
            <span class="tag players-tag">
              <span class="material-symbols-rounded" aria-hidden="true">groups</span>
              {{ row.players ?? '-' }}
            </span>
          </div>

          <div class="card-meta">
            <span class="meta-item">
              <span class="material-symbols-rounded" aria-hidden="true">calendar_month</span>
              {{ formatDate(row.tournamentDate) }}
            </span>
          </div>
        </router-link>
      </div>

      <div v-if="totalPages > 1" class="pagination">
        <button class="page-btn" :disabled="page <= 0" :aria-label="t('tournaments.list.prevPage')" @click="goPage(page - 1)">
          <span class="material-symbols-rounded" aria-hidden="true">chevron_left</span>
        </button>
        <span class="page-info">{{ page + 1 }} / {{ totalPages }}</span>
        <button class="page-btn" :disabled="page >= totalPages - 1" :aria-label="t('tournaments.list.nextPage')" @click="goPage(page + 1)">
          <span class="material-symbols-rounded" aria-hidden="true">chevron_right</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.fallback-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: 0.875rem;
}
.empty-hint {
  color: var(--text-secondary);
  font-size: 0.875rem;
}
.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.page-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.title-icon { font-size: 28px; }

.subtitle {
  margin-bottom: 20px;
  color: var(--text-muted);
  font-size: 0.9rem;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.format-field {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.84rem;
  color: var(--text-secondary);
}

.format-select {
  padding: 7px 28px 7px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--bg-glass);
  color: var(--text-primary);
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
}

.meta-line {
  margin-bottom: 14px;
  font-size: 0.82rem;
  color: var(--text-muted);
}

/* ── card grid ── */
.card-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-bottom: 32px;
}

.tournament-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  text-decoration: none;
  color: inherit;
  transition: all 0.2s ease;
}

.tournament-card:hover {
  border-color: var(--accent-glow);
  background: var(--bg-card-hover);
  transform: translateY(-2px);
  box-shadow: var(--shadow);
}

.card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.card-title-block {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.trophy-icon {
  font-size: 22px;
  color: var(--accent-text);
  flex-shrink: 0;
}

.card-title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.ext-link {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-xs);
  color: var(--text-muted);
  transition: all 0.2s;
}

.ext-link:hover {
  color: var(--accent-text);
  background: var(--accent-soft);
}

.ext-link .material-symbols-rounded { font-size: 17px; }

.card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  font-size: 0.7rem;
  font-weight: 700;
  border-radius: var(--radius-xs);
  background: var(--bg-glass);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

.tag .material-symbols-rounded { font-size: 13px; }

.card-meta {
  display: flex;
  gap: 14px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 0.76rem;
  color: var(--text-muted);
}

.meta-item .material-symbols-rounded { font-size: 14px; }

/* ── states ── */
.loading-state,
.empty-state,
.error-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 72px 0;
  color: var(--text-muted);
}

.empty-state { flex-direction: column; }
.empty-icon { font-size: 48px; }

/* ── pagination ── */
.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 20px 0;
}

.page-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s;
}

.page-btn:hover:not(:disabled) {
  background: var(--accent-soft);
  color: var(--accent-text);
  border-color: var(--accent-glow);
}

.page-btn:disabled { opacity: 0.3; cursor: not-allowed; }

.page-info {
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* ── responsive ── */
@media (max-width: 1024px) {
  .card-grid { grid-template-columns: repeat(2, 1fr); }
}

@media (max-width: 640px) {
  .card-grid { grid-template-columns: 1fr; }
  .page-header { flex-direction: column; align-items: flex-start; }
}
</style>
