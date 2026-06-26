<script setup>
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { fetchMetaTrends } from '../api/metaTrends'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { localizedName } from '../utils/localizedName'
import { getMoveLookupMap, localizedMoveLabelFromMeta } from '../utils/moveCatalog'
import SpeciesTrendLineChart from '../components/SpeciesTrendLineChart.vue'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const loading = ref(false)
const error = ref('')
const trend = ref(null)
const pokemonBySlug = ref(new Map())
const moveLookup = ref(new Map())

const defaultFormat = import.meta.env.VITE_VGC_META_FORMAT || 'M-B'

const speciesTrend = computed(() => Array.isArray(trend.value?.speciesTrend) ? trend.value.speciesTrend : [])
const speciesHistory = computed(() => {
  const raw = trend.value?.speciesHistory
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  return { species: [], weeks: [] }
})
const moveTrend = computed(() => Array.isArray(trend.value?.moveTrend) ? trend.value.moveTrend : [])
const weaknessTrend = computed(() => Array.isArray(trend.value?.weaknessTrend) ? trend.value.weaknessTrend : [])

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [trendData, pokemonRes, moveMap] = await Promise.all([
      fetchMetaTrends(defaultFormat),
      pokemonRosterApi.getPokemonList(),
      getMoveLookupMap(),
    ])
    trend.value = trendData
    const list = Array.isArray(pokemonRes.data) ? pokemonRes.data : []
    pokemonBySlug.value = new Map(list.map((p) => [String(p.apiName || '').toLowerCase(), p]))
    moveLookup.value = moveMap || new Map()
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

function speciesLabel(slug) {
  const hit = pokemonBySlug.value.get(String(slug || '').toLowerCase())
  return hit ? localizedName(hit) : slug
}

function speciesDetailPath(slug) {
  const id = String(slug || '').trim()
  if (!id) return localePath('/pokemon')
  return localePath(`/pokemon/${encodeURIComponent(id)}`)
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
        <span class="material-symbols-rounded title-icon">monitoring</span>
        {{ t('metaTrendsPage.title') }}
      </h1>
      <p class="page-desc">{{ t('metaTrendsPage.subtitle') }}</p>
    </header>

    <div v-if="loading" class="loading">{{ t('common.loading') }}</div>
    <p v-else-if="error" class="error-msg">{{ error }}</p>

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
  color: var(--accent);
}

.page-desc {
  color: var(--text-muted);
}

.meta-block {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  padding: 20px;
  margin-bottom: 14px;
}

.meta-block h2 {
  margin-bottom: 12px;
  font-size: 1.05rem;
}

.chart-hint {
  color: var(--text-muted);
  font-size: 0.88rem;
  margin: -4px 0 14px;
}

.delta-subtitle {
  margin: 20px 0 10px;
  font-size: 0.95rem;
  color: var(--text-secondary);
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
  font-size: 0.9rem;
  border-bottom: 1px dashed var(--border);
  padding-bottom: 8px;
}

.row-item:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.name {
  color: var(--text-secondary);
}

.species-link {
  color: var(--accent);
  text-decoration: none;
  font-weight: 600;
}

.species-link:hover {
  text-decoration: underline;
}

.value {
  font-weight: 700;
}

.value.up {
  color: #f97373;
}

.value.down {
  color: #60a5fa;
}
</style>
