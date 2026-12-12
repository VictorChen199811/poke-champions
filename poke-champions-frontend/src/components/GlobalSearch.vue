<script setup>
/**
 * 全站搜尋：輸入寶可夢名稱（中／英／日）或功能名稱，Enter 直接前往。
 * 寶可夢結果列附工具互通捷徑（加入隊伍、算傷害、比速度）。
 * 名冊在第一次打開時才載入（與其他頁面共用快取）。
 */
import { computed, nextTick, ref, watch, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import BaseModal from './ui/BaseModal.vue'
import PokemonQuickActions from './PokemonQuickActions.vue'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { normalizeSearchKeyword, searchMatchRank } from '../utils/searchNormalize'
import { useLocalePath } from '../composables/useLocalePath'
import { trackEvent, queryScript, createSettledTracker } from '../utils/analytics'

const MAX_POKEMON_RESULTS = 30

const props = defineProps({
  open: { type: Boolean, default: false },
  /** 功能頁清單：[{ name, path, icon }] */
  pages: { type: Array, default: () => [] },
})
const emit = defineEmits(['close'])

const { t } = useI18n()
const router = useRouter()
const { localePath } = useLocalePath()
const uid = useId()
const rowId = (i) => `global-search-${uid}-row-${i}`

const query = ref('')
const activeIndex = ref(0)
const roster = ref([])
const loading = ref(false)
const loadFailed = ref(false)

async function ensureRoster() {
  if (roster.value.length || loading.value) return
  loading.value = true
  loadFailed.value = false
  try {
    const { data } = await pokemonRosterApi.getPokemonList()
    roster.value = Array.isArray(data) ? [...data].sort(comparePokemonByFormId) : []
  } catch {
    loadFailed.value = true
  } finally {
    loading.value = false
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    query.value = ''
    activeIndex.value = 0
    ensureRoster()
  },
)
watch(query, () => { activeIndex.value = 0 })

const keyword = computed(() => normalizeSearchKeyword(query.value))

const pageResults = computed(() => {
  const q = keyword.value
  // 同一路徑可能在清單中出現多次，只留第一個
  const seen = new Set()
  const unique = props.pages.filter((p) => !seen.has(p.path) && seen.add(p.path))
  if (!q) return unique
  return unique.filter((p) => searchMatchRank([p.name], q) >= 0)
})

const pokemonResults = computed(() => {
  const q = keyword.value
  if (!q) return []
  const starts = []
  const contains = []
  for (const p of roster.value) {
    const rank = searchMatchRank([p.chineseName, p.displayName, p.japaneseName, p.apiName], q)
    if (rank === 0) starts.push(p)
    else if (rank > 0) contains.push(p)
  }
  return [...starts, ...contains].slice(0, MAX_POKEMON_RESULTS)
})

/** 鍵盤上下鍵走訪的扁平清單：寶可夢在前、功能頁在後 */
const rows = computed(() => [
  ...pokemonResults.value.map((p) => ({
    kind: 'pokemon',
    key: `pokemon:${p.apiName}`,
    to: localePath(`/pokemon/${p.apiName}`),
    pokemon: p,
  })),
  ...pageResults.value.map((p) => ({ kind: 'page', key: `page:${p.path}`, to: p.path, page: p })),
])
const firstPageIndex = computed(() => pokemonResults.value.length)

// GA4：輸入停 1 秒才送，只送長度、文字種類與結果數（docs/analytics-events.md）
const searchTracker = createSettledTracker(1000)
watch(() => (props.open ? query.value.trim() : ''), (q) => {
  searchTracker.schedule(q, () => trackEvent('pokemon_search', {
    search_location: 'global',
    query_length: q.length,
    query_script: queryScript(q),
    result_count: pokemonResults.value.length,
  }))
})

function close() {
  emit('close')
}

function go(row) {
  if (!row) return
  close()
  router.push(row.to)
}

function onKeydown(e) {
  const n = rows.value.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!n) return
    const step = e.key === 'ArrowDown' ? 1 : -1
    activeIndex.value = (activeIndex.value + step + n) % n
    nextTick(() => document.getElementById(rowId(activeIndex.value))?.scrollIntoView({ block: 'nearest' }))
  } else if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault()
    go(rows.value[activeIndex.value])
  }
}
</script>

<template>
  <BaseModal
    :open="open"
    :title="t('search.title')"
    initial-focus=".gs-input"
    max-width="560px"
    @close="close"
  >
    <div class="gs-input-wrap">
      <span translate="no" class="material-symbols-rounded gs-input-icon" aria-hidden="true">search</span>
      <input
        v-model="query"
        class="gs-input"
        type="search"
        autocomplete="off"
        spellcheck="false"
        :aria-label="t('search.placeholder')"
        :placeholder="t('search.placeholder')"
        @keydown="onKeydown"
      />
    </div>

    <div class="gs-results">
      <p v-if="keyword && loading" class="gs-state">{{ t('common.loading') }}</p>
      <p v-else-if="keyword && loadFailed" class="gs-state">{{ t('search.loadError') }}</p>
      <p v-else-if="!rows.length" class="gs-state">{{ t('common.noResults') }}</p>

      <template v-for="(row, i) in rows" :key="row.key">
        <p v-if="row.kind === 'pokemon' && i === 0" class="gs-group">{{ t('search.pokemon') }}</p>
        <p v-if="row.kind === 'page' && i === firstPageIndex" class="gs-group">{{ t('search.pages') }}</p>
        <div
          :id="rowId(i)"
          class="gs-row"
          :class="{ 'is-active': i === activeIndex }"
          @mousemove="activeIndex = i"
        >
          <router-link :to="row.to" class="gs-main" @click="close">
            <template v-if="row.kind === 'pokemon'">
              <img :src="getPokemonImageUrl(row.pokemon)" class="gs-img" alt="" loading="lazy" />
              <span class="gs-text">
                <span class="gs-name">{{ localizedName(row.pokemon) }}</span>
                <span class="gs-sub">{{ row.pokemon.displayName }}</span>
              </span>
            </template>
            <template v-else>
              <span translate="no" class="material-symbols-rounded gs-page-icon" aria-hidden="true">{{ row.page.icon }}</span>
              <span class="gs-name">{{ row.page.name }}</span>
            </template>
          </router-link>
          <PokemonQuickActions
            v-if="row.kind === 'pokemon'"
            :api-name="row.pokemon.apiName"
            compact
            @navigate="close"
          />
        </div>
      </template>
    </div>

    <p class="gs-hint" aria-hidden="true">{{ t('search.hint') }}</p>
    <p class="sr-only" aria-live="polite">{{ t('common.resultCount', { count: rows.length }) }}</p>
  </BaseModal>
</template>

<style scoped>
.gs-input-wrap {
  position: relative;
  border-bottom: 1px solid var(--border);
}

.gs-input-icon {
  position: absolute;
  left: 16px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 20px;
  color: var(--text-muted);
  pointer-events: none;
}

.gs-input {
  width: 100%;
  min-height: 52px;
  padding: 10px 16px 10px 46px;
  border: 0;
  background: var(--bg-glass);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--fs-md);
}

.gs-input:focus-visible {
  outline: 2px solid var(--text-primary);
  outline-offset: -2px;
}

.gs-results {
  flex: 1;
  min-height: 120px;
  max-height: 56vh;
  overflow-y: auto;
  padding: 4px 0;
}

.gs-group {
  margin: 0;
  padding: 10px 16px 4px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 700;
  letter-spacing: 0.04em;
}

.gs-state {
  margin: 0;
  padding: 24px;
  text-align: center;
  color: var(--text-secondary);
}

.gs-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 10px;
}

.gs-row.is-active {
  background: var(--bg-glass);
  box-shadow: inset 3px 0 0 var(--accent);
}

.gs-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 52px;
  padding: 6px 8px 6px 16px;
  color: var(--text-primary);
}

.gs-img {
  width: 40px;
  height: 40px;
  object-fit: contain;
  flex-shrink: 0;
}

.gs-page-icon {
  width: 40px;
  flex-shrink: 0;
  text-align: center;
  font-size: 22px;
  color: var(--text-secondary);
}

.gs-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.gs-name {
  font-weight: 600;
  font-size: var(--fs-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gs-sub {
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gs-hint {
  margin: 0;
  padding: 8px 16px;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: var(--fs-xs);
}

@media (max-width: 768px) {
  .gs-hint { display: none; }
}
</style>
