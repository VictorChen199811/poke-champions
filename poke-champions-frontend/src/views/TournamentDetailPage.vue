<script setup>
import BaseButton from '../components/ui/BaseButton.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { vgcMetaApi } from '../api/vgcMeta'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import { getMoveLookupMap, localizedMoveLabelFromMeta } from '../utils/moveCatalog'
import { getItemLookupMap, itemFromMetaLabel, localizedItemLabelFromMeta } from '../utils/itemCatalog'
import { getAbilityLookupMap, localizedAbilityLabelFromMeta } from '../utils/abilityCatalog'
import { localizedName } from '../utils/localizedName'
import { setPageSeo } from '../seo/runtime'
import PokemonSprite from '../components/ui/PokemonSprite.vue'
import ItemIcon from '../components/ItemIcon.vue'

const route = useRoute()
const { t, locale } = useI18n()
const { localePath } = useLocalePath()

const loading = ref(true)
const error = ref('')
const tournament = ref(null)
const standings = ref([])
/** 從列表帶過來的賽制，只用來讓「返回賽事列表」回到同一個賽制；查詢詳情只靠賽事 ID */
const listFormat = computed(() => String(route.query.format || ''))
const notFound = ref(false)
const expandedRows = ref(new Set())
const slugMap = ref(new Map())
const moveLookup = ref(null)
const itemLookup = ref(null)
const abilityLookup = ref(null)

const TOP_N = 16
const tournamentId = computed(() => String(route.params.tournamentId || ''))
const hasRows = computed(() => standings.value.length > 0)
const visibleStandings = computed(() => standings.value.slice(0, TOP_N))
const limitlessUrl = computed(
  () => `https://play.limitlesstcg.com/tournament/${encodeURIComponent(tournamentId.value)}/standings`,
)

async function loadCatalogs() {
  try {
    const [roster, moveMap, itemMap, abilityMap] = await Promise.all([
      pokemonRosterApi.getPokemonList().then((r) => r.data),
      getMoveLookupMap(),
      getItemLookupMap(),
      getAbilityLookupMap(),
    ])
    slugMap.value = buildPokemonByLimitlessSlugMap(Array.isArray(roster) ? roster : [])
    moveLookup.value = moveMap
    itemLookup.value = itemMap
    abilityLookup.value = abilityMap
  } catch {
    /* non-critical */
  }
}

let detailReqId = 0
async function fetchDetail() {
  if (!tournamentId.value) return
  const id = ++detailReqId
  loading.value = true
  error.value = ''
  notFound.value = false
  try {
    // 不帶 format：後端用 ID 就查得到；帶了而賽制不符會回 404，舊連結和分享連結就會壞
    const { data } = await vgcMetaApi.getTournamentDetail(tournamentId.value)
    if (id !== detailReqId) return
    tournament.value = data?.tournament || null
    standings.value = Array.isArray(data?.standings) ? data.standings : []
    if (tournament.value) setPageSeo({ noindex: false })
    if (!tournament.value) {
      notFound.value = true
      error.value = t('tournaments.detail.notFound')
      setPageSeo({ noindex: true })
    }
  } catch (e) {
    if (id !== detailReqId) return
    tournament.value = null
    standings.value = []
    notFound.value = e?.response?.status === 404
    error.value = notFound.value ? t('tournaments.detail.notFound') : t('tournaments.detail.loadError')
    if (notFound.value) setPageSeo({ noindex: true })
  } finally {
    if (id === detailReqId) loading.value = false
  }
}

function formatDate(raw) {
  if (!raw) return '-'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString(locale.value)
}

function wltLabel(row) {
  const w = row?.wins ?? '-'
  const l = row?.losses ?? '-'
  const tt = row?.ties ?? '-'
  return `${w}-${l}-${tt}`
}

function decklistMons(row) {
  return Array.isArray(row?.decklist) ? row.decklist : []
}

// Limitless 簡化 ID → 本站 slug 的對應表（與後端 LIMITLESS_STATIC_ALIASES 保持一致）
const LIMITLESS_SLUG_OVERRIDES = {
  'aegislash': 'aegislash-shield',
  'maushold': 'maushold-family-of-four',
  'mimikyu': 'mimikyu-disguised',
  'morpeko': 'morpeko-full-belly',
  'palafin': 'palafin-zero',
  'tatsugiri': 'tatsugiri-curly',
  'tauros-paldea-aqua': 'tauros-paldea-aqua-breed',
  'tauros-paldea-blaze': 'tauros-paldea-blaze-breed',
  'tauros-paldea-combat': 'tauros-paldea-combat-breed',
  'indeedee': 'indeedee-male',
  'meowstic': 'meowstic-male',
}

function resolveSlug(id) {
  const map = slugMap.value
  if (!map.size) return null
  // 1. 靜態 override 表（涵蓋 Limitless 省略形態後綴的情況）
  const override = LIMITLESS_SLUG_OVERRIDES[id]
  if (override && map.has(override)) return map.get(override)
  // 2. 直接命中
  const hit = map.get(id)
  if (hit) return hit
  // 3. 舊資料中可能存在的雙重 -mega 後綴（如 floette-mega-mega → floette-mega）
  const deMega = id.replace(/-mega-mega$/, '-mega')
  if (deMega !== id && map.has(deMega)) return map.get(deMega)
  // 4. 無性別後綴的物種（如 basculegion → basculegion-male）
  const maleFallback = `${id}-male`
  if (map.has(maleFallback)) return map.get(maleFallback)
  const femaleFallback = `${id}-female`
  if (map.has(femaleFallback)) return map.get(femaleFallback)
  // 只使用完整物種名稱回退，避免把非形態的連字號拆開。
  const base = id.replace(/-(mega(-[xy])?|gmax|alola|galar|hisui|paldea)$/, '')
  if (base !== id) return map.get(base) || map.get(LIMITLESS_SLUG_OVERRIDES[base]) || null
  return null
}

function spriteUrl(mon) {
  const id = (mon?.id || '').toLowerCase()
  if (!id) return ''
  const p = resolveSlug(id)
  if (p) return getPokemonImageUrl(p)
  return ''
}

function displayMonName(mon) {
  void locale.value
  const id = (mon?.id || '').toLowerCase()
  const p = id ? resolveSlug(id) : null
  if (p) return localizedName(p) || mon.name || slugToReadable(id)
  return mon.name || slugToReadable(id)
}

function displayMove(raw) {
  void locale.value
  const label = localizedMoveLabelFromMeta(raw, moveLookup.value)
  return label || slugToReadable(raw)
}

function displayItem(raw) {
  void locale.value
  const label = localizedItemLabelFromMeta(raw, itemLookup.value)
  return label || slugToReadable(raw)
}

function itemForDisplay(raw) {
  return itemFromMetaLabel(raw, itemLookup.value) || raw
}

function displayAbility(raw) {
  void locale.value
  return localizedAbilityLabelFromMeta(raw, abilityLookup.value)
}

function slugToReadable(slug) {
  if (!slug) return '-'
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

function toggleRow(key) {
  const s = new Set(expandedRows.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  expandedRows.value = s
}

function isExpanded(key) {
  return expandedRows.value.has(key)
}

function rowKey(row, idx) {
  return `${row.playerName || ''}-${row.placing ?? idx}`
}

watch(tournamentId, fetchDetail)
// 麵包屑最後一層顯示賽事名稱
watch(() => [tournament.value?.name || '', route.path], ([name]) => { if (name) setPageSeo({ crumbLabel: name }) })
onMounted(async () => {
  await Promise.all([fetchDetail(), loadCatalogs()])
})
</script>

<template>
  <div class="container arena-page tournament-detail-page">
    <div class="back-line">
      <router-link
        :to="{ path: localePath('/tournaments'), query: listFormat ? { format: listFormat } : {} }"
        class="back-link"
      >
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
        {{ t('tournaments.detail.backToList') }}
      </router-link>
      <span v-if="tournament?.format" class="format-field">
        {{ t('tournaments.detail.formatValue', { format: tournament.format }) }}
      </span>
    </div>

    <AsyncState v-if="loading" />

    <AsyncState v-else-if="error" state="error" icon="error" :message="error">
      <BaseButton v-if="!notFound" icon="refresh" @click="fetchDetail">{{ t('tournaments.detail.retry') }}</BaseButton>
    </AsyncState>

    <template v-else-if="tournament">
      <header class="header-card arena-strip">
        <div class="header-top">
          <h1 class="page-title race-title">{{ tournament.name || '-' }}</h1>
          <a
            :href="limitlessUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="limitless-link"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
            {{ t('tournaments.detail.viewOnLimitless') }}
          </a>
        </div>
        <div class="header-meta">
          <span class="meta-chip">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">calendar_month</span>
            {{ formatDate(tournament.tournamentDate) }}
          </span>
          <span class="meta-chip">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">groups</span>
            {{ tournament.players ?? '-' }}
          </span>
          <span class="meta-chip">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">sell</span>
            {{ tournament.format || '-' }}
          </span>
        </div>
      </header>

      <section class="standings-section">
        <h2 class="section-title">{{ t('tournaments.detail.standingsTitle') }}</h2>

        <AsyncState v-if="!hasRows" state="empty" icon="table_rows_narrow" :message="t('tournaments.detail.emptyStandings')" />

        <div v-else class="table-wrap">
          <table class="standings-table">
            <thead>
              <tr>
                <th class="col-placing">{{ t('tournaments.detail.colPlacing') }}</th>
                <th class="col-player">{{ t('tournaments.detail.colPlayer') }}</th>
                <th class="col-record">{{ t('tournaments.detail.colRecord') }}</th>
                <th class="col-team">{{ t('tournaments.detail.colTeam') }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="(row, idx) in visibleStandings" :key="rowKey(row, idx)">
                <tr
                  class="standing-row"
                  :class="{ expanded: isExpanded(rowKey(row, idx)) }"
                  @click="decklistMons(row).length > 0 && toggleRow(rowKey(row, idx))"
                >
                  <td class="col-placing" :data-rank="row.placing">{{ row.placing ?? '-' }}</td>
                  <td class="col-player">{{ row.playerName || '-' }}</td>
                  <td class="col-record">{{ wltLabel(row) }}</td>
                  <td class="col-team">
                    <div v-if="decklistMons(row).length > 0" class="team-sprites">
                      <PokemonSprite
                        v-for="(mon, mi) in decklistMons(row)"
                        :key="mi"
                        :src="spriteUrl(mon)"
                        :alt="displayMonName(mon)"
                        class="mini-sprite"
                        loading="lazy"
                      />
                    </div>
                    <span v-else class="no-team">-</span>
                  </td>
                </tr>
                <tr v-if="isExpanded(rowKey(row, idx))" class="expand-row">
                  <td colspan="4">
                    <div class="team-grid">
                      <div
                        v-for="(mon, mi) in decklistMons(row)"
                        :key="mi"
                        class="mon-card"
                      >
                        <div class="mon-header">
                          <PokemonSprite :src="spriteUrl(mon)" :alt="displayMonName(mon)" class="mon-sprite" loading="lazy" />
                          <div class="mon-name-block">
                            <span class="mon-name">{{ displayMonName(mon) }}</span>
                            <span v-if="mon.tera" class="tera-badge">
                              <span translate="no" class="material-symbols-rounded tera-icon" aria-hidden="true">diamond</span>
                              {{ mon.tera }}
                            </span>
                          </div>
                        </div>
                        <div class="mon-details">
                          <div class="detail-row">
                            <span class="detail-label">{{ t('tournaments.detail.ability') }}</span>
                            <span class="detail-value">{{ displayAbility(mon.ability) }}</span>
                          </div>
                          <div class="detail-row">
                            <span class="detail-label">{{ t('tournaments.detail.item') }}</span>
                            <span class="detail-value item-value">
                              <ItemIcon :item="itemForDisplay(mon.item)" :size="18" />
                              {{ displayItem(mon.item) }}
                            </span>
                          </div>
                          <div class="moves-section">
                            <span class="detail-label">{{ t('tournaments.detail.moves') }}</span>
                            <div class="moves-grid">
                              <span
                                v-for="(atk, ai) in (mon.attacks || [])"
                                :key="ai"
                                class="move-chip"
                              >{{ displayMove(atk) }}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.back-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  text-decoration: none;
  transition: color 0.2s;
}

.back-link:hover { color: var(--accent-text); }
.back-link .material-symbols-rounded { font-size: 18px; }

.format-field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}

.format-input {
  width: 96px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-primary);
}

/* ── header card ── */
.header-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 20px;
  margin-bottom: 20px;
}

.header-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.page-title {
  margin: 0;
  font-size: var(--fs-xl);
}

.limitless-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 14px;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--accent-text);
  background: var(--accent-soft);
  border-radius: var(--radius-sm);
  text-decoration: none;
  white-space: nowrap;
  transition: opacity 0.2s;
}

.limitless-link:hover { opacity: 0.82; }
.limitless-link .material-symbols-rounded { font-size: 15px; }

.header-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
}

.meta-chip .material-symbols-rounded { font-size: 15px; }

/* ── standings table ── */
.section-title {
  margin-bottom: 12px;
  font-size: var(--fs-md);
}

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.standings-table {
  width: 100%;
  border-collapse: collapse;
}

.standings-table th,
.standings-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  font-size: var(--fs-sm);
}

.standings-table thead th {
  position: sticky;
  top: 0;
  background: var(--bg-glass);
  font-weight: 700;
  color: var(--text-secondary);
  z-index: 1;
}

.col-placing { width: 60px; text-align: center; }
.col-record { width: 90px; white-space: nowrap; }
.col-team { min-width: 220px; }

.standing-row {
  cursor: pointer;
  transition: background 0.15s;
}

.standing-row:hover {
  background: var(--bg-card-hover, rgba(255, 255, 255, 0.03));
}

.standing-row.expanded {
  background: var(--accent-soft);
}

.standing-row td.col-placing { text-align: center; font-weight: 700; }

.team-sprites {
  display: flex;
  gap: 2px;
  align-items: center;
}

.mini-sprite {
  width: 32px;
  height: 32px;
  object-fit: contain;
  image-rendering: pixelated;
  border-radius: var(--radius-xs);
  background: var(--bg-glass);
}

.no-team {
  color: var(--text-muted);
}

/* ── expanded detail ── */
.expand-row td {
  padding: 0 12px 16px;
  background: var(--bg-card);
  border-bottom: 2px solid var(--border);
}

.team-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  padding-top: 12px;
}

.mon-card {
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mon-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mon-sprite {
  width: 48px;
  height: 48px;
  object-fit: contain;
  image-rendering: pixelated;
  border-radius: var(--radius-xs);
  background: var(--bg-card);
  flex-shrink: 0;
}

.mon-name-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.mon-name {
  font-weight: 700;
  font-size: var(--fs-sm);
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tera-badge {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: var(--fs-2xs);
  font-weight: 600;
  color: var(--accent-text);
  background: var(--accent-soft);
  padding: 1px 7px;
  border-radius: var(--radius-xs);
  width: fit-content;
}

.tera-icon { font-size: 12px; }

.mon-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.detail-row {
  display: flex;
  gap: 8px;
  font-size: var(--fs-xs);
  line-height: 1.4;
}

.detail-label {
  color: var(--text-muted);
  flex-shrink: 0;
  min-width: 48px;
}

.detail-value {
  color: var(--text-primary);
}

.item-value {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.moves-section {
  font-size: var(--fs-xs);
}

.moves-section .detail-label {
  display: block;
  margin-bottom: 4px;
}

.moves-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}

.move-chip {
  display: flex;
  align-items: center;
  padding: 4px 8px;
  font-size: var(--fs-xs);
  color: var(--text-secondary);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── responsive ── */
@media (max-width: 1024px) {
  .team-grid { grid-template-columns: repeat(2, 1fr); }
}

@media (max-width: 640px) {
  .team-grid { grid-template-columns: 1fr; }
  .header-top { flex-direction: column; }
}

.standings-table .standing-row td.col-placing { font: italic 900 23px/1 var(--arena-numbers); }
.col-placing[data-rank="1"] { box-shadow: inset 4px 0 #efb32e; }
.col-placing[data-rank="2"] { box-shadow: inset 4px 0 #97a6bf; }
.col-placing[data-rank="3"] { box-shadow: inset 4px 0 #c47f4c; }
.tournament-detail-page .header-card { overflow-wrap: anywhere; }
.table-wrap { overflow-x: auto; overscroll-behavior-x: contain; }
@media(max-width: 640px) {
  .standings-table td, .standings-table th { padding-inline: 6px; }
  .standings-table .col-placing { width: 44px; }
}
</style>
