<script setup>
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import {
  calcSpeeds,
  calcDoubled,
  tierIndexByBase,
  buildActualSpeedGroups,
  SPEED_SPREADS,
  SPEED_BOOSTS,
} from '../utils/speedTiersCalc'
import { useLocalePath } from '../composables/useLocalePath'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'

const { t, tm, rt } = useI18n()
const { localePath } = useLocalePath()

const loading = ref(true)
const pokemonList = ref([])

const TIER_KEYS = [
  't120',
  't110_119',
  't100_109',
  't90_99',
  't80_89',
  't70_79',
  't60_69',
  't42_59',
  't0_41',
]

/**
 * 天氣／場地速度×2 代表列。
 * requiredAbilitySlugs: 至少具備其一才會顯示在此區。
 * applyDouble: false = 不適用×2（名冊若有收錄才顯示；×2 欄為「—」）
 */
const WEATHER_SPEED_ROWS = [
  { candidates: ['barraskewda'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  /** 撥沙（沙暴下速度×2）— 白晝形態 */
  { candidates: ['lycanroc-midday'], requiredAbilitySlugs: ['sand-rush'], applyDouble: true },
  /** 輕裝 Unburden：道具消耗後速度×2，數值與天氣類×2對照用 */
  { candidates: ['hawlucha'], requiredAbilitySlugs: ['unburden'], applyDouble: true },
  /** 同上：輕裝 */
  { candidates: ['sneasler', 'sneasler-hisui'], requiredAbilitySlugs: ['unburden'], applyDouble: true },
  { candidates: ['swampert-mega', 'mega-swampert'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['kingdra'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['excadrill'], requiredAbilitySlugs: ['sand-rush'], applyDouble: true },
  { candidates: ['ludicolo'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['kabutops'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['beartic'], requiredAbilitySlugs: ['slush-rush'], applyDouble: true },
  { candidates: ['floatzel'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['poliwrath'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['qwilfish'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['relicanth'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['golduck'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['seismitoad'], requiredAbilitySlugs: ['swift-swim'], applyDouble: true },
  { candidates: ['venusaur'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['leafeon'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['victreebel'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['shiftry'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['exeggutor'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['lilligant'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['whimsicott'], requiredAbilitySlugs: ['chlorophyll'], applyDouble: true },
  { candidates: ['stoutland'], requiredAbilitySlugs: ['sand-rush'], applyDouble: true },
]

function findPokemon(candidates) {
  const list = pokemonList.value
  for (const c of candidates) {
    const exact = list.find((p) => p.apiName === c)
    if (exact) return exact
  }
  for (const c of candidates) {
    const partial = list.find((p) => p.apiName?.includes(c))
    if (partial) return partial
  }
  return null
}

function abilityNameSet(abilityRows) {
  if (!Array.isArray(abilityRows)) return new Set()
  return new Set(abilityRows.map((a) => String(a?.name || '').toLowerCase()).filter(Boolean))
}

const pokemonAbilityNameMap = ref(new Map())

async function getAbilityNamesForPokemon(apiName) {
  if (!apiName) return new Set()
  const cached = pokemonAbilityNameMap.value.get(apiName)
  if (cached) return cached
  try {
    const { data } = await pokemonRosterApi.getPokemonAbilities(apiName)
    const names = abilityNameSet(data)
    pokemonAbilityNameMap.value.set(apiName, names)
    return names
  } catch (e) {
    console.error('載入寶可夢特性失敗', apiName, e)
    const empty = new Set()
    pokemonAbilityNameMap.value.set(apiName, empty)
    return empty
  }
}

function hasRequiredAbility(abilityNames, requiredAbilitySlugs) {
  if (!requiredAbilitySlugs?.length) return true
  return requiredAbilitySlugs.some((slug) => abilityNames.has(String(slug).toLowerCase()))
}

const weatherRows = ref([])

async function buildWeatherRows() {
  const rows = []
  for (const { candidates, requiredAbilitySlugs, applyDouble } of WEATHER_SPEED_ROWS) {
    for (const c of candidates) {
      const p = findPokemon([c])
      if (!p || !p.statsSynced) continue
      const abilities = await getAbilityNamesForPokemon(p.apiName)
      if (!hasRequiredAbility(abilities, requiredAbilitySlugs)) continue
      const base = p.speed
      const { noEv, maxSpd, extreme } = calcSpeeds(base)
      const { maxDoubled, extremeDoubled } = calcDoubled(base)
      /** 列排序用：有×2 以「急速×2」為準，否則以單線「急速」為準（如雷吉艾勒奇） */
      const sortKey = applyDouble ? extremeDoubled : extreme
      rows.push({
        pokemon: p,
        base,
        noEv,
        maxSpd,
        extreme,
        applyDouble,
        maxDoubled,
        extremeDoubled,
        sortKey,
      })
      break
    }
  }
  rows.sort((a, b) => b.sortKey - a.sortKey || b.base - a.base)
  weatherRows.value = rows
}

const rankedPokemon = computed(() => pokemonList.value.filter((p) => p.statsSynced && p.speed > 0))

/** base＝種族速度分組；actual＝實際速度排序 */
const view = ref('base')
const viewOptions = computed(() => [
  { value: 'base', label: t('speedTiers.viewBase') },
  { value: 'actual', label: t('speedTiers.viewActual') },
])

const selectedSpreads = ref(['extreme', 'max', 'noEv'])
const selectedBoosts = ref([2, 1, 0, -1])

function toggleIn(listRef, value) {
  listRef.value = listRef.value.includes(value)
    ? listRef.value.filter((v) => v !== value)
    : [...listRef.value, value]
}

const toggleSpread = (key) => toggleIn(selectedSpreads, key)
const toggleBoost = (boost) => toggleIn(selectedBoosts, boost)

function boostLabel(boost) {
  if (boost === 0) return t('speedTiers.actual.boostNone')
  return boost > 0 ? `+${boost}` : `−${-boost}`
}

const actualGroups = computed(() =>
  view.value === 'actual'
    ? buildActualSpeedGroups(rankedPokemon.value, selectedSpreads.value, selectedBoosts.value)
    : [],
)

/** 全部展開有數千個連結，分批顯示 */
const ACTUAL_PAGE_SIZE = 60
const visibleCount = ref(ACTUAL_PAGE_SIZE)
watch([selectedSpreads, selectedBoosts], () => {
  visibleCount.value = ACTUAL_PAGE_SIZE
})
const visibleGroups = computed(() => actualGroups.value.slice(0, visibleCount.value))
const remainingCount = computed(() => actualGroups.value.length - visibleGroups.value.length)

const tierGroups = computed(() => {
  const list = rankedPokemon.value
  const buckets = TIER_KEYS.map(() => [])
  for (const p of list) {
    const idx = tierIndexByBase(p.speed)
    buckets[idx].push({ ...p, ...calcSpeeds(p.speed) })
  }
  for (const b of buckets) {
    b.sort((a, b) => b.base - a.base || b.extreme - a.extreme)
  }
  return TIER_KEYS.map((key, i) => ({
    key,
    label: t(`speedTiers.tiers.${key}`),
    pokemon: buckets[i],
  }))
})

const explainerSections = computed(() => {
  const rows = tm('speedTiers.explainer.sections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        body: rt(section.body),
      }))
    : []
})

function pokeLabel(p) {
  return localizedName(p) || p.displayName || p.apiName
}

onMounted(async () => {
  loading.value = true
  try {
    const { data } = await pokemonRosterApi.getPokemonList()
    pokemonList.value = Array.isArray(data) ? data : []
    await buildWeatherRows()
  } catch (e) {
    console.error(e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="container arena-page speed-tiers-page">
    <PageHeader icon="speed" :title="t('speedTiers.title')">
      <template #actions>
        <BaseButton icon="compare_arrows" :to="localePath('/speed-compare')">{{ t('nav.speedCompare') }}</BaseButton>
      </template>
    </PageHeader>

    <CollapsibleCard icon="function" :title="t('speedTiers.formulaTitle')">
      <ul class="formula-list">
        <li><code>{{ t('speedTiers.formulaNoEv') }}</code></li>
        <li><code>{{ t('speedTiers.formulaMax') }}</code></li>
        <li><code>{{ t('speedTiers.formulaExtreme') }}</code></li>
        <li><code>{{ t('speedTiers.formulaMin') }}</code></li>
      </ul>
      <p class="formula-note">{{ t('speedTiers.formulaNote') }}</p>
      <p class="formula-note">{{ t('speedTiers.abilitySectionDesc') }}</p>
    </CollapsibleCard>

    <AsyncState v-if="loading" />

    <template v-else>
      <SegmentedControl
        v-model="view"
        class="view-switch"
        :options="viewOptions"
        :aria-label="t('speedTiers.viewLabel')"
        stretch
      />

      <section v-if="view === 'actual'" class="actual-section">
        <p class="section-desc">{{ t('speedTiers.actual.desc') }}</p>

        <div class="actual-filters arena-strip">
          <div class="filter-row" role="group" :aria-label="t('speedTiers.actual.spreadLabel')">
            <span class="filter-label">{{ t('speedTiers.actual.spreadLabel') }}</span>
            <button
              v-for="s in SPEED_SPREADS"
              :key="s.key"
              type="button"
              class="toggle-chip"
              :class="{ active: selectedSpreads.includes(s.key) }"
              :aria-pressed="selectedSpreads.includes(s.key)"
              @click="toggleSpread(s.key)"
            >{{ t(`speedTiers.actual.spreads.${s.key}`) }}</button>
          </div>
          <div class="filter-row" role="group" :aria-label="t('speedTiers.actual.boostLabel')">
            <span class="filter-label">{{ t('speedTiers.actual.boostLabel') }}</span>
            <button
              v-for="b in SPEED_BOOSTS"
              :key="b"
              type="button"
              class="toggle-chip"
              :class="{ active: selectedBoosts.includes(b) }"
              :aria-pressed="selectedBoosts.includes(b)"
              @click="toggleBoost(b)"
            >{{ boostLabel(b) }}</button>
          </div>
        </div>

        <AsyncState
          v-if="!actualGroups.length"
          state="empty"
          icon="filter_alt_off"
          :message="t('speedTiers.actual.empty')"
          compact
        />
        <ol v-else class="actual-list">
          <li v-for="g in visibleGroups" :key="g.speed" class="actual-group">
            <span class="actual-speed">{{ g.speed }}</span>
            <div class="actual-lines">
              <div v-for="line in g.lines" :key="line.key" class="actual-line">
                <div class="actual-meta">
                  <span class="actual-spread">{{ t(`speedTiers.actual.spreads.${line.spread}`) }}</span>
                  <span v-if="line.boost !== 0" class="actual-boost" :class="{ down: line.boost < 0 }">{{ boostLabel(line.boost) }}</span>
                  <span>{{ t('speedTiers.actual.base', { n: line.base }) }}</span>
                </div>
                <div class="actual-pokemon">
                  <router-link
                    v-for="p in line.pokemon"
                    :key="p.apiName + p.formId"
                    :to="localePath(`/pokemon/${p.apiName}`)"
                    class="actual-poke"
                  >
                    <img :src="getPokemonImageUrl(p)" alt="" loading="lazy" width="32" height="32" />
                    <span>{{ pokeLabel(p) }}</span>
                  </router-link>
                </div>
              </div>
            </div>
          </li>
        </ol>
        <div v-if="remainingCount > 0" class="actual-more">
          <BaseButton variant="secondary" @click="visibleCount += ACTUAL_PAGE_SIZE">
            {{ t('speedTiers.actual.showMore', { n: remainingCount }) }}
          </BaseButton>
        </div>
      </section>

      <section v-if="view === 'base' && weatherRows.length" class="ability-section">
        <h2>{{ t('speedTiers.abilitySectionTitle') }}</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('speedTiers.colPokemon') }}</th>
                <th>{{ t('speedTiers.colBase') }}</th>
                <th>{{ t('speedTiers.colNoEv') }}</th>
                <th>{{ t('speedTiers.colMax') }}</th>
                <th>{{ t('speedTiers.colExtreme') }}</th>
                <th>{{ t('speedTiers.colMaxDouble') }}</th>
                <th>{{ t('speedTiers.colExtremeDouble') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, idx) in weatherRows" :key="idx">
                <td class="col-poke">
                  <img :src="getPokemonImageUrl(row.pokemon)" class="poke-mini" alt="" />
                  <div class="poke-info">
                    <span class="poke-name">{{ pokeLabel(row.pokemon) }}</span>
                    <span class="poke-types">
                      <span
                        v-for="tn in (row.pokemon.types || [])"
                        :key="tn"
                        class="type-chip"
                        :class="typeBadgeClasses(tn)"
                      >{{ t('pokemon.types.' + String(tn || '').toLowerCase(), tn) }}</span>
                    </span>
                  </div>
                </td>
                <td>{{ row.base }}</td>
                <td>{{ row.noEv }}</td>
                <td>{{ row.maxSpd }}</td>
                <td class="highlight">{{ row.extreme }}</td>
                <td>{{ row.applyDouble ? row.maxDoubled : '—' }}</td>
                <td class="highlight accent">{{ row.applyDouble ? row.extremeDoubled : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        v-for="group in tierGroups"
        :key="group.key"
        v-show="view === 'base' && group.pokemon.length"
        class="tier-section"
      >
        <h2 class="tier-heading">{{ group.label }}</h2>
        <div class="tier-grid">
          <div v-for="p in group.pokemon" :key="p.apiName + p.formId" class="tier-card">
            <img :src="getPokemonImageUrl(p)" class="tier-sprite" alt="" />
            <div class="tier-card-body">
              <div class="tier-name">{{ pokeLabel(p) }}</div>
              <div class="tier-stats">
                <span>{{ t('speedTiers.colBase') }} {{ p.base }}</span>
                <span>{{ t('speedTiers.shortNoEv') }} {{ p.noEv }}</span>
                <span>{{ t('speedTiers.shortMax') }} {{ p.maxSpd }}</span>
                <span class="tier-extreme">{{ t('speedTiers.shortExtreme') }} {{ p.extreme }}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <CollapsibleCard class="guide-collapse" icon="menu_book" :title="t('speedTiers.explainer.title')">
        <p class="guide-lead">{{ t('speedTiers.explainer.lead') }}</p>
        <div class="guide-grid">
          <article v-for="section in explainerSections" :key="section.title" class="guide-item">
            <h3>{{ section.title }}</h3>
            <p>{{ section.body }}</p>
          </article>
        </div>
      </CollapsibleCard>

      <ToolInfoPanel section-key="speedTiers" />
    </template>
  </div>
</template>

<style scoped>
.speed-tiers-page {
  padding-bottom: 48px;
}

.formula-list {
  margin: 0 0 12px;
  padding-left: 1.2rem;
  color: var(--text-secondary);
  line-height: 1.75;
}

.formula-list code {
  font-size: var(--fs-sm);
  background: var(--bg-glass);
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  color: var(--accent-text);
}

.formula-note {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  margin: 0;
}

.view-switch {
  margin-bottom: var(--space-5);
}

.actual-section {
  margin-bottom: 40px;
}

.actual-filters {
  padding: 14px;
  display: grid;
  gap: 12px;
  margin-bottom: 20px;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.filter-label {
  min-width: 5.5em;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}

.toggle-chip {
  min-width: 44px;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 600;
  cursor: pointer;
}

.toggle-chip:hover {
  border-color: var(--accent);
}

.toggle-chip.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-text);
}

.actual-list {
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
}

.actual-group {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 12px;
  padding: 10px 16px;
}

.actual-group + .actual-group {
  border-top: 1px solid var(--border);
}

.actual-speed {
  font-size: var(--fs-lg);
  font-weight: 700;
  line-height: 32px;
  font-variant-numeric: tabular-nums;
}

.actual-lines {
  display: grid;
  gap: 8px;
}

.actual-line {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 4px 12px;
}

.actual-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  align-self: start;
  gap: 4px 8px;
  min-height: 32px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.actual-spread {
  font-weight: 600;
  color: var(--text-primary);
}

.actual-boost {
  font-weight: 700;
  color: var(--accent-text);
}

.actual-boost.down {
  color: var(--text-secondary);
}

.actual-pokemon {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.actual-poke {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  font-size: var(--fs-xs);
  color: var(--text-primary);
  text-decoration: none;
}

.actual-poke:hover {
  color: var(--accent-text);
}

.actual-poke img {
  image-rendering: pixelated;
}

.actual-more {
  margin-top: 16px;
  text-align: center;
}

.ability-section {
  margin-bottom: 40px;
}

.ability-section h2 {
  font-size: var(--fs-lg);
  margin-bottom: 8px;
}

.section-desc {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  margin-bottom: 16px;
  max-width: 900px;
  line-height: 1.5;
}

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
}

.data-table th,
.data-table td {
  padding: 10px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}

.data-table th {
  background: var(--bg-glass);
  color: var(--text-secondary);
  font-weight: 600;
  white-space: nowrap;
}

.data-table td.highlight {
  font-weight: 700;
  color: var(--text-primary);
}

.data-table td.highlight.accent {
  color: var(--accent-text);
}

.col-poke {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 180px;
}

.poke-mini {
  width: 40px;
  height: 40px;
  image-rendering: pixelated;
  flex-shrink: 0;
}

.poke-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.poke-name {
  font-weight: 600;
}

.poke-types {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.type-chip {
  font-size: var(--fs-2xs);
  padding: 2px 6px;
  border-radius: var(--radius-xs);
  text-transform: capitalize;
}

.guide-collapse {
  margin-top: var(--space-6);
  margin-bottom: 0;
}

/* 教學卡片與工具說明面板連在一起時縮小間距 */
.guide-collapse + .tool-info {
  margin-top: var(--space-3);
}

.guide-lead {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.75;
  margin-bottom: 18px;
}

.guide-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.guide-item {
  padding: 18px;
  border-radius: var(--radius-md);
  background: var(--bg-glass);
  border: 1px solid var(--border);
}

.guide-item h3 {
  font-size: var(--fs-md);
  margin-bottom: 8px;
}

.guide-item p {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.65;
}

.tier-section {
  margin-bottom: 36px;
}

.tier-heading {
  font-size: var(--fs-md);
  margin-bottom: 14px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
  color: var(--accent-text);
}

.tier-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.tier-card {
  display: flex;
  gap: 12px;
  align-items: center;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
}

.tier-sprite {
  width: 48px;
  height: 48px;
  image-rendering: pixelated;
  flex-shrink: 0;
}

.tier-card-body {
  min-width: 0;
}

.tier-name {
  font-weight: 600;
  font-size: var(--fs-sm);
  margin-bottom: 6px;
}

.tier-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.tier-extreme {
  color: var(--accent-text);
  font-weight: 600;
}

@media (pointer: coarse) {
  .toggle-chip,
  .actual-poke {
    min-height: 44px;
  }
}

@media (max-width: 768px) {
  .filter-label {
    width: 100%;
  }
  .actual-group {
    grid-template-columns: 48px minmax(0, 1fr);
    padding: 10px 12px;
  }
  .actual-line {
    grid-template-columns: minmax(0, 1fr);
  }

  .data-table {
    font-size: var(--fs-xs);
  }
  .data-table th,
  .data-table td {
    padding: 8px 6px;
  }

  .guide-grid {
    grid-template-columns: 1fr;
  }
}

.actual-group .actual-speed { font: italic 900 28px/1.15 var(--arena-numbers); color: var(--accent-text); }
.tier-section .tier-heading { padding-left: 12px; border-left: 4px solid var(--arena-track); }
.actual-pokemon .actual-poke { min-height: 44px; }
.actual-filters .toggle-chip { min-height: 40px; }
@media(max-width: 640px) {
  .actual-filters .toggle-chip { min-height: 44px; }
  .actual-list .actual-group { gap: 8px; padding-inline: 10px; }
  .actual-group .actual-speed { font-size: 24px; }
  .speed-tiers-page :deep(.segment) { white-space: normal; min-height: 44px; }
}
</style>
