<script setup>
import BasePager from '../components/ui/BasePager.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'

const { t } = useI18n()
const { localePath } = useLocalePath()
const route = useRoute()
const router = useRouter()

const teams = ref([])
const loading = ref(true)
const loadError = ref(false)
const totalPages = ref(0)
const totalElements = ref(0)
const PAGE_SIZE = 12
const formats = { all:'apps', singles:'person', doubles:'group' }
const format = computed(() => ['singles', 'doubles'].includes(route.query.format) ? route.query.format : 'all')
const SORTS = ['latest', 'popular']

// 排序與頁碼存在網址（?sort=popular&page=2，頁碼從 1 開始），從隊伍詳細頁返回時能回到原本位置
const sort = computed(() => (SORTS.includes(String(route.query.sort)) ? String(route.query.sort) : 'latest'))
const page = computed(() => {
  const n = Number.parseInt(String(route.query.page || '1'), 10)
  return Number.isFinite(n) && n > 1 ? n - 1 : 0
})

function updateQuery(next) {
  const query = { ...route.query, ...next }
  if (query.format === 'all') delete query.format
  if (query.sort === 'latest') delete query.sort
  if (!query.page || Number(query.page) <= 1) delete query.page
  router.replace({ query })
}

let reqId = 0
async function fetchTeams() {
  const id = ++reqId
  loading.value = true
  loadError.value = false
  try {
    const { data } = await teamShareApi.list(sort.value, page.value, PAGE_SIZE, format.value)
    if (id !== reqId) return
    if (page.value >= data.totalPages && page.value > 0) {
      updateQuery({ page: Math.max(1, data.totalPages) })
      return
    }
    teams.value = data.content
    totalPages.value = data.totalPages
    totalElements.value = data.totalElements
  } catch (err) {
    if (id !== reqId) return
    console.error('Failed to fetch teams', err)
    // 失敗時不要顯示成「目前沒有隊伍」
    teams.value = []
    loadError.value = true
  } finally {
    if (id === reqId) loading.value = false
  }
}

function changeSort(s) {
  updateQuery({ sort: s, page: undefined })
}

function goPage(p) {
  if (p < 0 || p >= totalPages.value) return
  updateQuery({ page: p + 1 })
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function previewSprites(team) {
  const ids = team.previewPokemonIds || []
  return ids.slice(0, 6)
}

function battleFormatLabel(team) {
  return team.battleFormat === 'doubles'
    ? t('teamShare.listPage.tagDoubles')
    : t('teamShare.listPage.tagSingles')
}

watch([sort, page, format], fetchTeams, { immediate: true })
</script>

<template>
  <div class="container arena-page team-list-page">
    <PageHeader icon="explore" :title="t('teamShare.listPage.title')">
      <template #actions>
        <div class="page-header-actions">
          <BaseButton variant="primary" icon="construction" :to="localePath('/team-builder')">
            {{ t('teamShare.listPage.goToTeamBuilder') }}
          </BaseButton>
          <div class="sort-tabs">
            <button
              :class="['sort-tab', { active: sort === 'latest' }]"
              @click="changeSort('latest')"
            >
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">schedule</span>
              {{ t('teamShare.listPage.sortLatest') }}
            </button>
            <button
              :class="['sort-tab', { active: sort === 'popular' }]"
              @click="changeSort('popular')"
            >
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">trending_up</span>
              {{ t('teamShare.listPage.sortPopular') }}
            </button>
          </div>
        </div>
      </template>
    </PageHeader>

    <div class="format-bar" role="group" :aria-label="t('teamShare.battleFormat.label')">
      <button v-for="(icon, key) in formats" :key="key" type="button" :aria-pressed="format === key"
        @click="updateQuery({ format:key, page:undefined })">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ icon }}</span>
        {{ key === 'all' ? t('teamShare.listPage.all') : t('teamShare.battleFormat.' + key) }}
      </button>
      <span v-if="!loading && !loadError" class="team-count" role="status">{{ t('common.resultCount', { count:totalElements }) }}</span>
    </div>

    <!-- 載入中 -->
    <AsyncState v-if="loading" />

    <!-- 空狀態 -->
    <AsyncState v-else-if="loadError" state="error" icon="cloud_off" :message="t('teamShare.listPage.loadError')">
      <BaseButton icon="refresh" @click="fetchTeams">{{ t('teamShare.listPage.retry') }}</BaseButton>
    </AsyncState>

    <AsyncState v-else-if="teams.length === 0" state="empty" icon="group_off" :message="t('teamShare.listPage.noTeams')">
      <BaseButton v-if="format !== 'all'" @click="updateQuery({ format:'all', page:undefined })">{{ t('log.allFormats') }}</BaseButton>
    </AsyncState>

    <!-- 隊伍卡片 -->
    <template v-else>
      <div class="teams-grid">
        <router-link
          v-for="team in teams"
          :key="team.shareCode"
          :to="{ path:localePath('/teams/' + team.shareCode), query:{ format:route.query.format, sort:route.query.sort, page:route.query.page } }"
          class="team-card"
        >
          <div class="team-card-header">
            <div class="team-card-title-block">
              <h3 class="team-card-title">{{ team.title }}</h3>
              <span class="bf-tag">{{ battleFormatLabel(team) }}</span>
            </div>
            <span v-if="team.ownerDisplayName" class="team-card-owner">{{ team.ownerDisplayName }}</span>
          </div>
          <p v-if="team.description" class="team-card-desc">{{ team.description }}</p>
          <div class="team-card-sprites party-line">
            <img
              v-for="(poke, idx) in previewSprites(team)"
              :key="idx"
              :src="typeof poke === 'object' ? getPokemonImageUrl(poke) : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${poke}.png`"
              class="team-sprite"
              alt=""
              loading="lazy"
            />
          </div>
          <div class="team-card-meta">
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">visibility</span>
              {{ team.viewCount }}
            </span>
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">schedule</span>
              {{ new Date(team.createdAt).toLocaleDateString() }}
            </span>
          </div>
        </router-link>
      </div>

      <BasePager :page="page" :total-pages="totalPages" @change="goPage" />
    </template>
  </div>
</template>

<style scoped>
.format-bar {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 6px;
  margin-bottom: 18px; border: 1px solid var(--border); border-radius: var(--radius-md);
  background: linear-gradient(105deg,var(--arena-base) 45%,transparent),var(--arena-dots),var(--arena-base);
}
.format-bar button {
  display: inline-flex; gap: 6px; align-items: center; justify-content: center; min-height: 44px;
  padding: 8px 20px; color: var(--text-secondary); border-radius: var(--radius-sm);
  background: var(--arena-surface); font-size: var(--fs-sm); font-weight: 750;
}
.format-bar button[aria-pressed=true] { color: white; background: var(--accent-strong) }
.format-bar .material-symbols-rounded { font-size: 19px }
.team-count { margin-inline: auto 12px; color: var(--text-secondary); font-weight: 700; font-size: var(--fs-sm) }
@media(max-width:580px) {
  .format-bar button { flex: 1; padding-inline: 5px }
  .team-count { flex-basis: 100%; text-align: right; margin: 0 5px 0 0 }
}
@media(max-width:365px) { .format-bar .material-symbols-rounded { display: none } }

.page-header-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.sort-tabs {
  display: flex;
  gap: 4px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 3px;
}

.sort-tab {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 16px;
  border: none;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.sort-tab .material-symbols-rounded { font-size: 16px; }

.sort-tab:hover { color: var(--text-primary); }

.sort-tab.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.teams-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-bottom: 32px;
}

.team-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 16px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
  text-decoration: none;
  color: inherit;
}

.team-card:hover {
  border-color: var(--accent-glow);
  background: var(--bg-card-hover);
  transform: translateY(-2px);
  box-shadow: var(--shadow);
}

.team-card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.team-card-title-block {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.team-card-title {
  font-size: var(--fs-md);
  font-weight: 700;
  line-height: 1.3;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.bf-tag {
  flex-shrink: 0;
  font-size: var(--fs-2xs);
  font-weight: 700;
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  background: var(--bg-glass);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

.team-card-owner {
  flex-shrink: 0;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--text-muted);
}

.team-card-desc {
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.team-card-sprites {
  margin-top: auto;
}

.team-sprite {
  image-rendering: pixelated;
  border-radius: var(--radius-xs);
}

.team-card-meta {
  display: flex;
  gap: 14px;
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.meta-item .material-symbols-rounded { font-size: 14px; }

@media (max-width: 1024px) {
  .teams-grid { grid-template-columns: repeat(2, 1fr); }
}

@media (max-width: 640px) {
  .teams-grid { grid-template-columns: 1fr; }
}

.team-card .team-card-title { font-weight: 800; }
.team-card .team-card-owner { max-width: 34%; overflow-wrap: anywhere; }
.sort-tab { min-height: 40px; }
@media (max-width: 640px) {
  .team-list-page :deep(.ph-actions), .page-header-actions, .sort-tabs { width: 100%; }
  .sort-tab { flex: 1; min-height: 44px; justify-content: center; }
}
</style>
