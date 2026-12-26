<script setup>
import { useBattlePreference } from '../composables/useBattlePreference'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { fetchMetaTrends } from '../api/metaTrends'
import { vgcMetaApi, isOpggMetaSource, rankedSourceLabel } from '../api/vgcMeta'
import RankedSourceAttribution from '../components/RankedSourceAttribution.vue'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { localizedName } from '../utils/localizedName'
import { getMoveLookupMap, localizedMoveLabelFromMeta } from '../utils/moveCatalog'
import { buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import SpeciesTrendLineChart from '../components/SpeciesTrendLineChart.vue'
import { getPokemonImageUrl } from '../utils/pokemonImage'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const loading = ref(false)
const error = ref('')
const trend = ref(null)
const ranked = ref(null)
const battleMode = ref(useBattlePreference().mode.value)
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

// 預設只看「本季或上季排進前 100 名」的寶可夢，避免榜尾冷門寶可夢的大幅波動佔滿版面
const TOP_SCOPE = 100
const MOVERS_PER_COLUMN = 10
const scope = ref('top')
const scopeOptions = computed(() => [
  { value: 'top', label: t('metaTrendsPage.scopeTop', { n: TOP_SCOPE }) },
  { value: 'all', label: t('metaTrendsPage.scopeAll') },
])
const battleModeOptions = computed(() => [
  { value: 'single', label: t('vgcMetaPage.modeSingle') },
  { value: 'double', label: t('vgcMetaPage.modeDouble') },
])

const rankedMovers = computed(() => {
  const rows = Array.isArray(ranked.value?.speciesRankings) ? ranked.value.speciesRankings : []
  return rows
    .map((row) => {
      const rank = Number(row.rank)
      const change = Number(row.rankChange)
      // rankChange > 0 代表名次往前，所以上季名次 = 本季名次 + rankChange
      return { ...row, rank, change, prevRank: rank + change }
    })
    .filter((row) => Number.isFinite(row.rank) && Number.isFinite(row.change) && row.change !== 0)
    .filter((row) => scope.value === 'all' || Math.min(row.rank, row.prevRank) <= TOP_SCOPE)
})

const risers = computed(() =>
  rankedMovers.value
    .filter((row) => row.change > 0)
    .sort((a, b) => b.change - a.change || a.rank - b.rank)
    .slice(0, MOVERS_PER_COLUMN),
)

const fallers = computed(() =>
  rankedMovers.value
    .filter((row) => row.change < 0)
    .sort((a, b) => a.change - b.change || a.rank - b.rank)
    .slice(0, MOVERS_PER_COLUMN),
)

const moverColumns = computed(() => [
  { key: 'up', icon: 'trending_up', title: t('metaTrendsPage.risersTitle'), rows: risers.value },
  { key: 'down', icon: 'trending_down', title: t('metaTrendsPage.fallersTitle'), rows: fallers.value },
])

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

function speciesImage(slug) {
  const hit = pokemonBySlug.value.get(String(slug || '').toLowerCase())
  return hit ? getPokemonImageUrl(hit) : ''
}

function moveLabel(moveKey) {
  void locale.value
  const localized = localizedMoveLabelFromMeta(String(moveKey || ''), moveLookup.value)
  return localized || moveKey
}

onMounted(load)
</script>

<template>
  <div class="meta-trends-page container arena-page">
    <PageHeader icon="monitoring" :title="t('metaTrendsPage.title')">
      <template v-if="rankedSource" #actions>
        <SegmentedControl
        v-model="battleMode"
        size="sm"
        :options="battleModeOptions"
        :aria-label="t('vgcMetaPage.battleModeLabel')"
        @change="load()"
        />
      </template>
    </PageHeader>

    <AsyncState v-if="loading" />
    <AsyncState v-else-if="error" state="error" :message="error" />

    <template v-else-if="rankedSource">
      <div class="source-card arena-strip">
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
      </div>

      <div class="scope-row">
        <SegmentedControl
          v-model="scope"
          size="sm"
          :options="scopeOptions"
          :aria-label="t('metaTrendsPage.scopeLabel')"
        />
        <p v-if="scope === 'top'" class="chart-hint">{{ t('metaTrendsPage.scopeHint', { n: TOP_SCOPE }) }}</p>
      </div>

      <div class="mover-grid">
        <section v-for="col in moverColumns" :key="col.key" class="meta-block mover-card" :class="col.key">
          <h2 class="mover-title">
            <span translate="no" class="material-symbols-rounded mover-title-icon" aria-hidden="true">{{ col.icon }}</span>
            {{ col.title }}
          </h2>
          <ol v-if="col.rows.length" class="mover-list">
            <li v-for="row in col.rows" :key="row.speciesId">
              <router-link :to="speciesDetailPath(row.speciesId)" class="mover-row">
                <img
                  v-if="speciesImage(row.speciesId)"
                  :src="speciesImage(row.speciesId)"
                  alt=""
                  class="mover-img"
                  loading="lazy"
                  width="44"
                  height="44"
                />
                <span v-else class="mover-img mover-img-empty" aria-hidden="true"></span>
                <span class="mover-body">
                  <span class="mover-name">{{ speciesLabel(row.speciesId) }}</span>
                  <span class="mover-ranks">{{ t('metaTrendsPage.rankMove', { prev: row.prevRank, rank: row.rank }) }}</span>
                </span>
                <span class="mover-change">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ row.change > 0 ? 'arrow_upward' : 'arrow_downward' }}</span>
                  {{ formatRankChange(row.change) }}
                </span>
              </router-link>
            </li>
          </ol>
          <p v-else class="chart-hint">{{ t('metaTrendsPage.rankedEmpty') }}</p>
        </section>
      </div>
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
  max-width: 1080px;
}

.source-card {
  padding: 12px 16px;
  margin-bottom: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
}

.scope-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-bottom: 16px;
}

.chart-hint {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}

.mover-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.meta-block {
  margin-bottom: 24px;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
}

.meta-block > h2 {
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 12px;
}

.mover-card {
  margin-bottom: 0;
}

.mover-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mover-card.up .mover-title-icon,
.mover-card.up .mover-change {
  color: var(--success);
}

.mover-card.down .mover-title-icon,
.mover-card.down .mover-change {
  color: var(--danger);
}

.mover-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.mover-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  transition: background 0.15s ease;
}

.mover-row:hover {
  background: var(--bg-card-hover);
}

.mover-img {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  object-fit: contain;
}

.mover-img-empty {
  border-radius: 50%;
  background: var(--bg-glass);
}

.mover-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.mover-name {
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mover-ranks {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.mover-change {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.mover-change .material-symbols-rounded {
  font-size: 18px;
}

.delta-subtitle {
  margin: 18px 0 8px;
  font-size: var(--fs-md);
}

.rows {
  display: flex;
  flex-direction: column;
}

.row-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}

.row-item:last-child {
  border-bottom: none;
}

.name {
  color: var(--text-primary);
}

.value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.value.up {
  color: var(--success);
}

.value.down {
  color: var(--danger);
}

@media (max-width: 768px) {
  .mover-grid {
    grid-template-columns: 1fr;
  }

  .meta-block {
    padding: 16px;
  }
}

.mover-card.up { border-top: 3px solid var(--success); }
.mover-card.down { border-top: 3px solid var(--danger); }
.mover-card .mover-change { font: italic 900 24px/1 var(--arena-numbers); }
.mover-row { min-height: 56px; }
@media(max-width: 640px) {
  .mover-grid .mover-card { min-width: 0; padding: 14px; }
  .meta-trends-page :deep(.segment) { min-height: 44px; white-space: normal; }
}
</style>
