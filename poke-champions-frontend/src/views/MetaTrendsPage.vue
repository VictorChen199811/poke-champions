<script setup>
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { fetchMetaTrends } from '../api/metaTrends'
import { vgcMetaApi, isOpggMetaSource, DEFAULT_BATTLE_MODE, rankedSourceLabel } from '../api/vgcMeta'
import RankedSourceAttribution from '../components/RankedSourceAttribution.vue'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { localizedName } from '../utils/localizedName'
import { getMoveLookupMap, localizedMoveLabelFromMeta } from '../utils/moveCatalog'
import { buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import SpeciesTrendLineChart from '../components/SpeciesTrendLineChart.vue'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const loading = ref(false)
const error = ref('')
const trend = ref(null)
const ranked = ref(null)
const battleMode = ref(DEFAULT_BATTLE_MODE)
const pokemonBySlug = ref(new Map())
const moveLookup = ref(new Map())
const rankedSource = isOpggMetaSource()

const defaultFormat = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'

const speciesTrend = computed(() => Array.isArray(trend.value?.speciesTrend) ? trend.value.speciesTrend : [])
const speciesHistory = computed(() => {
  const raw = trend.value?.speciesHistory
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  return { species: [], weeks: [] }
})
const moveTrend = computed(() => Array.isArray(trend.value?.moveTrend) ? trend.value.moveTrend : [])
const weaknessTrend = computed(() => Array.isArray(trend.value?.weaknessTrend) ? trend.value.weaknessTrend : [])

const rankedMovers = computed(() => {
  const rows = Array.isArray(ranked.value?.speciesRankings) ? ranked.value.speciesRankings : []
  return rows
    .filter((row) => row.rankChange != null && Number(row.rankChange) !== 0)
    .slice()
    .sort((a, b) => Math.abs(Number(b.rankChange) || 0) - Math.abs(Number(a.rankChange) || 0))
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [pokemonRes, moveMap] = await Promise.all([
      pokemonRosterApi.getPokemonList(),
      getMoveLookupMap(),
    ])
    const list = Array.isArray(pokemonRes.data) ? pokemonRes.data : []
    pokemonBySlug.value = buildPokemonByLimitlessSlugMap(list)
    moveLookup.value = moveMap || new Map()
    if (rankedSource) {
      const { data } = await vgcMetaApi.getSnapshot({ battleMode: battleMode.value })
      ranked.value = data
      trend.value = null
    } else {
      trend.value = await fetchMetaTrends(defaultFormat)
      ranked.value = null
    }
  } catch (e) {
    error.value = t('metaTrendsPage.loadError')
  } finally {
    loading.value = false
  }
}

function withSign(v) {
  const n = Number(v || 0)
  return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(2)}%`
}

function formatRankChange(v) {
  const n = Number(v || 0)
  if (n > 0) return `+${n}`
  return String(n)
}

function speciesLabel(slug) {
  const hit = pokemonBySlug.value.get(String(slug || '').toLowerCase())
  return hit ? localizedName(hit) : slug
}

function speciesDetailPath(slug) {
  const id = String(slug || '').trim()
  if (!id) return localePath('/pokemon')
  const hit = pokemonBySlug.value.get(id.toLowerCase())
  return localePath(`/pokemon/${encodeURIComponent(hit?.apiName || id)}`)
}

function moveLabel(moveKey) {
  void locale.value
  const localized = localizedMoveLabelFromMeta(String(moveKey || ''), moveLookup.value)
  return localized || moveKey
}

onMounted(load)
</script>

<template>
  <div class="meta-trends-page container">
    <header class="page-header">
      <h1 class="page-title">
        <span class="material-symbols-rounded title-icon" aria-hidden="true">monitoring</span>
        {{ t('metaTrendsPage.title') }}
      </h1>
      <p class="page-desc">{{ t(rankedSource ? 'metaTrendsPage.rankedSubtitle' : 'metaTrendsPage.subtitle') }}</p>
      <div v-if="rankedSource" class="mode-row">
        <button class="mode-btn" :class="{ active: battleMode === 'single' }" @click="battleMode = 'single'; load()">
          {{ t('vgcMetaPage.modeSingle') }}
        </button>
        <button class="mode-btn" :class="{ active: battleMode === 'double' }" @click="battleMode = 'double'; load()">
          {{ t('vgcMetaPage.modeDouble') }}
        </button>
      </div>
    </header>

    <div v-if="loading" class="loading">{{ t('common.loading') }}</div>
    <p v-else-if="error" class="error-msg">{{ error }}</p>

    <template v-else-if="rankedSource">
      <p class="chart-hint">
        {{
          t('metaTrendsPage.rankedSummary', {
            source: rankedSourceLabel(ranked),
            season: ranked?.season || '—',
            comparison: ranked?.comparisonSeason || '—',
            n: ranked?.rankedCount ?? 0,
          })
        }}
      </p>
      <RankedSourceAttribution :meta="ranked" />
      <section class="meta-block">
        <h2>{{ t('metaTrendsPage.rankedTitle') }}</h2>
        <div class="rows">
          <div v-for="row in rankedMovers.slice(0, 20)" :key="row.speciesId" class="row-item">
            <router-link :to="speciesDetailPath(row.speciesId)" class="name species-link">
              #{{ row.rank }} {{ speciesLabel(row.speciesId) }}
            </router-link>
            <span class="value" :class="{ up: row.rankChange > 0, down: row.rankChange < 0 }">
              {{ formatRankChange(row.rankChange) }}
            </span>
          </div>
        </div>
        <p v-if="!rankedMovers.length" class="chart-hint">{{ t('metaTrendsPage.rankedEmpty') }}</p>
      </section>
    </template>

    <template v-else>
      <section class="meta-block">
        <h2>{{ t('metaTrendsPage.speciesTitle') }}</h2>
        <p class="chart-hint">{{ t('metaTrendsPage.speciesChartHint') }}</p>
        <SpeciesTrendLineChart
          :history="speciesHistory"
          :label-for="speciesLabel"
          :detail-path-for="speciesDetailPath"
          :empty-text="t('metaTrendsPage.speciesChartEmpty')"
        />
        <h3 class="delta-subtitle">{{ t('metaTrendsPage.speciesDeltaTitle') }}</h3>
        <div class="rows">
          <div v-for="row in speciesTrend.slice(0, 15)" :key="row.key" class="row-item">
            <router-link :to="speciesDetailPath(row.key)" class="name species-link">
              {{ speciesLabel(row.key) }}
            </router-link>
            <span class="value" :class="{ up: row.delta >= 0, down: row.delta < 0 }">{{ withSign(row.delta) }}</span>
          </div>
        </div>
      </section>

      <section class="meta-block">
        <h2>{{ t('metaTrendsPage.moveTitle') }}</h2>
        <div class="rows">
          <div v-for="row in moveTrend.slice(0, 15)" :key="row.key" class="row-item">
            <span class="name">{{ moveLabel(row.key) }}</span>
            <span class="value" :class="{ up: row.delta >= 0, down: row.delta < 0 }">{{ withSign(row.delta) }}</span>
          </div>
        </div>
      </section>

      <section class="meta-block">
        <h2>{{ t('metaTrendsPage.weaknessTitle') }}</h2>
        <div class="rows">
          <div v-for="row in weaknessTrend.slice(0, 18)" :key="row.key" class="row-item">
            <span class="name">{{ t(`pokemon.types.${String(row.key).toLowerCase()}`, row.key) }}</span>
            <span class="value" :class="{ up: row.delta >= 0, down: row.delta < 0 }">{{ withSign(row.delta) }}</span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.meta-trends-page {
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

.mode-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.mode-btn {
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  border-radius: 999px;
  padding: 4px 12px;
  cursor: pointer;
}

.mode-btn.active {
  color: var(--accent-text);
  border-color: var(--accent);
}

.meta-block {
  margin-bottom: 28px;
}

.chart-hint {
  color: var(--text-muted);
  font-size: 0.9rem;
}

.delta-subtitle {
  margin-top: 18px;
}

.rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.row-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.name {
  color: var(--text-primary);
}

.species-link {
  text-decoration: none;
}

.value.up {
  color: var(--success);
}

.value.down {
  color: var(--danger);
}

.loading,
.error-msg {
  color: var(--text-muted);
}
</style>
