<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fetchMetaRollSpecies, METAROLL_SOURCE } from '../api/vgcMeta'
import { getMoveLookupMap, localizedMoveLabelFromMeta } from '../utils/moveCatalog'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { useLocalePath } from '../composables/useLocalePath'

/**
 * 寶可夢頁「賽場統計」雙打區塊：MetaRoll 的對戰相性、性格、能力點配置。
 * 來源條款要求標示 MetaRoll 並附連結，且不可暗示官方。
 */
const props = defineProps({
  speciesId: { type: String, default: '' },
  /** 圖鑑名冊，用來把對手 apiName 轉成多語名稱與圖片 */
  roster: { type: Array, default: () => [] },
})

const { t, te, locale } = useI18n()
const { localePath } = useLocalePath()

const data = ref(null)
const loading = ref(false)
const moveLookup = ref(null)
let reqId = 0

watch(
  () => props.speciesId,
  async (sid) => {
    const id = (reqId += 1)
    data.value = null
    if (!sid) return
    loading.value = true
    try {
      const [body, moves] = await Promise.all([
        fetchMetaRollSpecies(sid),
        getMoveLookupMap().catch(() => null),
      ])
      if (id !== reqId) return
      data.value = body && !body.message ? body : null
      moveLookup.value = moves
    } catch {
      if (id === reqId) data.value = null
    } finally {
      if (id === reqId) loading.value = false
    }
  },
  { immediate: true },
)

const rosterByApiName = computed(() => {
  const map = new Map()
  for (const p of props.roster || []) {
    if (p?.apiName && !p.isMega && !map.has(p.apiName.toLowerCase())) map.set(p.apiName.toLowerCase(), p)
  }
  return map
})

function opponentRows(list) {
  void locale.value
  if (!Array.isArray(list)) return []
  return list.slice(0, 6).map((o) => {
    const p = o.speciesId ? rosterByApiName.value.get(String(o.speciesId).toLowerCase()) : null
    return { key: o.name, pokemon: p, label: p ? localizedName(p) : o.name, games: o.games }
  })
}

function moveRows(list) {
  void locale.value
  if (!Array.isArray(list)) return []
  return list.slice(0, 6).map((m) => ({
    key: m.name,
    label: localizedMoveLabelFromMeta(m.name, moveLookup.value) || m.name,
    percent: m.percent,
  }))
}

const beats = computed(() => opponentRows(data.value?.matchups?.beats))
const losesTo = computed(() => opponentRows(data.value?.matchups?.losesTo))
const beatsWith = computed(() => moveRows(data.value?.matchups?.beatsWith))
const beatenBy = computed(() => moveRows(data.value?.matchups?.beatenBy))

const natures = computed(() => {
  void locale.value
  const rows = data.value?.natures
  if (!Array.isArray(rows)) return []
  return rows.slice(0, 5).map((n) => {
    const key = `pokemon.natures.${String(n.name).toLowerCase()}`
    return { key: n.name, label: te(key) ? t(key) : n.name, percent: n.percent }
  })
})

const STAT_KEYS = [
  ['hp', 'hp'],
  ['atk', 'attack'],
  ['def', 'defense'],
  ['spa', 'specialAttack'],
  ['spd', 'specialDefense'],
  ['spe', 'speed'],
]

const spreads = computed(() => {
  void locale.value
  const rows = data.value?.spreads
  if (!Array.isArray(rows)) return []
  return rows.slice(0, 5).map((s, i) => ({
    key: i,
    parts: STAT_KEYS.filter(([k]) => (s.statPoints?.[k] ?? 0) > 0).map(([k, label]) => ({
      label: t(`pokemon.stats.${label}`),
      value: s.statPoints[k],
    })),
    percent: s.percent,
  }))
})

const hasAny = computed(
  () =>
    beats.value.length ||
    losesTo.value.length ||
    beatsWith.value.length ||
    beatenBy.value.length ||
    natures.value.length ||
    spreads.value.length,
)

function pct(v) {
  if (v == null || Number.isNaN(Number(v))) return '—'
  return `${Number(v).toFixed(1)}%`
}

function games(n) {
  if (n == null) return ''
  return t('pokemonDetail.metaRoll.games', { n: Number(n).toLocaleString() })
}

const updatedLine = computed(() => {
  const d = data.value
  if (!d) return ''
  const when = d.capturedAt ? new Date(d.capturedAt) : null
  const loc = locale.value === 'ja' ? 'ja-JP' : locale.value?.startsWith('en') ? 'en-US' : 'zh-TW'
  return t('pokemonDetail.metaRoll.summary', {
    season: d.season || '—',
    updated: when && !Number.isNaN(when.getTime()) ? when.toLocaleString(loc, { dateStyle: 'medium', timeStyle: 'short' }) : '—',
  })
})
</script>

<template>
  <div v-if="!loading && data && hasAny" class="metaroll-panel">
    <h3 class="metaroll-title">{{ t('pokemonDetail.metaRoll.title') }}</h3>
    <p class="metaroll-summary">{{ updatedLine }}</p>

    <div v-if="beats.length || losesTo.length" class="metaroll-grid">
      <div v-if="beats.length" class="metaroll-card">
        <h4>{{ t('pokemonDetail.metaRoll.beats') }}</h4>
        <ul class="metaroll-list">
          <li v-for="row in beats" :key="row.key">
            <router-link v-if="row.pokemon" :to="localePath(`/pokemon/${row.pokemon.apiName}`)" class="metaroll-mon">
              <img :src="getPokemonImageUrl(row.pokemon)" alt="" width="28" height="28" loading="lazy" />
              {{ row.label }}
            </router-link>
            <span v-else class="metaroll-mon">{{ row.label }}</span>
            <span class="num">{{ games(row.games) }}</span>
          </li>
        </ul>
      </div>
      <div v-if="losesTo.length" class="metaroll-card">
        <h4>{{ t('pokemonDetail.metaRoll.losesTo') }}</h4>
        <ul class="metaroll-list">
          <li v-for="row in losesTo" :key="row.key">
            <router-link v-if="row.pokemon" :to="localePath(`/pokemon/${row.pokemon.apiName}`)" class="metaroll-mon">
              <img :src="getPokemonImageUrl(row.pokemon)" alt="" width="28" height="28" loading="lazy" />
              {{ row.label }}
            </router-link>
            <span v-else class="metaroll-mon">{{ row.label }}</span>
            <span class="num">{{ games(row.games) }}</span>
          </li>
        </ul>
      </div>
    </div>

    <div v-if="beatsWith.length || beatenBy.length" class="metaroll-grid">
      <div v-if="beatsWith.length" class="metaroll-card">
        <h4>{{ t('pokemonDetail.metaRoll.beatsWith') }}</h4>
        <ul class="metaroll-list">
          <li v-for="row in beatsWith" :key="row.key">
            <span>{{ row.label }}</span>
            <span class="num">{{ pct(row.percent) }}</span>
          </li>
        </ul>
      </div>
      <div v-if="beatenBy.length" class="metaroll-card">
        <h4>{{ t('pokemonDetail.metaRoll.beatenBy') }}</h4>
        <ul class="metaroll-list">
          <li v-for="row in beatenBy" :key="row.key">
            <span>{{ row.label }}</span>
            <span class="num">{{ pct(row.percent) }}</span>
          </li>
        </ul>
      </div>
    </div>
    <p v-if="beatsWith.length || beatenBy.length" class="metaroll-note">{{ t('pokemonDetail.metaRoll.movesNote') }}</p>

    <div v-if="natures.length || spreads.length" class="metaroll-grid">
      <div v-if="natures.length" class="metaroll-card">
        <h4>{{ t('pokemonDetail.metaRoll.natures') }}</h4>
        <ul class="metaroll-list">
          <li v-for="row in natures" :key="row.key">
            <span>{{ row.label }}</span>
            <span class="num">{{ pct(row.percent) }}</span>
          </li>
        </ul>
      </div>
      <div v-if="spreads.length" class="metaroll-card">
        <h4>{{ t('pokemonDetail.metaRoll.spreads') }}</h4>
        <ul class="metaroll-list">
          <li v-for="row in spreads" :key="row.key">
            <span class="metaroll-spread">
              <span v-for="part in row.parts" :key="part.label">{{ part.label }} {{ part.value }}</span>
            </span>
            <span class="num">{{ pct(row.percent) }}</span>
          </li>
        </ul>
      </div>
    </div>
    <p v-if="spreads.length" class="metaroll-note">{{ t('pokemonDetail.metaRoll.spreadsNote') }}</p>

    <p class="metaroll-attribution">
      {{ t('pokemonDetail.metaRoll.providedBy') }}
      <a :href="METAROLL_SOURCE.url" target="_blank" rel="noopener noreferrer">{{ METAROLL_SOURCE.label }}</a>
    </p>
  </div>
</template>

<style scoped>
.metaroll-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.metaroll-title {
  margin: 0;
  font-size: var(--fs-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--text-muted);
}
.metaroll-summary,
.metaroll-note,
.metaroll-attribution {
  margin: 0;
  font-size: var(--fs-sm);
  opacity: 0.75;
}
.metaroll-attribution a {
  color: inherit;
  text-decoration: underline;
}
.metaroll-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px;
}
.metaroll-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-secondary);
}
.metaroll-card h4 {
  margin: 0 0 6px;
  font-size: var(--fs-sm);
  font-weight: 700;
}
.metaroll-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--fs-sm);
}
.metaroll-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
}
.metaroll-mon {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: inherit;
  text-decoration: none;
}
a.metaroll-mon:hover {
  text-decoration: underline;
}
.metaroll-spread {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px 8px;
}
.num {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  opacity: 0.85;
}
</style>
