<script setup>
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { ref, reactive, toRefs, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { seasonRosterApi } from '../api/seasonRoster'
import { typeRosterApi } from '../api/typeRoster'
import { moveRosterApi } from '../api/moveRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { pokemonTypesForDisplay } from '../utils/pokemonTypesDisplay'
import { localizedName } from '../utils/localizedName'
import { useLocalePath } from '../composables/useLocalePath'
import { STAT_FIELDS, readPokemonFilters, writePokemonFilters, filterPokemonAdvanced, invalidStatRanges, pokemonNameKeys } from '../utils/advancedPokemonSearch'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'
import { trackEvent, queryScript, createSettledTracker } from '../utils/analytics'
import { copyText } from '../utils/clipboard'
import { withShareSource, xIntentUrl, shareHashtags } from '../utils/share'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const route = useRoute()
const router = useRouter()

const pokemonList = ref([])
const showStats = ref(false)
const statColors = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed']
function primaryColor(p) {
  const type = pokemonTypesForDisplay(p)[0]?.name?.toLowerCase()
  return type ? 'var(--type-' + type + ', var(--arena-track))' : 'var(--arena-track)'
}
const types = ref([])
const loading = ref(true)
const error = ref(false)
// 名冊有快取時幾毫秒就載完，延遲 150ms 才顯示「載入中」，避免切回圖鑑時閃一下
const showLoading = ref(false)
const loadingTimer = setTimeout(() => {
  if (loading.value) showLoading.value = true
}, 150)
onUnmounted(() => clearTimeout(loadingTimer))

// URL 是篩選條件的分享來源；返回、重整及切換語言都能還原。
const filters = reactive(readPokemonFilters(route.query))
const { q: search, type: selectedType, mega: showMegaOnly } = toRefs(filters)
const advancedOpen = ref(Boolean(filters.type2 || filters.move || filters.ability ||
  STAT_FIELDS.some((field) => filters[`${field}Min`] || filters[`${field}Max`])))

watch(() => filters.type, (type) => {
  if (!type || type === filters.type2) filters.type2 = ''
})

watch(filters, () => {
  const query = writePokemonFilters(filters)
  const keys = new Set([...Object.keys(route.query), ...Object.keys(query)])
  if ([...keys].every((key) => String(route.query[key] ?? '') === String(query[key] ?? ''))) return
  router.replace({ query })
}, { deep: true })

watch(
  () => route.query,
  (query) => {
    if (route.name !== 'pokemon-list') return
    Object.assign(filters, readPokemonFilters(query))
  },
)

const hasActiveFilters = computed(() => Object.keys(writePokemonFilters(filters)).length > 0)

function resetFilters() {
  Object.assign(filters, readPokemonFilters())
}

const searchOptions = ref({ moves: [], abilities: [] })
const optionsLoading = ref(false)
const optionsError = ref(false)
const moveLearners = ref(null)
const abilityPokemon = ref(null)
const moveError = ref(false)
const abilityError = ref(false)
const relationLoading = ref(false)
const copyState = ref('')
const FAVORITES_KEY = 'pokedex:advancedFavorites'
function readFavorites() {
  try {
    const value = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]')
    return Array.isArray(value) ? value.filter((entry) => entry && typeof entry.query === 'object').slice(0, 10) : []
  } catch {
    return []
  }
}
const favorites = ref(readFavorites())
const selectedFavorite = ref('')
const favoriteStatus = ref('')

function persistFavorites(next) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next))
    favorites.value = next
    favoriteStatus.value = ''
    return true
  } catch {
    favoriteStatus.value = 'favoriteFailed'
    return false
  }
}

function favoriteLabel(entry) {
  const f = readPokemonFilters(entry.query)
  const names = [
    f.q,
    f.type && typeLabel(types.value.find((type) => type.name === f.type)),
    f.type2 && typeLabel(types.value.find((type) => type.name === f.type2)),
    f.move && optionLabel(searchOptions.value.moves.find((move) => move.name === f.move) || { name: f.move }),
    f.ability && optionLabel(searchOptions.value.abilities.find((ability) => ability.name === f.ability) || { name: f.ability }),
    STAT_FIELDS.some((field) => f[`${field}Min`] || f[`${field}Max`]) && t('pokemonList.advanced.stats'),
    f.mega && 'Mega',
    f.sort !== 'dex' && t(`pokemonList.advanced.${f.sort === 'speed-desc' ? 'speedDesc' : 'speedAsc'}`),
  ].filter(Boolean)
  return names.slice(0, 3).join(' · ') || t('pokemonList.advanced.savedSearch')
}

function saveFavorite() {
  const query = writePokemonFilters(filters)
  if (!Object.keys(query).length) return
  const id = JSON.stringify(query)
  const next = [{ id, query }, ...favorites.value.filter((entry) => entry.id !== id)].slice(0, 10)
  if (persistFavorites(next)) selectedFavorite.value = id
}

function loadFavorite() {
  const entry = favorites.value.find((item) => item.id === selectedFavorite.value)
  if (entry) Object.assign(filters, readPokemonFilters(entry.query))
}

function removeFavorite() {
  persistFavorites(favorites.value.filter((entry) => entry.id !== selectedFavorite.value))
  selectedFavorite.value = ''
}
async function ensureSearchOptions() {
  if (optionsLoading.value || searchOptions.value.moves.length || searchOptions.value.abilities.length) return
  optionsLoading.value = true
  optionsError.value = false
  try {
    const { data } = await pokemonRosterApi.getSearchOptions()
    searchOptions.value = {
      moves: Array.isArray(data?.moves) ? data.moves : [],
      abilities: Array.isArray(data?.abilities) ? data.abilities : [],
    }
  } catch {
    optionsError.value = true
  } finally {
    optionsLoading.value = false
  }
}

watch(advancedOpen, (open) => { if (open) ensureSearchOptions() }, { immediate: true })

let relationRequestId = 0
watch(() => [filters.move, filters.ability], async ([move, ability]) => {
  const requestId = ++relationRequestId
  moveLearners.value = null
  abilityPokemon.value = null
  moveError.value = false
  abilityError.value = false
  if (!move && !ability) { relationLoading.value = false; return }
  relationLoading.value = true
  const [moveResult, abilityResult] = await Promise.allSettled([
    move ? moveRosterApi.getMoveLearners(move) : Promise.resolve(null),
    ability ? pokemonRosterApi.getAbilityPokemon(ability) : Promise.resolve(null),
  ])
  if (requestId !== relationRequestId) return
  if (move) {
    if (moveResult.status === 'fulfilled') moveLearners.value = new Set(moveResult.value.data.map((p) => p.apiName))
    else moveError.value = true
  }
  if (ability) {
    if (abilityResult.status === 'fulfilled') abilityPokemon.value = new Set(abilityResult.value.data)
    else abilityError.value = true
  }
  relationLoading.value = false
}, { immediate: true })

function optionLabel(option) {
  if (locale.value === 'ja') return option.japaneseName || option.displayName || option.name
  if (locale.value === 'zh-TW') return option.chineseName || option.displayName || option.name
  return option.displayName || option.name
}

function typeLabel(type) {
  return type ? t(`pokemon.types.${type.name}`) : ''
}

const moveOptions = computed(() => [...searchOptions.value.moves].sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), locale.value)))
const abilityOptions = computed(() => [...searchOptions.value.abilities].sort((a, b) => optionLabel(a).localeCompare(optionLabel(b), locale.value)))
const optionsEmpty = computed(() => !optionsLoading.value && !optionsError.value && advancedOpen.value &&
  !searchOptions.value.moves.length && !searchOptions.value.abilities.length)

function searchShareUrl() {
  return new URL(router.resolve({ path: route.path, query: writePokemonFilters(filters) }).href, window.location.origin).href
}
async function copySearchUrl() {
  const ok = await copyText(withShareSource(searchShareUrl(), 'copy_link', 'pokemon_search'))
  if (ok) trackEvent('content_share', { content_type: 'pokemon_search', method: 'copy_link' })
  copyState.value = ok ? 'copied' : 'copyFailed'
}
function shareSearchOnX() {
  const intent = xIntentUrl({
    text: t('pokemonList.advanced.shareText'),
    url: withShareSource(searchShareUrl(), 'x', 'pokemon_search'),
    hashtags: shareHashtags(locale.value),
  })
  window.open(intent, '_blank', 'noopener,noreferrer')
  trackEvent('content_share', { content_type: 'pokemon_search', method: 'x' })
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
    error.value = true
  } finally {
    loading.value = false
    showLoading.value = false
    clearTimeout(loadingTimer)
  }
})

const selectedTypeLabel = computed(() => {
  const tp = types.value.find((x) => x.name === selectedType.value)
  return tp ? typeLabel(tp) : selectedType.value
})

const nameKeys = computed(() => new Map(pokemonList.value.map((p) => [p, pokemonNameKeys(p)])))
const deferredSearch = ref(filters.q)
let searchTimer
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { deferredSearch.value = value }, 100)
})
onUnmounted(() => clearTimeout(searchTimer))
const filtered = computed(() => filterPokemonAdvanced(pokemonList.value, { ...filters, q: deferredSearch.value }, moveLearners.value, abilityPokemon.value, nameKeys.value))
const reversedStats = computed(() => invalidStatRanges(filters))

function getTypeClass(typeName) {
  const slug = String(typeName || '').toLowerCase().replace(/\s+/g, '-')
  return `type-badge ${slug}`
}

/* ── GA4 事件（docs/analytics-events.md）：條件停止變動 1 秒、結果算完後才送，只送代碼與數量 ── */
const searchTracker = createSettledTracker(1000)
const filterTracker = createSettledTracker(1000)
onUnmounted(() => { searchTracker.cancel(); filterTracker.cancel() })
// 進頁時網址就帶著條件（分享連結、重整）算 url，之後使用者動過條件算 ui
let filtersTouched = false
const resultsReady = computed(() => !loading.value && !error.value && !relationLoading.value)

watch([() => filters.q.trim(), resultsReady], ([q, ready]) => {
  if (!ready) return
  searchTracker.schedule(q, () => trackEvent('pokemon_search', {
    search_location: 'pokedex',
    query_length: q.length,
    query_script: queryScript(q),
    result_count: filtered.value.length,
  }))
}, { immediate: true })

/** 進階條件（名稱以外）。屬性、招式、特性只在後端查得到資料時才回報代碼，避免把網址上亂填的字串送出去 */
function advancedFilterParams() {
  const query = writePokemonFilters(filters)
  const kinds = []
  if (query.type) kinds.push('type')
  if (query.type2) kinds.push('type2')
  if (query.move) kinds.push('move')
  if (query.ability) kinds.push('ability')
  if (STAT_FIELDS.some((field) => query[`${field}Min`] || query[`${field}Max`])) kinds.push('stats')
  if (query.mega) kinds.push('mega')
  if (query.sort) kinds.push('sort')
  if (!kinds.length) return null
  const knownType = (name) => (types.value.some((type) => type.name === name) ? name : undefined)
  return {
    filter_types: kinds.join(','),
    filter_count: kinds.length,
    type: knownType(query.type),
    type2: knownType(query.type2),
    move: moveLearners.value?.size ? query.move : undefined,
    ability: abilityPokemon.value?.size ? query.ability : undefined,
    sort: query.sort,
    result_count: filtered.value.length,
    apply_source: filtersTouched ? 'ui' : 'url',
  }
}

const advancedSignature = computed(() => {
  const { q, ...rest } = writePokemonFilters(filters)
  return Object.keys(rest).length ? JSON.stringify(rest) : ''
})
watch(advancedSignature, () => { filtersTouched = true })
watch([advancedSignature, resultsReady], ([signature, ready]) => {
  if (!ready) return
  filterTracker.schedule(signature, () => {
    const params = advancedFilterParams()
    if (params) trackEvent('advanced_filter_apply', params)
  })
}, { immediate: true })
</script>

<template>
  <div class="container arena-page">
    <PageHeader icon="menu_book" :title="t('pokemonList.title')">
      <template #actions>
        <button type="button" class="stat-toggle" :aria-pressed="showStats" @click="showStats = !showStats">
          <span class="material-symbols-rounded" translate="no" aria-hidden="true">bar_chart</span>
          {{ t('pokemonList.showStats') }}
        </button>
      </template>
    </PageHeader>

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
          <select v-model="selectedType" class="filter-select" :aria-label="t('pokemonList.advanced.firstType')">
            <option value="">{{ t('common.allTypes') }}</option>
            <option v-for="tp in types" :key="tp.name" :value="tp.name">{{ typeLabel(tp) }}</option>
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

        <button type="button" class="advanced-toggle" :aria-label="t('pokemonList.advanced.toggle')" :title="t('pokemonList.advanced.toggle')" :aria-expanded="advancedOpen" aria-controls="advanced-pokemon-filters" @click="advancedOpen = !advancedOpen">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">tune</span>
          <span class="toggle-label">{{ t('pokemonList.advanced.toggle') }}</span>
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">expand_more</span>
        </button>
      </div>

      <div v-if="!loading && !error && !relationLoading && !moveError && !abilityError" class="filters-meta">
        <p class="result-count" aria-live="polite">
          {{ t('pokemonList.showingCount', { shown: filtered.length, total: pokemonList.length }) }}
        </p>
        <label class="sort-field">
          <span class="sr-only">{{ t('pokemonList.advanced.sort') }}</span>
          <select v-model="filters.sort">
            <option value="dex">{{ t('pokemonList.advanced.dexSort') }}</option>
            <option value="speed-desc">{{ t('pokemonList.advanced.speedDesc') }}</option>
            <option value="speed-asc">{{ t('pokemonList.advanced.speedAsc') }}</option>
          </select>
        </label>
        <button v-if="hasActiveFilters" type="button" class="reset-filters" :aria-label="t('pokemonList.clearFilters')" :title="t('pokemonList.clearFilters')" @click="resetFilters">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">filter_alt_off</span>
          <span class="reset-label">{{ t('pokemonList.clearFilters') }}</span>
        </button>
      </div>
    </div>

    <section v-show="advancedOpen" id="advanced-pokemon-filters" class="advanced-panel" :aria-label="t('pokemonList.advanced.title')">
      <div class="advanced-heading">
        <h2>{{ t('pokemonList.advanced.title') }}</h2>
        <p>{{ t('pokemonList.advanced.typeRule') }}</p>
      </div>

      <div class="advanced-fields">
        <label class="advanced-field">
          <span>{{ t('pokemonList.advanced.secondType') }}</span>
          <select v-model="filters.type2" :disabled="!filters.type">
            <option value="">{{ t('pokemonList.advanced.any') }}</option>
            <option v-for="tp in types.filter((x) => x.name !== filters.type)" :key="tp.name" :value="tp.name">{{ typeLabel(tp) }}</option>
          </select>
        </label>

        <label class="advanced-field">
          <span>{{ t('pokemonList.advanced.move') }}</span>
          <select v-model="filters.move" :disabled="optionsLoading || optionsError">
            <option value="">{{ t('pokemonList.advanced.any') }}</option>
            <option v-for="move in moveOptions" :key="move.name" :value="move.name">{{ optionLabel(move) }}</option>
          </select>
        </label>

        <label class="advanced-field">
          <span>{{ t('pokemonList.advanced.ability') }}</span>
          <select v-model="filters.ability" :disabled="optionsLoading || optionsError">
            <option value="">{{ t('pokemonList.advanced.any') }}</option>
            <option v-for="ability in abilityOptions" :key="ability.name" :value="ability.name">{{ optionLabel(ability) }}</option>
          </select>
        </label>
      </div>

      <p v-if="optionsLoading" class="advanced-note">{{ t('pokemonList.advanced.optionsLoading') }}</p>
      <p v-else-if="optionsEmpty" class="advanced-note">{{ t('pokemonList.advanced.noOptions') }}</p>
      <p v-if="optionsError" class="advanced-note advanced-error">
        {{ t('pokemonList.advanced.optionsError') }}
        <button type="button" @click="ensureSearchOptions">{{ t('pokemonList.advanced.retry') }}</button>
      </p>
      <p class="advanced-note">{{ t('pokemonList.advanced.dataNote') }}</p>

      <h3 class="advanced-subtitle">{{ t('pokemonList.advanced.stats') }}</h3>
      <div class="stat-filter-grid">
        <div v-for="field in STAT_FIELDS" :key="field" class="stat-filter">
          <span>{{ t(`pokemon.stats.${field}`) }}</span>
          <label>
            <span class="sr-only">{{ t('pokemonList.advanced.minimum', { stat: t(`pokemon.stats.${field}`) }) }}</span>
            <input v-model="filters[`${field}Min`]" type="number" min="0" max="255" inputmode="numeric" :placeholder="t('pokemonList.advanced.min')" :aria-label="t('pokemonList.advanced.minimum', { stat: t(`pokemon.stats.${field}`) })" :aria-invalid="reversedStats.includes(field)" :aria-describedby="reversedStats.includes(field) ? `stat-range-${field}` : undefined" />
          </label>
          <span aria-hidden="true">–</span>
          <label>
            <span class="sr-only">{{ t('pokemonList.advanced.maximum', { stat: t(`pokemon.stats.${field}`) }) }}</span>
            <input v-model="filters[`${field}Max`]" type="number" min="0" max="255" inputmode="numeric" :placeholder="t('pokemonList.advanced.max')" :aria-label="t('pokemonList.advanced.maximum', { stat: t(`pokemon.stats.${field}`) })" :aria-invalid="reversedStats.includes(field)" :aria-describedby="reversedStats.includes(field) ? `stat-range-${field}` : undefined" />
          </label>
          <span v-if="reversedStats.includes(field)" :id="`stat-range-${field}`" class="stat-range-error" role="status">{{ t('pokemonList.advanced.minAboveMax') }}</span>
        </div>
      </div>

      <div class="advanced-actions">
        <button type="button" class="advanced-action" @click="copySearchUrl">{{ t('pokemonList.advanced.share') }}</button>
        <button type="button" class="advanced-action" @click="shareSearchOnX">{{ t('share.x') }}</button>
        <button type="button" class="advanced-action" @click="resetFilters">{{ t('pokemonList.clearFilters') }}</button>
        <span class="advanced-note" role="status" aria-live="polite">{{ copyState ? t(`pokemonList.advanced.${copyState}`) : '' }}</span>
      </div>

      <div class="favorite-actions">
        <label class="advanced-field">
          <span>{{ t('pokemonList.advanced.favorites') }}</span>
          <select v-model="selectedFavorite">
            <option value="">{{ t('pokemonList.advanced.chooseFavorite') }}</option>
            <option v-for="entry in favorites" :key="entry.id" :value="entry.id">{{ favoriteLabel(entry) }}</option>
          </select>
        </label>
        <button type="button" class="advanced-action" :disabled="!hasActiveFilters" @click="saveFavorite">{{ t('pokemonList.advanced.saveFavorite') }}</button>
        <button type="button" class="advanced-action" :disabled="!selectedFavorite" @click="loadFavorite">{{ t('pokemonList.advanced.loadFavorite') }}</button>
        <button type="button" class="advanced-action" :disabled="!selectedFavorite" @click="removeFavorite">{{ t('pokemonList.advanced.removeFavorite') }}</button>
      </div>
      <p class="advanced-note">{{ t('pokemonList.advanced.favoriteNote') }}</p>
      <p v-if="favoriteStatus" class="advanced-note advanced-error" role="status">{{ t(`pokemonList.advanced.${favoriteStatus}`) }}</p>
    </section>

    <section v-if="!loading && !error" class="new-season-section arena-strip" :class="{ expanded: newSeasonExpanded }">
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

    <AsyncState v-if="loading || relationLoading" class="results-loading" :class="{ 'loading-pending': loading && !showLoading }" />
    <AsyncState v-else-if="error" state="error" :message="t('pokemonList.loadError')" />
    <AsyncState v-else-if="moveError || abilityError" state="error" :message="t('pokemonList.advanced.relationError')" />

    <div v-else class="pokemon-grid">
      <router-link
        v-for="p in filtered"
        :key="p.id ?? `${p.apiName}-${p.formId}`"
        v-memo="[p, locale, showStats]"
        :style="{ '--type-tone': primaryColor(p) }"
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
          <p v-if="p.displayName && localizedName(p) !== p.displayName" class="poke-name-en">{{ p.displayName }}</p>
          <div class="poke-types">
            <span v-for="tp in pokemonTypesForDisplay(p)" :key="tp.name" :class="getTypeClass(tp.name)">
              {{ t('pokemon.types.' + tp.name, tp.name) }}
            </span>
          </div>
        </div>
        <dl v-if="showStats" class="base-stats">
          <div v-for="(field, i) in STAT_FIELDS" :key="field">
            <dt>{{ t('pokemon.stats.' + field) }}</dt>
            <dd>
              <i aria-hidden="true"><span :style="{ width: (p[field] || 0) / 255 * 100 + '%', background: 'var(--stat-' + statColors[i] + ')' }"></span></i>
              <b>{{ p[field] ?? '—' }}</b>
            </dd>
          </div>
        </dl>
      </router-link>
    </div>

    <AsyncState v-if="!loading && !relationLoading && !error && !moveError && !abilityError && filtered.length === 0" state="empty" icon="search_off" :message="search.trim() ? t('pokemonList.emptyWithQuery', { query: search.trim() }) : t('pokemonList.empty')">
      <p v-if="reversedStats.length" class="empty-tip" role="status">{{ t('pokemonList.advanced.minAboveMax') }}</p>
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
  margin-bottom: 14px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius);
  background: var(--bg-card);
}

.new-season-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 48px;
  padding: 6px 12px;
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

/* 清單載入前先佔一個畫面高度，下方的工具說明才不會先出現在畫面內、清單出現後再被推走（CLS） */
.results-loading {
  min-height: 100vh;
}

.filters-sticky {
  position: sticky;
  top: 64px; /* navbar 高度 */
  z-index: 20;
  margin: 0 -8px 6px;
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

.advanced-toggle,
.advanced-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 700;
  cursor: pointer;
}

.advanced-toggle:hover,
.advanced-action:hover,
.advanced-toggle:focus-visible,
.advanced-action:focus-visible {
  border-color: var(--accent);
  color: var(--accent-text);
}

.advanced-toggle .material-symbols-rounded { font-size: 19px; }
.advanced-toggle[aria-expanded="true"] .material-symbols-rounded:last-child { transform: rotate(180deg); }

.advanced-panel {
  margin: 0 0 20px;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
}

.advanced-heading h2,
.advanced-subtitle {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--fs-md);
}

.advanced-heading p,
.advanced-note {
  margin: 5px 0 14px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
}

.advanced-error { color: var(--accent-text); }
.advanced-error button { margin-left: 8px; color: inherit; text-decoration: underline; }

.advanced-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin: 16px 0 20px;
}

.advanced-field { display: grid; gap: 6px; min-width: 0; color: var(--text-secondary); font-size: var(--fs-sm); font-weight: 650; }
.advanced-field select,
.stat-filter input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font: inherit;
}
.advanced-field select:disabled { opacity: .55; }

.advanced-subtitle { margin-bottom: 12px; }
.stat-filter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 20px; }
.stat-filter { display: grid; grid-template-columns: minmax(80px, 1fr) minmax(70px, 95px) auto minmax(70px, 95px); align-items: center; gap: 8px; color: var(--text-secondary); font-size: var(--fs-sm); }
.stat-filter input { font-variant-numeric: tabular-nums; }
.stat-range-error { grid-column: 1 / -1; color: var(--danger); min-width: 0; overflow-wrap: anywhere; }
.advanced-actions { display: flex; align-items: end; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
.favorite-actions { display: flex; align-items: end; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
.favorite-actions .advanced-field { min-width: 240px; flex: 1; }
.favorite-actions + .advanced-note { margin: 10px 0 0; }
.advanced-action:disabled { opacity: .5; cursor: not-allowed; }
.sort-field { margin-left: auto; max-width: 48%; }
.sort-field select {
  width: 100%; min-height: 44px; padding-inline: 8px; cursor: pointer;
  color: var(--text-primary); background: var(--arena-surface); border-radius: 8px;
  border: 1px solid var(--border-light); font-size: var(--fs-sm);
}
.stat-toggle {
  display: inline-flex; align-items: center; gap: 6px; min-height: 44px;
  background: var(--arena-surface); color: var(--text-primary);
  border-radius: 10px; border: 1px solid var(--border-light); font-weight: 700;
  padding: 0 12px; font-size: var(--fs-sm);
}
.stat-toggle[aria-pressed=true] { background: var(--accent-strong); color: white; }
.stat-toggle .material-symbols-rounded { font-size: 20px; }
.base-stats { margin-top: 10px; border-top: 1px solid var(--border); padding-top: 8px; }
.base-stats div { display: grid; grid-template-columns: minmax(0, 1fr) 52%; gap: 4px; align-items: center; }
.base-stats dt { text-align: left; color: var(--text-secondary); font-size: var(--fs-xs); }
.base-stats dd { display: flex; gap: 4px; align-items: center; font-variant-numeric: tabular-nums; font-size: var(--fs-sm); }
.base-stats i { flex: 1; height: 5px; background: var(--border); border-radius: 2px; overflow: hidden; }
.base-stats span { display: block; height: 100%; }
.base-stats b { min-width: 3ch; text-align: right; }
.advanced-actions .advanced-note { margin: 0; align-self: center; }

.filters-meta {
  flex-wrap: wrap;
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
}

.pokemon-card {
  min-width: 0;
  position: relative;
  background-image: linear-gradient(114deg, transparent 54%, color-mix(in srgb, var(--type-tone) 14%, transparent) 54%);
  display: flex;
  flex-direction: column;
  background-color: var(--bg-card);
  border: 1px solid var(--border-light);
  border-top: 3px solid var(--type-tone);
  border-radius: var(--radius);
  padding: 12px;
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
  background-color: var(--bg-card-hover);
  border-color: var(--type-tone);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.dex-num {
  font: italic 900 20px/1 var(--arena-numbers);
  color: var(--text-secondary);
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
  background: #953f0d;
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
  inset: 0;
  border-radius: 50%;
  background: var(--arena-dots);
  border: 1px solid var(--border-light);
}

.card-img-wrap img {
  max-width: 100%;
  max-height: 100%;
  image-rendering: auto;
  filter: drop-shadow(0 4px 5px rgba(0, 0, 0, 0.18));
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
  .advanced-fields,
  .stat-filter-grid { grid-template-columns: 1fr; }
  .advanced-panel { padding: 16px; }
  .filters-sticky { top: 56px; }
  .stat-toggle { padding-inline: 8px; }
  .stat-toggle .material-symbols-rounded { display: none; }
  .filters-bar .filter-group { width: auto; flex: 1; flex-wrap: nowrap; min-width: 0; }
  .filter-group .filter-select { min-width: 0; padding-inline: 5px; }
  .filter-group .mega-btn { flex: none; padding: 0 8px; }
  .filters-bar .advanced-toggle { padding-inline: 8px; }
  .advanced-toggle .material-symbols-rounded:last-child { display: none; }
  .filters-meta { margin-top: 4px; gap: 6px; }
  .filters-meta .reset-filters { justify-content: center; width: 44px; height: 44px; padding: 0; }
  .filters-meta .reset-filters .material-symbols-rounded { font-size: 20px; }
  .reset-label { display: none; }
  .filters-meta .result-count { flex: 1; }
  .result-count { font-size: var(--fs-xs); }
  .new-season-toggle { gap: 6px; padding: 6px 8px; }
  .new-season-title { font-size: var(--fs-sm); }
  .new-season-action { font-size: var(--fs-xs); }
  .pokemon-grid .pokemon-card { padding: 10px 8px; }
  .pokemon-card .card-img-wrap { width: 84px; height: 84px; margin: 4px auto; }
  .poke-types .type-badge { font-size: var(--fs-2xs); padding: 3px 8px; }
  .mega-tag { padding: 2px 6px; }
  .base-stats dt { overflow-wrap: anywhere; }
  .dex-num { font-size: 18px; }
  .advanced-actions { align-items: stretch; }
  .favorite-actions { align-items: stretch; }
  .favorite-actions .advanced-field { width: 100%; }

  .advanced-action { flex: 1; }

  .pokemon-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(145px, 45%), 1fr));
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

@media (max-width: 460px) {
  .filter-group .mega-btn { min-height: 44px; }
  .filter-group .filter-select { max-width: 100%; }
  :lang(en) .advanced-toggle .toggle-label { display: none; }
  .filters-bar .advanced-toggle { min-width: 44px; }
}
@media (max-width: 364px) {
  .advanced-toggle .toggle-label { display: none; }
}
</style>
