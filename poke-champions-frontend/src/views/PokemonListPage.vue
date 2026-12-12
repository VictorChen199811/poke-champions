<script setup>
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { seasonRosterApi } from '../api/seasonRoster'
import { typeRosterApi } from '../api/typeRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { pokemonTypesForDisplay } from '../utils/pokemonTypesDisplay'
import { localizedName, localizedTypeName } from '../utils/localizedName'
import { useLocalePath } from '../composables/useLocalePath'
import { normalizeSearchKeyword, includesNormalized } from '../utils/searchNormalize'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const route = useRoute()
const router = useRouter()

const pokemonList = ref([])
const types = ref([])
const loading = ref(true)
const error = ref(null)
// 名冊有快取時幾毫秒就載完，延遲 150ms 才顯示「載入中」，避免切回圖鑑時閃一下
const showLoading = ref(false)
const loadingTimer = setTimeout(() => {
  if (loading.value) showLoading.value = true
}, 150)
onUnmounted(() => clearTimeout(loadingTimer))

// 篩選條件以網址為準（?q=&type=&mega=1），返回、重新整理、分享連結都能還原
function queryString(value) {
  return typeof value === 'string' ? value : ''
}
const search = ref(queryString(route.query.q))
const selectedType = ref(queryString(route.query.type))
const showMegaOnly = ref(route.query.mega === '1')

watch([search, selectedType, showMegaOnly], ([q, type, mega]) => {
  const query = {}
  if (q) query.q = q
  if (type) query.type = type
  if (mega) query.mega = '1'
  const current = route.query
  if (
    queryString(current.q) === (query.q ?? '') &&
    queryString(current.type) === (query.type ?? '') &&
    (current.mega === '1') === Boolean(query.mega)
  ) return
  router.replace({ query })
})

// 同一頁內點導覽列「圖鑑」等情況，網址變了要回寫到畫面
watch(
  () => route.query,
  (query) => {
    if (route.name !== 'pokemon-list') return
    search.value = queryString(query.q)
    selectedType.value = queryString(query.type)
    showMegaOnly.value = query.mega === '1'
  },
)

const hasActiveFilters = computed(() => Boolean(search.value || selectedType.value || showMegaOnly.value))

function resetFilters() {
  search.value = ''
  selectedType.value = ''
  showMegaOnly.value = false
}

// 本期新增預設收合，展開狀態記在 localStorage
const NEW_SEASON_KEY = 'pokedex:newSeasonExpanded'
const newSeasonExpanded = ref(readNewSeasonExpanded())
function readNewSeasonExpanded() {
  try {
    return localStorage.getItem(NEW_SEASON_KEY) === '1'
  } catch {
    return false
  }
}
function toggleNewSeason() {
  newSeasonExpanded.value = !newSeasonExpanded.value
  try {
    localStorage.setItem(NEW_SEASON_KEY, newSeasonExpanded.value ? '1' : '0')
  } catch {
    // 無痕模式等情況寫不進去，只影響下次預設值
  }
}

const newPokemon = ref([])
const newPokemonError = ref(false)
const currentFormat = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const CURRENT_SEASON_ID = 4
const PREVIOUS_SEASON_ID = 3

onMounted(async () => {
  try {
    const [pokemonRes, typesRes, currentSeasonRes, previousSeasonRes] = await Promise.allSettled([
      pokemonRosterApi.getPokemonList(),
      typeRosterApi.getTypes(),
      seasonRosterApi.getSeasonPokemon(CURRENT_SEASON_ID),
      seasonRosterApi.getSeasonPokemon(PREVIOUS_SEASON_ID),
    ])
    if (pokemonRes.status !== 'fulfilled' || typesRes.status !== 'fulfilled') {
      throw new Error('Failed to load the Pokédex')
    }
    const arr = Array.isArray(pokemonRes.value.data) ? pokemonRes.value.data : []
    pokemonList.value = [...arr].sort(comparePokemonByFormId)
    types.value = Array.isArray(typesRes.value.data) ? typesRes.value.data : []

    if (currentSeasonRes.status === 'fulfilled' && previousSeasonRes.status === 'fulfilled') {
      const current = Array.isArray(currentSeasonRes.value.data) ? currentSeasonRes.value.data : []
      const previous = Array.isArray(previousSeasonRes.value.data) ? previousSeasonRes.value.data : []
      const previousNames = new Set(previous.map((p) => p.apiName))
      const pokemonByName = new Map(arr.map((p) => [p.apiName, p]))
      newPokemon.value = current
        .filter((p) => !previousNames.has(p.apiName))
        .map((p) => pokemonByName.get(p.apiName) || p)
        .sort(comparePokemonByFormId)
    } else {
      newPokemonError.value = true
    }
  } catch (e) {
    error.value = t('pokemonList.loadError')
  } finally {
    loading.value = false
    showLoading.value = false
    clearTimeout(loadingTimer)
  }
})

// 關鍵字依空白切開，每個詞都要命中（AND）：「噴火龍 x」「mega 噴火龍」都找得到
const searchTokens = computed(() =>
  normalizeSearchKeyword(search.value).split(/\s+/).filter(Boolean),
)

function matchesToken(p, token) {
  // 「#6」「0006」視為精確編號；純數字「25」則部分比對，方便邊打邊找
  const exactDex = token.match(/^(?:#0*|0+)(\d+)$/)
  if (exactDex) return Number(exactDex[1]) === Number(p.nationalDexNumber)
  if (/^\d+$/.test(token) && String(p.nationalDexNumber ?? '').includes(token)) return true
  return (
    includesNormalized(p.displayName, token) ||
    includesNormalized(p.chineseName, token) ||
    includesNormalized(p.japaneseName, token) ||
    includesNormalized(p.apiName, token)
  )
}

const selectedTypeLabel = computed(() => {
  const tp = types.value.find((x) => x.name === selectedType.value)
  return tp ? localizedTypeName(tp) : selectedType.value
})

const filtered = computed(() => {
  let list = pokemonList.value

  if (searchTokens.value.length) {
    list = list.filter((p) => searchTokens.value.every((token) => matchesToken(p, token)))
  }

  if (selectedType.value) {
    list = list.filter((p) => p.types && p.types.includes(selectedType.value))
  }

  if (showMegaOnly.value) {
    list = list.filter((p) => p.mega === true || p.isMega === true)
  }

  return list
})

function getTypeClass(typeName) {
  const slug = String(typeName || '').toLowerCase().replace(/\s+/g, '-')
  return `type-badge ${slug}`
}
</script>

<template>
  <div class="container">
    <PageHeader icon="menu_book" :title="t('pokemonList.title')" />

    <div v-if="locale === 'ja'" class="related-tools">
      <router-link :to="localePath('/speed-compare')">{{ t('home.feature.speedCompare.title') }}</router-link>
      <router-link :to="localePath('/team-builder')">{{ t('home.feature.teamBuilder.title') }}</router-link>
    </div>

    <div class="filters-sticky">
      <div class="filters-bar">
        <div class="search-box">
          <span translate="no" class="material-symbols-rounded search-icon" aria-hidden="true">search</span>
          <input
            v-model="search"
            type="search"
            :placeholder="t('pokemonList.searchPlaceholder')"
            :aria-label="t('pokemonList.searchPlaceholder')"
            class="search-input"
          />
          <button v-if="search" type="button" class="search-clear" :aria-label="t('common.clear')" @click="search = ''">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </div>

        <div class="filter-group">
          <select v-model="selectedType" class="filter-select" :aria-label="t('common.allTypes')">
            <option value="">{{ t('common.allTypes') }}</option>
            <option v-for="tp in types" :key="tp.name" :value="tp.name">{{ localizedTypeName(tp) }}</option>
          </select>

          <button
            type="button"
            class="mega-btn"
            :class="{ active: showMegaOnly }"
            :aria-pressed="showMegaOnly"
            @click="showMegaOnly = !showMegaOnly"
          >
            <span translate="no" class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true">auto_awesome</span>
            <span>Mega</span>
          </button>
        </div>
      </div>

      <div v-if="!loading && !error" class="filters-meta">
        <p class="result-count" aria-live="polite">
          {{ t('pokemonList.showingCount', { shown: filtered.length, total: pokemonList.length }) }}
        </p>
        <button v-if="hasActiveFilters" type="button" class="reset-filters" @click="resetFilters">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">filter_alt_off</span>
          {{ t('pokemonList.clearFilters') }}
        </button>
      </div>
    </div>

    <section v-if="!loading && !error" class="new-season-section" :class="{ expanded: newSeasonExpanded }">
      <button
        type="button"
        class="new-season-toggle"
        :aria-expanded="newSeasonExpanded"
        aria-controls="new-season-body"
        @click="toggleNewSeason"
      >
        <span class="new-season-kicker">{{ currentFormat }}</span>
        <h2 class="new-season-title">{{ t('pokemonList.newThisSeason') }}</h2>
        <span v-if="!newPokemonError" class="new-season-count">{{ newPokemon.length }}</span>
        <span class="new-season-action">
          {{ newSeasonExpanded ? t('pokemonList.collapse') : t('pokemonList.expand') }}
          <span translate="no" class="material-symbols-rounded toggle-arrow" aria-hidden="true">expand_more</span>
        </span>
      </button>
      <div v-show="newSeasonExpanded" id="new-season-body" class="new-season-body">
        <p v-if="newPokemonError" class="new-season-message">{{ t('pokemonList.newThisSeasonError') }}</p>
        <div v-else-if="newPokemon.length" class="new-season-list">
          <router-link
            v-for="p in newPokemon"
            :key="p.apiName"
            :to="localePath(`/pokemon/${p.apiName}`)"
            class="new-season-card"
          >
            <span class="new-season-dex">#{{ String(p.nationalDexNumber).padStart(4, '0') }}</span>
            <img :src="getPokemonImageUrl(p)" :alt="localizedName(p)" loading="lazy" />
            <strong>{{ localizedName(p) }}</strong>
            <span v-if="p.mega || p.isMega" class="new-season-mega">MEGA</span>
          </router-link>
        </div>
      </div>
    </section>

    <AsyncState v-if="loading" :class="{ 'loading-pending': !showLoading }" />
    <AsyncState v-else-if="error" state="error" :message="error" />

    <div v-else class="pokemon-grid">
      <router-link
        v-for="p in filtered"
        :key="p.id ?? `${p.apiName}-${p.formId}`"
        :to="localePath(`/pokemon/${p.apiName}`)"
        class="pokemon-card"
      >
        <div class="card-header">
          <span class="dex-num">#{{ String(p.nationalDexNumber).padStart(4, '0') }}</span>
          <span v-if="p.mega || p.isMega" class="mega-tag">
            <span translate="no" class="material-symbols-rounded" style="font-size: 12px" aria-hidden="true">auto_awesome</span>
            MEGA
          </span>
        </div>

        <div class="card-img-wrap">
          <div class="card-img-bg"></div>
          <img :src="getPokemonImageUrl(p)" :alt="localizedName(p)" loading="lazy" />
        </div>

        <div class="card-info">
          <h3 class="poke-name">{{ localizedName(p) }}</h3>
          <p v-if="p.chineseName" class="poke-name-en">{{ p.displayName }}</p>
          <div class="poke-types">
            <span v-for="tp in pokemonTypesForDisplay(p)" :key="tp.name" :class="getTypeClass(tp.name)">
              {{ t('pokemon.types.' + tp.name, tp.name) }}
            </span>
          </div>
        </div>
      </router-link>
    </div>

    <AsyncState v-if="!loading && !error && filtered.length === 0" state="empty" icon="search_off" :message="search.trim() ? t('pokemonList.emptyWithQuery', { query: search.trim() }) : t('pokemonList.empty')">
      <p class="empty-tip">{{ t('pokemonList.emptyTip') }}</p>

      <div v-if="hasActiveFilters" class="empty-filters">
        <span class="empty-filters-label">{{ t('pokemonList.activeFilters') }}</span>
        <button
          v-if="search.trim()"
          type="button"
          class="filter-chip"
          :aria-label="t('pokemonList.removeFilter', { name: `「${search.trim()}」` })"
          @click="search = ''"
        >
          「{{ search.trim() }}」
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
        <button
          v-if="selectedType"
          type="button"
          class="filter-chip"
          :aria-label="t('pokemonList.removeFilter', { name: selectedTypeLabel })"
          @click="selectedType = ''"
        >
          {{ selectedTypeLabel }}
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
        <button
          v-if="showMegaOnly"
          type="button"
          class="filter-chip"
          :aria-label="t('pokemonList.removeFilter', { name: 'Mega' })"
          @click="showMegaOnly = false"
        >
          Mega
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      </div>

      <button v-if="hasActiveFilters" type="button" class="reset-filters reset-filters-lg" @click="resetFilters">
        {{ t('pokemonList.clearFilters') }}
      </button>
    </AsyncState>

    <ToolInfoPanel section-key="pokemonList" />
  </div>
</template>

<style scoped>
.related-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1rem;
  margin-bottom: 0.75rem;
}

.related-tools a {
  color: var(--accent-text);
  line-height: 2.75rem;
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.new-season-section {
  margin-bottom: 24px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius);
  background: var(--bg-card);
}

.new-season-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 56px;
  padding: 8px 16px 8px 24px;
  border: none;
  border-radius: var(--radius);
  background: transparent;
  cursor: pointer;
  color: var(--text-primary);
  text-align: left;
}

.new-season-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.new-season-kicker {
  color: var(--accent-text);
  font-size: var(--fs-xs);
  font-weight: 800;
  letter-spacing: 0.1em;
}

.new-season-title {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-md);
}

.new-season-count {
  min-width: 32px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: var(--fs-sm);
  font-weight: 800;
  text-align: center;
}

.new-season-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.toggle-arrow {
  font-size: 20px;
  transition: transform 0.2s;
}

.new-season-section.expanded .toggle-arrow {
  transform: rotate(180deg);
}

.new-season-body {
  padding: 0 24px 16px;
}

.new-season-message {
  margin: 0 0 16px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.new-season-list {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding: 2px 2px 12px;
  scroll-snap-type: x proximity;
}

.new-season-card {
  flex: 0 0 132px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  background: var(--bg-secondary);
  text-align: center;
  scroll-snap-align: start;
  transition: border-color 0.2s, transform 0.2s;
}

.new-season-card:hover,
.new-season-card:focus-visible {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.new-season-dex {
  align-self: flex-start;
  color: var(--text-muted);
  font-size: var(--fs-2xs);
  font-weight: 700;
}

.new-season-card img {
  width: 76px;
  height: 76px;
  object-fit: contain;
}

.new-season-card strong {
  font-size: var(--fs-sm);
  line-height: 1.3;
}

.new-season-mega {
  color: var(--mega);
  font-size: var(--fs-2xs);
  font-weight: 800;
}

/* 保留版面高度但先不顯示，避免快取命中時閃出「載入中」 */
.loading-pending {
  visibility: hidden;
}

.filters-sticky {
  position: sticky;
  top: 64px; /* navbar 高度 */
  z-index: 20;
  margin: 0 -8px 16px;
  padding: 8px;
  border-radius: 0 0 var(--radius) var(--radius);
  background: var(--bg-primary);
}

.filters-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.filters-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 32px;
  margin-top: 8px;
}

.result-count {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}

.reset-filters {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: transparent;
  cursor: pointer;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
  transition: border-color 0.2s, color 0.2s;
}

.reset-filters .material-symbols-rounded {
  font-size: 16px;
}

.reset-filters:hover,
.reset-filters:focus-visible {
  border-color: var(--accent);
  color: var(--accent-text);
}

.reset-filters-lg {
  min-height: 44px;
  padding: 8px 20px;
  font-size: var(--fs-sm);
}

.search-box {
  display: flex;
  align-items: center;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 0 14px;
  flex: 1;
  min-width: 220px;
  transition: border-color 0.2s;
}

.search-box:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.search-icon {
  color: var(--text-muted);
  font-size: 20px;
  margin-right: 10px;
}

.search-input {
  flex: 1;
  padding: 12px 0;
  background: none;
  border: none;
  color: var(--text-primary);
  outline: none;
  font-size: var(--fs-sm);
}

.search-input::-webkit-search-cancel-button {
  appearance: none;
}

.search-input::placeholder {
  color: var(--text-muted);
}

.search-clear {
  /* 點擊範圍 44×44（WCAG 2.5.5），視覺上仍是 28px 的小圓角方塊 */
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-right: -8px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.search-clear .material-symbols-rounded {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.06);
  font-size: 16px;
  transition: background 0.15s, color 0.15s;
}

.search-clear:hover .material-symbols-rounded,
.search-clear:focus-visible .material-symbols-rounded {
  background: rgba(255, 255, 255, 0.12);
  color: var(--text-primary);
}

.search-clear:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -4px;
  border-radius: var(--radius-md);
}

.filter-group {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.filter-select {
  padding: 12px 16px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  outline: none;
  cursor: pointer;
  font-size: var(--fs-sm);
  transition: border-color 0.2s;
}

.filter-select:focus {
  border-color: var(--accent);
}

.filter-select option {
  background: var(--bg-secondary);
}

.mega-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 12px 18px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--text-muted);
  white-space: nowrap;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}

.mega-btn:hover {
  border-color: var(--border-light);
  color: var(--text-secondary);
}

.mega-btn.active {
  background: linear-gradient(135deg, rgba(255, 107, 107, 0.15), rgba(255, 165, 0, 0.1));
  border-color: rgba(255, 107, 107, 0.3);
  color: var(--mega);
}

.pokemon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
  gap: 16px;
  animation: fadeIn 0.4s ease;
}

.pokemon-card {
  display: flex;
  flex-direction: column;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 16px;
  transition: background-color 0.25s ease, border-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, transform 0.25s ease, opacity 0.25s ease;
  text-align: center;
  overflow: hidden;
  /* 不用 backdrop-filter：377 張卡片各自做模糊合成，捲動時負擔大，視覺差異卻很小。
     也刻意不用 content-visibility，避免卡片高度估算誤差讓「返回時還原捲動位置」對不準 */
}

.pokemon-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.pokemon-card:hover,
.pokemon-card:focus-visible {
  background: var(--bg-card-hover);
  transform: translateY(-4px);
  box-shadow: var(--shadow);
  border-color: var(--border-light);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.dex-num {
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.mega-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: var(--fs-2xs);
  font-weight: 800;
  padding: 2px 8px;
  border-radius: var(--radius-xl);
  background: linear-gradient(135deg, #ff6b6b, #ffa500);
  color: var(--on-accent);
  letter-spacing: 0.5px;
}

.card-img-wrap {
  width: 100px;
  height: 100px;
  margin: 8px auto;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.card-img-bg {
  position: absolute;
  inset: -10px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.03), transparent 70%);
}

.card-img-wrap img {
  max-width: 100%;
  max-height: 100%;
  image-rendering: auto;
  filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.4));
  position: relative;
  z-index: 1;
  transition: transform 0.3s ease;
}

.pokemon-card:hover .card-img-wrap img,
.pokemon-card:focus-visible .card-img-wrap img {
  transform: scale(1.08);
}

.card-info {
  flex: 1;
}

.poke-name {
  font-size: var(--fs-sm);
  font-weight: 700;
  margin-bottom: 2px;
  color: var(--text-primary);
}

.poke-name-en {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  margin-bottom: 10px;
}

.poke-types {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 4px;
}

.empty-title {
  color: var(--text-primary);
  font-size: var(--fs-md);
  font-weight: 700;
}

.empty-tip {
  max-width: 420px;
  font-size: var(--fs-sm);
  line-height: 1.6;
}

.empty-filters {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 8px;
}

.empty-filters-label {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 8px 4px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.2s, color 0.2s;
}

.filter-chip .material-symbols-rounded {
  font-size: 16px;
  color: var(--text-muted);
}

.filter-chip:hover,
.filter-chip:focus-visible {
  border-color: var(--accent);
}

.filter-chip:hover .material-symbols-rounded,
.filter-chip:focus-visible .material-symbols-rounded {
  color: var(--accent-text);
}

/* 觸控裝置把小按鈕撐到 44px */
@media (pointer: coarse) {
  .reset-filters,
  .filter-chip {
    min-height: 44px;
  }
}

@media (max-width: 768px) {
  .pokemon-grid {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
  }

  .filters-bar {
    gap: 8px;
  }

  .search-box {
    min-width: 100%;
  }

  .filter-group {
    width: 100%;
  }

  .filter-select,
  .mega-btn {
    flex: 1;
  }
}
</style>
