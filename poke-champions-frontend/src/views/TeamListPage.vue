<script setup>
import { useTeamStore } from '../composables/useTeamStore'
import { useBattlePreference } from '../composables/useBattlePreference'
import { useTeamLibrary } from '../composables/useTeamLibrary'
import TeamLibraryPanel from '../components/TeamLibraryPanel.vue'
import TeamLibraryActions from '../components/TeamLibraryActions.vue'
import TeamExplorerFilters from '../components/TeamExplorerFilters.vue'
import { teamFilters, teamListQuery, tacticIcons } from '../utils/teamExplorer'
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

const { t, locale } = useI18n()
const { teamMembers } = useTeamStore()
const { teamFormat } = useBattlePreference()
const { localePath } = useLocalePath()
const route = useRoute()
const router = useRouter()

const panel = ref(null)
const showSavedSearch = ref(false)
const { folders, codesFor, ready, uid, busy:loadingAccount } = useTeamLibrary()
const group = computed(() => {
  const key = route.query.saved
  if (!key) return ''
  return key === 'none' || folders.value.some(f => f.id === key) ? key : 'all'
})
const codes = computed(() => group.value && ready.value ? codesFor(group.value) : [])
const unavailable = ref([])
const teams = ref([])
const loading = ref(true)
const loadError = ref(false)
const totalPages = ref(0)
const totalElements = ref(0)
const PAGE_SIZE = 12
const filters = computed(() => teamFilters(route.query))
const selected = computed(() => new Set(filters.value.pokemon.split(',')))
const listQuery = computed(() => teamListQuery(route.query))
const format = computed(() => ['singles', 'doubles'].includes(route.query.format) ? route.query.format : 'all')
const filtered = computed(() => format.value !== 'all' || Object.values(filters.value).some(Boolean))
const SORTS = ['latest', 'popular']

// 排序與頁碼存在網址（?sort=popular&page=2，頁碼從 1 開始），從隊伍詳細頁返回時能回到原本位置
const sort = computed(() => (SORTS.includes(String(route.query.sort)) ? String(route.query.sort) : 'latest'))
const page = computed(() => {
  const n = Number.parseInt(String(route.query.page || '1'), 10)
  return Number.isFinite(n) && n > 1 ? n - 1 : 0
})

function updateQuery(next) {
  const query = { ...route.query, ...next }
  if (!query.saved) delete query.saved
  if (query.format === 'all') delete query.format
  if (query.sort === 'latest') delete query.sort
  if (!query.page || Number(query.page) <= 1) delete query.page
  for (const k of ['q','pokemon','tactic']) if (!query[k]) delete query[k]
  router.replace({ query })
}

let reqId = 0
async function fetchTeams() {
  const id = ++reqId
  loading.value = true
  loadError.value = false
  unavailable.value = []
  try {
    if (group.value && !codes.value.length) {
      teams.value = []
      totalElements.value = totalPages.value = 0
      if (ready.value && page.value) updateQuery({ page:undefined })
      return
    }
    const { data } = group.value
      ? await teamShareApi.selection(codes.value, {
        sort:sort.value, page:page.value, size:PAGE_SIZE, format:format.value, ...filters.value,
      })
      : await teamShareApi.list(sort.value, page.value, PAGE_SIZE, format.value, filters.value)
    if (id !== reqId) return
    if (page.value >= data.totalPages && page.value > 0) {
      updateQuery({ page: Math.max(1, data.totalPages) })
      return
    }
    unavailable.value = data.unavailable || []
    teams.value = data.content
    totalPages.value = data.totalPages
    totalElements.value = data.totalElements
  } catch (err) {
    if (id !== reqId) return
    console.error('Failed to fetch teams', err.response?.status)
    // 失敗時不要顯示成「目前沒有隊伍」
    teams.value = []
    loadError.value = true
  } finally {
    if (id === reqId) loading.value = false
  }
}

function switchGroup(value) {
  updateQuery({ saved:value, page:undefined })
  window.scrollTo({ top:0, behavior:'instant' })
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
  return Array.isArray(team.previewPokemonIds) ? team.previewPokemonIds.filter(Boolean).slice(0, 6) : []
}

function battleFormatLabel(team) {
  return team.battleFormat === 'doubles'
    ? t('teamShare.listPage.tagDoubles')
    : t('teamShare.listPage.tagSingles')
}

// A session switch must immediately invalidate the previous collection, including pending responses.
watch([sort, page, format, group, () => JSON.stringify(filters.value),
  () => group.value ? JSON.stringify([uid.value,ready.value,codes.value]) : ''],
  fetchTeams, { immediate:true })
watch(group, value => {
  if (value && value !== route.query.saved && ready.value) updateQuery({ saved:value, page:undefined })
})

</script>

<template>
  <div class="container arena-page team-list-page">
    <PageHeader icon="explore" :title="t('teamShare.listPage.title')">
      <template #actions>
        <div class="page-header-actions">
          <BaseButton v-if="teamMembers.some(m => m.pokemon)" class="checkup-link" icon="health_and_safety"
            :to="{path:localePath('/team-builder'), query:{checkup:format === 'all' ? teamFormat : format}}">
            {{ t('checkup.title') }}
          </BaseButton>
          <BaseButton variant="primary" icon="construction" :to="localePath('/team-builder')">
            {{ t('teamShare.listPage.goToTeamBuilder') }}
          </BaseButton>
        </div>
      </template>
    </PageHeader>

    <TeamLibraryPanel ref="panel" :group="group" :unavailable="unavailable"
      @group="switchGroup" @reload="fetchTeams" />
    <button v-if="group && !filtered && codes.length" type="button" class="saved-search"
      :aria-expanded="showSavedSearch" @click="showSavedSearch=!showSavedSearch">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">manage_search</span>
      {{ t('library.search') }}
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ showSavedSearch ? 'expand_less' : 'expand_more' }}</span>
    </button>
    <TeamExplorerFilters v-if="!group || filtered || (codes.length && showSavedSearch)" :format="format" :filters="filters"
      @change="updateQuery({ ...$event, page:undefined })" />
    <div v-if="!group || ready" class="results-toolbar">
      <span class="team-count" role="status">{{ loading ? t('common.loading') : loadError ? '' : t('common.resultCount', { count:totalElements }) }}</span>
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

    <!-- 載入中 -->
    <AsyncState v-if="loading" />
    <AsyncState v-else-if="group && !ready" compact state="empty" icon="cloud_off" :message="t(loadingAccount ? 'log.syncing' : 'library.wait')" />

    <!-- 空狀態 -->
    <AsyncState v-else-if="loadError" state="error" icon="cloud_off" :message="t('teamShare.listPage.loadError')">
      <BaseButton icon="refresh" @click="fetchTeams">{{ t('teamShare.listPage.retry') }}</BaseButton>
    </AsyncState>

    <AsyncState v-else-if="teams.length === 0" state="empty" icon="group_off" :message="t(group && !codes.length ? 'library.empty' : filtered ? 'explore.noMatch' : 'teamShare.listPage.noTeams')">
      <BaseButton v-if="group && !codes.length" @click="updateQuery({saved:'',page:undefined})">{{ t('library.browse') }}</BaseButton>
      <BaseButton v-else-if="filtered" @click="updateQuery({ format:'all', page:undefined, q:'', pokemon:'', tactic:'' })">{{ t('explore.reset') }}</BaseButton>
    </AsyncState>

    <!-- 隊伍卡片 -->
    <template v-else>
      <div class="teams-grid">
        <article v-for="team in teams" :key="team.shareCode" class="team-card">
          <router-link
            :to="{ path:localePath('/teams/' + team.shareCode), query:listQuery }"
            class="card-link"
          >
            <div class="team-card-header">
              <div class="team-card-title-block">
                <h3 class="team-card-title">{{ team.title }}</h3>
                <div class="team-tags">
                  <span class="bf-tag">{{ battleFormatLabel(team) }}</span>
                  <span v-for="key in team.tactics" :key="key" class="tactic-tag" :class="{ matched:key === filters.tactic }" :title="t('explore.cues.' + key)">
                    <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ tacticIcons[key] }}</span>
                    {{ t('explore.types.' + key) }}
                  </span>
                </div>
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
                :alt="poke?.apiName || ''"
                :class="{ 'matched-mon':poke?.apiName && selected.has(poke.apiName) }"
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
                {{ new Date(team.createdAt).toLocaleDateString(locale) }}
              </span>
            </div>
          </router-link>
          <TeamLibraryActions :team="team" @assign="panel.assign($event)" @compare="panel.openCompare()" />
        </article>
      </div>

      <BasePager :page="page" :total-pages="totalPages" @change="goPage" />
    </template>
  </div>
</template>

<style scoped>
.saved-search {
  background:var(--arena-surface); border:1px solid var(--border); border-radius:var(--radius-sm);
  font:inherit; font-size:var(--fs-sm); font-weight:700; color:var(--text-primary);
  width:100%; min-height:44px; display:flex; align-items:center; padding:0 12px; gap:8px; margin-bottom:8px;
}
.saved-search span:last-child { margin-left:auto }
.saved-search span:first-child { color:var(--accent-text) }
.results-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:14px 0 }
.team-count { color:var(--text-secondary); font-weight:700; font-size:var(--fs-sm) }
.team-tags { display:flex; gap:4px 8px; align-items:center; flex-wrap:wrap }
.tactic-tag { display:inline-flex; align-items:center; gap:3px; font-size:12px; font-weight:650; color:var(--text-secondary) }
.tactic-tag .material-symbols-rounded { font-size:16px }
.tactic-tag.matched { color:var(--accent-text) }
.team-card-sprites .matched-mon { box-shadow:inset 0 -3px var(--arena-track) }
@media (max-width:540px) {
  .team-list-page :deep(.ph-actions:has(.checkup-link)),
  .page-header-actions:has(.checkup-link) { width:100%; }
  .page-header-actions:has(.checkup-link) .btn { flex:1 1 42%; padding-inline:6px; white-space:normal; min-height:44px; }
}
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
  padding:16px 16px 0;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
  text-decoration: none;
  color: inherit;
}

.card-link { display:flex; flex-direction:column; flex:1; gap:12px; text-decoration:none; color:inherit; min-width:0 }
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
  .team-list-page :deep(.ph-main) { gap:6px }
  .team-list-page :deep(.ph) { margin-bottom:12px }
  .results-toolbar { margin:10px 0 }
  .sort-tabs { flex-shrink:0 }
  .sort-tab { padding-inline:10px }
  .sort-tab { white-space:nowrap; min-height: 44px; justify-content: center; }
}
@media(max-width:380px) {
  .sort-tab .material-symbols-rounded { display:none }
  .sort-tab { padding-inline:7px }
}
</style>
