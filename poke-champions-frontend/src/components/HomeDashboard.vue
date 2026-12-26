<script setup>
import { useBattlePreference } from '../composables/useBattlePreference'
/**
 * 首頁儀表板：我的隊伍、排位分數線、熱門寶可夢前 5 名、最新消息、近期賽事。
 * 各塊各自載入、各自失敗，不互相影響。分數線沒有資料時整塊不顯示。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseButton from './ui/BaseButton.vue'
import { useLocalePath } from '../composables/useLocalePath'
import { useTeamStore } from '../composables/useTeamStore'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { vgcMetaApi, isOpggMetaSource } from '../api/vgcMeta'
import { fetchOfficialNews, newsSourceHref } from '../api/officialNews'
import { buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'

const TOP_N = 5
const LIST_N = 4
const VGC_FORMAT = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const TOURNAMENT_FORMATS = [...new Set([VGC_FORMAT, 'M-C', 'M-B', 'M-A'])]
const NEWS_LOCALE = { 'zh-TW': 'tc', en: 'en', ja: 'ja' }

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const { teamMembers } = useTeamStore()
const { fetchSnapshot } = useVgcMetaCached()
const rankedSource = isOpggMetaSource()

// ── 我的隊伍（存在此瀏覽器的建構器隊伍） ──
const teamPokemon = computed(() => teamMembers.map((m) => m?.pokemon || null))
const teamCount = computed(() => teamPokemon.value.filter(Boolean).length)

// ── 熱門寶可夢 ──
const metaState = ref('loading') // loading | ready | error
const metaRows = ref([])
const slugMap = ref(new Map())

const { mode } = useBattlePreference()
let metaRequest = 0
async function loadMeta() {
  const id = ++metaRequest
  metaState.value = 'loading'
  try {
    const [snapshot, roster] = await Promise.all([
      fetchSnapshot(rankedSource ? { battleMode: mode.value } : { format: VGC_FORMAT }),
      pokemonRosterApi.getPokemonList().catch(() => ({ data: [] })),
    ])
    if (id !== metaRequest) return
    slugMap.value = buildPokemonByLimitlessSlugMap(Array.isArray(roster.data) ? roster.data : [])
    const rows = rankedSource
      ? [...(snapshot?.speciesRankings || [])].sort((a, b) => (Number(a.rank) || 9999) - (Number(b.rank) || 9999))
      : [...(snapshot?.speciesBring || [])].sort((a, b) => b.bringRate - a.bringRate)
    metaRows.value = rows.slice(0, TOP_N)
    metaState.value = 'ready'
  } catch {
    if (id === metaRequest) metaState.value = 'error'
  }
}

const topSpecies = computed(() => {
  void locale.value
  return metaRows.value.map((row, idx) => {
    const pokemon = slugMap.value.get(String(row.speciesId || '').toLowerCase()) || null
    const change = Number(row.rankChange)
    return {
      key: row.speciesId,
      rank: row.rank || idx + 1,
      name: pokemon ? localizedName(pokemon) : row.speciesId,
      sprite: pokemon ? getPokemonImageUrl(pokemon) : '',
      to: pokemon ? localePath(`/pokemon/${pokemon.apiName}`) : localePath('/meta'),
      isNew: rankedSource && !!row.isNew,
      change: rankedSource && Number.isFinite(change) ? change : null,
      rate: rankedSource || row.bringRate == null ? '' : `${(Number(row.bringRate) * 100).toFixed(1)}%`,
    }
  })
})

function changeLabel(change) {
  if (change > 0) return t('vgcMetaPage.rankUp', { n: change })
  if (change < 0) return t('vgcMetaPage.rankDown', { n: Math.abs(change) })
  return t('vgcMetaPage.rankSame')
}

// ── 排位分數線（OP.GG 最強訓練家；分數為顯示值 ×1000） ──
const CUTOFF_MODES = ['single', 'double']
const cutoffData = ref(null)

async function loadCutoffs() {
  try {
    const { data } = await vgcMetaApi.getRankedCutoffs()
    cutoffData.value = data
  } catch {
    cutoffData.value = null
  }
}

const cutoffModes = computed(() => {
  void locale.value
  const rows = Array.isArray(cutoffData.value?.modes) ? cutoffData.value.modes : []
  const scale = Number(cutoffData.value?.scoreScale) || 1000
  const fmt = (v) => (v == null ? '—' : (Number(v) / scale).toLocaleString(locale.value, {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
    useGrouping: false,
  }))
  return CUTOFF_MODES
    .map((mode) => rows.find((r) => r.battleMode === mode))
    .filter((r) => r && (r.top300Score != null || r.top1000Score != null))
    .map((r) => ({
      mode: r.battleMode,
      season: String(r.season || '').toUpperCase(),
      updated: formatDate(r.sourceUpdatedAt || r.fetchedAt),
      lines: [
        { key: 'top1', value: fmt(r.topScore) },
        { key: 'top300', value: fmt(r.top300Score) },
        { key: 'top1000', value: fmt(r.top1000Score) },
      ],
    }))
})

const cutoffSourceUrl = computed(() => cutoffData.value?.sourceUrl || 'https://op.gg/pokemon-champions/leaderboards')

// ── 最新消息 ──
const newsState = ref('loading')
const newsItems = ref([])
let newsReq = 0

async function loadNews() {
  const id = ++newsReq
  newsState.value = 'loading'
  try {
    const data = await fetchOfficialNews(NEWS_LOCALE[locale.value] || 'en', LIST_N)
    if (id !== newsReq) return
    newsItems.value = (Array.isArray(data?.items) ? data.items : []).slice(0, LIST_N)
    newsState.value = 'ready'
  } catch {
    if (id === newsReq) newsState.value = 'error'
  }
}

// ── 近期賽事（目前賽制沒有資料時，改看最近一個有資料的賽制） ──
const tournamentState = ref('loading')
const tournaments = ref([])

async function loadTournaments() {
  tournamentState.value = 'loading'
  try {
    let rows = []
    for (const format of TOURNAMENT_FORMATS) {
      const { data } = await vgcMetaApi.listTournaments({ format, page: 0, size: LIST_N })
      rows = (Array.isArray(data?.content) ? data.content : []).map((row) => ({ ...row, format: row.format || format }))
      if (rows.length) break
    }
    tournaments.value = rows
    tournamentState.value = 'ready'
  } catch {
    tournamentState.value = 'error'
  }
}

function formatDate(raw) {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return d.toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}

function newsDate(item) {
  return formatDate(item?.publishedAt || item?.publishedAtText || item?.fetchedAt)
}

onMounted(() => {
  loadMeta()
  loadCutoffs()
  loadNews()
  loadTournaments()
})
watch(locale, loadNews)
if (rankedSource) watch(mode, loadMeta)
</script>

<template>
  <section class="dashboard container" :aria-label="t('home.dashboard.title')">
    <!-- 我的隊伍 -->
    <article v-if="teamCount" class="dash-card team-card">
      <div class="team-main">
        <h2 class="dash-title">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">groups</span>
          {{ t('home.dashboard.team.title') }}
          <span class="team-count">{{ teamCount }}/6</span>
        </h2>
        <ul class="team-slots" :aria-label="t('home.dashboard.team.title')">
          <li v-for="(p, i) in teamPokemon" :key="i" class="team-slot" :class="{ empty: !p }">
            <img v-if="p" :src="getPokemonImageUrl(p)" :alt="localizedName(p)" :title="localizedName(p)" loading="lazy" />
          </li>
        </ul>
      </div>
      <div class="team-actions">
        <BaseButton variant="primary" icon="edit" :to="localePath('/team-builder')">
          {{ t('home.dashboard.team.continue') }}
        </BaseButton>
        <BaseButton icon="summarize" :to="localePath('/team-overview')">
          {{ t('teamBuilder.viewOverview') }}
        </BaseButton>
      </div>
    </article>

    <!-- 排位分數線（沒有資料就不顯示） -->
    <article v-if="cutoffModes.length" class="dash-card cutoff-card">
      <header class="dash-head">
        <h2 class="dash-title">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">military_tech</span>
          {{ t('home.dashboard.cutoffs.title') }}
        </h2>
        <a :href="cutoffSourceUrl" target="_blank" rel="noopener noreferrer" class="dash-more">
          {{ t('home.dashboard.cutoffs.source') }}: OP.GG
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
        </a>
      </header>
      <div class="cutoff-grid">
        <section v-for="m in cutoffModes" :key="m.mode" class="cutoff-mode" :aria-label="t('home.dashboard.cutoffs.' + m.mode)">
          <div class="cutoff-mode-head">
            <span class="cutoff-mode-name">{{ t('home.dashboard.cutoffs.' + m.mode) }}</span>
            <span class="row-meta">
              <template v-if="m.season">{{ t('home.dashboard.cutoffs.season', { season: m.season }) }}</template>
              <template v-if="m.season && m.updated"> · </template>
              <template v-if="m.updated">{{ t('home.dashboard.cutoffs.updated', { date: m.updated }) }}</template>
            </span>
          </div>
          <dl class="cutoff-lines">
            <div v-for="line in m.lines" :key="line.key" class="cutoff-line">
              <dt>{{ t('home.dashboard.cutoffs.' + line.key) }}</dt>
              <dd>{{ line.value }}</dd>
            </div>
          </dl>
        </section>
      </div>
    </article>

    <div class="dash-grid">
      <!-- 熱門寶可夢 -->
      <article class="dash-card">
        <header class="dash-head">
          <h2 class="dash-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">leaderboard</span>
            {{ t('home.dashboard.meta.title', { n: TOP_N }) }}
          </h2>
          <router-link :to="localePath('/meta')" class="dash-more">
            {{ t('home.dashboard.more') }}
            <span class="sr-only">{{ t('nav.vgcMeta') }}</span>
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">chevron_right</span>
          </router-link>
        </header>
        <p v-if="metaState === 'loading'" class="dash-state" role="status">{{ t('common.loading') }}</p>
        <p v-else-if="metaState === 'error'" class="dash-state">{{ t('home.dashboard.loadError') }}</p>
        <p v-else-if="!topSpecies.length" class="dash-state">{{ t('home.dashboard.empty') }}</p>
        <ol v-else class="dash-list">
          <li v-for="s in topSpecies" :key="s.key">
            <router-link :to="s.to" class="dash-row species-row">
              <span class="species-rank">{{ s.rank }}</span>
              <img v-if="s.sprite" :src="s.sprite" alt="" class="species-sprite" width="40" height="40" loading="lazy" decoding="async" />
              <span v-else class="species-sprite" aria-hidden="true"></span>
              <span class="row-title">{{ s.name }}</span>
              <span v-if="s.isNew" class="chip accent">{{ t('vgcMetaPage.rankNew') }}</span>
              <span v-else-if="s.change !== null" class="chip" :class="{ up: s.change > 0, down: s.change < 0 }">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">
                  {{ s.change > 0 ? 'arrow_upward' : s.change < 0 ? 'arrow_downward' : 'remove' }}
                </span>
                <span aria-hidden="true">{{ Math.abs(s.change) || '' }}</span>
                <span class="sr-only">{{ changeLabel(s.change) }}</span>
              </span>
              <span v-else-if="s.rate" class="chip accent">{{ s.rate }}</span>
            </router-link>
          </li>
        </ol>
      </article>

      <!-- 最新消息 -->
      <article class="dash-card">
        <header class="dash-head">
          <h2 class="dash-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">feed</span>
            {{ t('home.dashboard.news.title') }}
          </h2>
          <router-link :to="localePath('/news')" class="dash-more">
            {{ t('home.dashboard.more') }}
            <span class="sr-only">{{ t('nav.news') }}</span>
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">chevron_right</span>
          </router-link>
        </header>
        <p v-if="newsState === 'loading'" class="dash-state" role="status">{{ t('common.loading') }}</p>
        <p v-else-if="newsState === 'error'" class="dash-state">{{ t('home.dashboard.loadError') }}</p>
        <p v-else-if="!newsItems.length" class="dash-state">{{ t('home.dashboard.empty') }}</p>
        <ul v-else class="dash-list">
          <li v-for="item in newsItems" :key="item.id || item.sourceUrl">
            <a :href="newsSourceHref(item)" target="_blank" rel="noopener noreferrer" class="dash-row stacked">
              <span class="row-meta">{{ newsDate(item) }}</span>
              <span class="row-title clamp">{{ item.title }}</span>
            </a>
          </li>
        </ul>
      </article>

      <!-- 近期賽事 -->
      <article class="dash-card">
        <header class="dash-head">
          <h2 class="dash-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">emoji_events</span>
            {{ t('home.dashboard.tournaments.title') }}
          </h2>
          <router-link :to="localePath('/tournaments')" class="dash-more">
            {{ t('home.dashboard.more') }}
            <span class="sr-only">{{ t('nav.tournaments') }}</span>
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">chevron_right</span>
          </router-link>
        </header>
        <p v-if="tournamentState === 'loading'" class="dash-state" role="status">{{ t('common.loading') }}</p>
        <p v-else-if="tournamentState === 'error'" class="dash-state">{{ t('home.dashboard.loadError') }}</p>
        <p v-else-if="!tournaments.length" class="dash-state">{{ t('home.dashboard.empty') }}</p>
        <ul v-else class="dash-list">
          <li v-for="row in tournaments" :key="row.tournamentId">
            <router-link
              :to="{ path: localePath('/tournaments/' + row.tournamentId), query: { format: row.format } }"
              class="dash-row stacked"
            >
              <span class="row-meta">
                {{ formatDate(row.tournamentDate) }}
                <template v-if="row.players != null"> · {{ t('home.dashboard.tournaments.players', { n: row.players }) }}</template>
                · {{ row.format }}
              </span>
              <span class="row-title clamp">{{ row.name || '-' }}</span>
            </router-link>
          </li>
        </ul>
      </article>
    </div>
  </section>
</template>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.dash-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
}

.dash-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  backdrop-filter: var(--glass-blur);
}

.dash-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}

.dash-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: var(--fs-md);
  font-weight: 700;
  color: var(--text-primary);
}

.dash-title .material-symbols-rounded {
  font-size: 20px;
  color: var(--accent-text);
}

.dash-more {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  min-height: 32px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.dash-more:hover { color: var(--text-primary); }
.dash-more .material-symbols-rounded { font-size: 18px; }

.dash-state,
.dash-empty {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
}

.dash-state {
  padding: var(--space-6) 0;
  text-align: center;
}

.dash-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.dash-list li + li { border-top: 1px solid var(--border); }

.dash-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 48px;
  margin: 0 calc(var(--space-2) * -1);
  padding: 6px var(--space-2);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  transition: background 0.15s ease;
}

.dash-row:hover { background: var(--bg-glass); }

.dash-row.stacked {
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  gap: 2px;
  min-height: 56px;
}

.row-title {
  flex: 1;
  min-width: 0;
  font-size: var(--fs-sm);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-title.clamp {
  flex: none;
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  line-height: 1.45;
}

.row-meta {
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.species-rank {
  width: 20px;
  flex-shrink: 0;
  text-align: center;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.species-sprite {
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  object-fit: contain;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.chip .material-symbols-rounded { font-size: 16px; }
.chip.up { color: var(--success); background: color-mix(in srgb, var(--success) 14%, transparent); }
.chip.down { color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, transparent); }
.chip.accent { color: var(--accent-text); background: var(--accent-soft); }

/* 我的隊伍 */
.team-card {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-4);
}

.team-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-5);
  min-width: 0;
}

.team-count {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-secondary);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}

.team-slots {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: var(--space-2);
}

.team-slot {
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
}

.team-slot.empty { border: 1px dashed var(--border-light); background: none; }
.team-slot img { width: 44px; height: 44px; object-fit: contain; }

.team-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

/* 排位分數線 */
.cutoff-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
}

.cutoff-mode {
  min-width: 0;
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
}

.cutoff-mode-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  margin-bottom: var(--space-2);
}

.cutoff-mode-name {
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-primary);
}

.cutoff-lines {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
  margin: 0;
}

.cutoff-line {
  min-width: 0;
}

.cutoff-line dt {
  color: var(--text-secondary);
  font-size: var(--fs-xs);
}

.cutoff-line dd {
  margin: 2px 0 0;
  color: var(--text-primary);
  font-size: var(--fs-md);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@media (max-width: 1024px) {
  .dash-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 640px) {
  .dash-grid { grid-template-columns: minmax(0, 1fr); }
  .cutoff-grid { grid-template-columns: minmax(0, 1fr); }
  .team-slot { width: min(42px, 11vw); height: min(42px, 11vw); }
  .team-slot img { width: 95%; height: 95%; }
  .team-slots { gap: 4px; }
}
</style>
