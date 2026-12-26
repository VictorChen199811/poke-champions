<script setup>
import BaseButton from '../components/ui/BaseButton.vue'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { typeRosterApi } from '../api/typeRoster'
import {
  ALL_TYPES,
  getAttackCoverageByTypes,
  getAttackEffectiveness,
  getDefenseMatchupByTypes,
} from '../composables/useTeamStore'
import { localizedTypeName } from '../utils/localizedName'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'

const { t, tm, rt } = useI18n()
const route = useRoute()
const router = useRouter()

// 檢視模式存在網址（?view=attack｜chart），可分享、可用上一頁返回
const MODES = ['defense', 'attack', 'chart']
const MAX_ATTACK_TYPES = 4
const mode = computed(() => (MODES.includes(String(route.query.view)) ? String(route.query.view) : 'defense'))
const modeTabs = computed(() => [
  { value: 'defense', icon: 'shield', label: t('typesPage.mode.defense') },
  { value: 'attack', icon: 'swords', label: t('typesPage.mode.attack') },
  { value: 'chart', icon: 'grid_on', label: t('typesPage.mode.chart') },
])

function setMode(next) {
  if (next === mode.value) return
  const query = { ...route.query }
  if (next === 'defense') delete query.view
  else query.view = next
  router.replace({ query })
}

const types = ref([])
const loading = ref(true)
const error = ref(null)
const selectedType1 = ref('')
const selectedType2 = ref('')

const matchup = computed(() => {
  if (!selectedType1.value) return null
  const def = [selectedType1.value]
  if (selectedType2.value) def.push(selectedType2.value)
  return getDefenseMatchupByTypes(def)
})

onMounted(async () => {
  try {
    const res = await typeRosterApi.getTypes()
    types.value = Array.isArray(res.data) ? res.data : []
  } catch (e) {
    error.value = t('typesPage.loadError')
  } finally {
    loading.value = false
  }
})

// ── 攻擊方：可選 1～4 個招式屬性，看對各防禦屬性的最佳倍率 ──
const attackTypes = ref([])

function toggleAttackType(typeName) {
  const i = attackTypes.value.indexOf(typeName)
  if (i >= 0) attackTypes.value.splice(i, 1)
  else if (attackTypes.value.length < MAX_ATTACK_TYPES) attackTypes.value.push(typeName)
  else attackTypes.value = [typeName]
}

const attackSections = computed(() => {
  const c = getAttackCoverageByTypes(attackTypes.value)
  if (!c) return []
  return [
    { title: t('typesPage.attack.super'), items: c.superEffective, cls: 'good' },
    { title: t('typesPage.attack.neutral'), items: c.neutral, cls: 'neutral-cls' },
    { title: t('typesPage.attack.resisted'), items: c.resisted, cls: 'warn' },
    { title: t('typesPage.attack.none'), items: c.noEffect, cls: 'immune' },
  ].filter((sec) => sec.items.length)
})

function isSelected(typeName) {
  return mode.value === 'attack'
    ? attackTypes.value.includes(typeName)
    : selectedType1.value === typeName || selectedType2.value === typeName
}

function onTypeClick(typeName) {
  if (mode.value === 'attack') toggleAttackType(typeName)
  else selectType(typeName)
}

// ── 總表：列＝攻擊方、欄＝防禦方 ──
const chartHover = ref({ atk: '', def: '' })
const chartRows = ALL_TYPES.map((atk) => ({
  atk,
  cells: ALL_TYPES.map((def) => {
    const mult = getAttackEffectiveness(atk, def)
    return {
      def,
      mult,
      text: mult === 2 ? '2' : mult === 0.5 ? '½' : mult === 0 ? '0' : '',
      cls: mult === 2 ? 'x2' : mult === 0.5 ? 'half' : mult === 0 ? 'zero' : '',
    }
  }),
}))

watch(mode, () => { chartHover.value = { atk: '', def: '' } })

function selectType(typeName) {
  if (!selectedType1.value) {
    selectedType1.value = typeName
  } else if (!selectedType2.value && typeName !== selectedType1.value) {
    selectedType2.value = typeName
  } else {
    selectedType1.value = typeName
    selectedType2.value = ''
  }
}

function clearSelection() {
  selectedType1.value = ''
  selectedType2.value = ''
}

function getChineseName(typeName) {
  return t('pokemon.types.' + typeName)
}

const matchupSections = computed(() => {
  const m = matchup.value
  if (!m) return []
  const sections = []

  if (m.immunities?.length) sections.push({ title: t('pokemonDetail.matchup.immune'), items: m.immunities, cls: 'immune' })
  if (m.quadResistances?.length)
    sections.push({ title: t('pokemonDetail.matchup.quadResist'), items: m.quadResistances, cls: 'great' })
  if (m.resistances?.length) sections.push({ title: t('pokemonDetail.matchup.resist'), items: m.resistances, cls: 'good' })
  if (m.neutral?.length) sections.push({ title: t('pokemonDetail.matchup.neutral'), items: m.neutral, cls: 'neutral-cls' })
  if (m.weaknesses?.length) sections.push({ title: t('pokemonDetail.matchup.weak'), items: m.weaknesses, cls: 'warn' })
  if (m.quadWeaknesses?.length)
    sections.push({ title: t('pokemonDetail.matchup.quadWeak'), items: m.quadWeaknesses, cls: 'danger' })

  return sections
})

const explainerSections = computed(() => {
  const rows = tm('typesPage.explainer.sections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        body: rt(section.body),
      }))
    : []
})
</script>

<template>
  <div class="container arena-page">
    <PageHeader icon="shield" :title="t('typesPage.title')" />

    <AsyncState v-if="loading" />
    <AsyncState v-else-if="error" state="error" :message="error" />

    <template v-else>
      <SegmentedControl
        class="mode-tabs"
        :model-value="mode"
        :options="modeTabs"
        :aria-label="t('typesPage.mode.label')"
        stretch
        @update:model-value="setMode"
      />

      <p v-if="mode !== 'chart'" class="hint">
        <span translate="no" class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true">touch_app</span>
        {{ mode === 'attack' ? t('typesPage.hintAttack', { max: MAX_ATTACK_TYPES }) : t('typesPage.hint') }}
      </p>

      <div v-if="mode !== 'chart'" class="type-grid">
        <button
          v-for="tp in types"
          :key="tp.name"
          type="button"
          :class="[
            'type-btn',
            tp.name,
            { selected: isSelected(tp.name) },
          ]"
          :aria-pressed="isSelected(tp.name)"
          @click="onTypeClick(tp.name)"
        >
          <span class="type-btn-name">{{ localizedTypeName(tp) }}</span>
          <span v-if="localizedTypeName(tp).toLowerCase() !== tp.name.toLowerCase()" class="type-btn-en">{{ tp.name }}</span>
          <span v-if="isSelected(tp.name)" class="type-check material-symbols-rounded" translate="no" aria-hidden="true">check</span>
        </button>
      </div>

      <div v-if="mode === 'defense' && selectedType1" class="selection-bar">
        <div class="selected-types">
          <span :class="`type-badge ${selectedType1}`">{{ getChineseName(selectedType1) }}</span>
          <span v-if="selectedType2" class="type-sep">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">add</span>
          </span>
          <span v-if="selectedType2" :class="`type-badge ${selectedType2}`">
            {{ getChineseName(selectedType2) }}
          </span>
        </div>
        <div class="selection-actions">
          <BaseButton size="sm" @click="clearSelection">
            <span translate="no" class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true">close</span>
            {{ t('common.clear') }}
          </BaseButton>
        </div>
      </div>

      <div v-if="mode === 'defense' && matchup" class="matchup-result">
        <h2 class="result-title">
          <span translate="no" class="material-symbols-rounded result-icon" aria-hidden="true">shield</span>
          {{ getChineseName(selectedType1) }}
          <span v-if="selectedType2"> / {{ getChineseName(selectedType2) }}</span>
          {{ t('typesPage.defenseOf') }}
        </h2>

        <div v-if="matchupSections.length" class="matchup-sections">
          <div v-for="sec in matchupSections" :key="sec.title" class="matchup-group">
            <h3 :class="['matchup-title', sec.cls]">
              <span class="matchup-dot" :class="sec.cls"></span>
              {{ sec.title }}
            </h3>
            <div class="matchup-badges">
              <span v-for="item in sec.items" :key="item.type" :class="`type-badge ${item.type}`">
                {{ t('pokemon.types.' + item.type) }}
              </span>
            </div>
          </div>
        </div>
        <pre v-else class="raw-json">{{ JSON.stringify(matchup, null, 2) }}</pre>
      </div>

      <!-- 攻擊方視角 -->
      <template v-if="mode === 'attack' && attackTypes.length">
        <div class="selection-bar">
          <div class="selected-types">
            <span v-for="tp in attackTypes" :key="tp" :class="`type-badge ${tp}`">{{ getChineseName(tp) }}</span>
          </div>
          <div class="selection-actions">
            <BaseButton size="sm" @click="attackTypes = []">
              <span translate="no" class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true">close</span>
              {{ t('common.clear') }}
            </BaseButton>
          </div>
        </div>

        <div class="matchup-result">
          <h2 class="result-title">
            <span translate="no" class="material-symbols-rounded result-icon" aria-hidden="true">swords</span>
            {{ attackTypes.length === 1
              ? t('typesPage.attackOf', { type: getChineseName(attackTypes[0]) })
              : t('typesPage.coverageTitle') }}
          </h2>
          <div class="matchup-sections">
            <div v-for="sec in attackSections" :key="sec.title" class="matchup-group">
              <h3 :class="['matchup-title', sec.cls]">
                <span class="matchup-dot" :class="sec.cls"></span>
                {{ sec.title }}
                <span class="matchup-count">{{ sec.items.length }}</span>
              </h3>
              <div class="matchup-badges">
                <span v-for="item in sec.items" :key="item.type" :class="`type-badge ${item.type}`">
                  {{ t('pokemon.types.' + item.type) }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- 18×18 總表 -->
      <section v-if="mode === 'chart'" class="chart-card">
        <p class="chart-note">{{ t('typesPage.chart.note') }}</p>
        <ul class="chart-legend">
          <li><span class="legend-cell x2">2</span>{{ t('typesPage.attack.super') }}</li>
          <li><span class="legend-cell half">½</span>{{ t('typesPage.attack.resisted') }}</li>
          <li><span class="legend-cell zero">0</span>{{ t('typesPage.attack.none') }}</li>
        </ul>
        <div class="chart-scroll" tabindex="0" role="region" :aria-label="t('typesPage.chart.caption')">
          <table class="type-chart" @mouseleave="chartHover = { atk: '', def: '' }">
            <caption class="sr-only">{{ t('typesPage.chart.caption') }}</caption>
            <thead>
              <tr>
                <th class="chart-corner" scope="col">
                  <span class="corner-def">{{ t('typesPage.chart.defender') }} →</span>
                  <span class="corner-atk">{{ t('typesPage.chart.attacker') }} ↓</span>
                </th>
                <th
                  v-for="def in ALL_TYPES"
                  :key="def"
                  scope="col"
                  class="chart-col"
                  :class="{ hl: chartHover.def === def }"
                >
                  <span :class="`type-badge ${def} chart-col-badge`">{{ t('pokemon.types.' + def) }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in chartRows" :key="row.atk" :class="{ hl: chartHover.atk === row.atk }">
                <th scope="row" class="chart-row">
                  <span :class="`type-badge ${row.atk}`">{{ t('pokemon.types.' + row.atk) }}</span>
                </th>
                <td
                  v-for="cell in row.cells"
                  :key="cell.def"
                  class="chart-cell"
                  :class="[cell.cls, { hl: chartHover.def === cell.def }]"
                  @mouseenter="chartHover = { atk: row.atk, def: cell.def }"
                >
                  <span aria-hidden="true">{{ cell.text }}</span>
                  <span class="sr-only">{{ cell.mult }}×</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <CollapsibleCard class="guide-collapse" icon="menu_book" :title="t('typesPage.explainer.title')">
        <p class="guide-lead">{{ t('typesPage.explainer.lead') }}</p>
        <div class="guide-grid">
          <article v-for="section in explainerSections" :key="section.title" class="guide-item">
            <h3>{{ section.title }}</h3>
            <p>{{ section.body }}</p>
          </article>
        </div>
      </CollapsibleCard>

      <ToolInfoPanel section-key="types" />
    </template>
  </div>
</template>

<style scoped>
.mode-tabs {
  margin-bottom: var(--space-4);
}

.matchup-count {
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

/* ── 18×18 總表 ── */
.chart-card {
  padding: var(--space-4);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  backdrop-filter: var(--glass-blur);
}

.chart-note {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  margin-bottom: var(--space-3);
}

.chart-legend {
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  margin-bottom: var(--space-4);
  color: var(--text-secondary);
  font-size: var(--fs-xs);
}

.chart-legend li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.legend-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-xs);
  font-weight: 800;
}

.chart-scroll {
  /* 讓儲存格內給讀屏用的隱藏文字以此為定位基準，否則會把整頁撐寬 */
  position: relative;
  overflow: auto;
  max-height: 78vh;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.chart-scroll:focus-visible {
  outline: 2px solid var(--text-primary);
  outline-offset: 2px;
}

.type-chart {
  border-collapse: separate;
  border-spacing: 0;
  width: 100%;
  min-width: 860px;
  font-variant-numeric: tabular-nums;
}

.type-chart th,
.type-chart td {
  border-right: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.type-chart thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--bg-secondary);
  padding: 6px 2px;
  vertical-align: bottom;
}

.chart-row,
.chart-corner {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--bg-secondary);
}

.type-chart thead .chart-corner {
  z-index: 3;
  min-width: 84px;
  padding: 6px 8px;
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 600;
  text-align: left;
  vertical-align: middle;
}

.corner-def,
.corner-atk {
  display: block;
  white-space: nowrap;
}

.corner-def { text-align: right; }

.chart-col-badge {
  writing-mode: vertical-rl;
  padding: 6px 3px;
  min-width: 0;
  line-height: 1.2;
  white-space: nowrap;
}

.chart-row {
  padding: 4px 8px;
  text-align: left;
  white-space: nowrap;
}

.chart-cell {
  width: 40px;
  height: 36px;
  text-align: center;
  font-size: var(--fs-sm);
  font-weight: 800;
  color: var(--text-muted);
}

.x2 {
  background: color-mix(in srgb, var(--success) 22%, transparent);
  color: var(--success);
}

.half {
  background: color-mix(in srgb, var(--danger) 18%, transparent);
  color: var(--danger);
}

.zero {
  background: color-mix(in srgb, var(--text-primary) 14%, transparent);
  color: var(--text-primary);
}

/* 滑鼠所在的列與欄加亮，方便對照 */
.type-chart tr.hl td,
.type-chart td.hl {
  box-shadow: inset 0 0 0 999px color-mix(in srgb, var(--text-primary) 6%, transparent);
}

.type-chart tr.hl .chart-row,
.type-chart th.chart-col.hl {
  background: var(--bg-card-hover);
}

.hint {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  margin-bottom: 24px;
  font-size: var(--fs-sm);
}

.type-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 28px;
}

.type-btn {
  position: relative;
  min-height: 56px;
  justify-content: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 14px 8px;
  border-radius: var(--radius-md);
  font-weight: 700;
  font-size: var(--fs-sm);
  border: 2px solid transparent;
  transition: opacity 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
  opacity: 1;
}

.type-btn:hover {
  opacity: 1;
  transform: translateY(-3px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
}

.type-btn.selected {
  opacity: 1;
  border-color: rgba(255, 255, 255, 0.8);
  box-shadow:
    0 0 0 2px rgba(255, 255, 255, 0.15),
    0 8px 24px rgba(0, 0, 0, 0.3);
  transform: scale(1.05);
}

.type-btn-en {
  font-size: var(--fs-2xs);
  font-weight: 500;
  opacity: 0.75;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

/* 各屬性的底色與字色在 style.css，與 .type-badge 共用 */

.selection-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding: 18px 24px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  margin-bottom: 28px;
  backdrop-filter: var(--glass-blur);
}

.selected-types {
  display: flex;
  align-items: center;
  gap: 10px;
}

.type-sep {
  color: var(--text-muted);
}

.type-sep .material-symbols-rounded {
  font-size: 18px;
}

.selection-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.matchup-result {
  padding: 28px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  backdrop-filter: var(--glass-blur);
  animation: fadeIn 0.3s ease;
}

.result-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-lg);
  font-weight: 700;
  margin-bottom: 28px;
}

.result-icon {
  font-size: 24px;
  color: var(--accent-text);
  font-variation-settings: 'FILL' 1;
}

.matchup-sections {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.matchup-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.matchup-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-sm);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.matchup-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.matchup-dot.danger { background: var(--eff-4x); }
.matchup-dot.warn { background: var(--eff-2x); }
.matchup-dot.good { background: var(--eff-half); }
.matchup-dot.great { background: var(--eff-quarter); }
.matchup-dot.immune { background: var(--eff-immune); }
.matchup-dot.neutral-cls { background: var(--text-muted); }

.matchup-title.danger { color: var(--danger); }
.matchup-title.warn { color: var(--warning); }
.matchup-title.good { color: var(--success); }
.matchup-title.great { color: var(--success); }
.matchup-title.immune { color: var(--eff-immune); }
.matchup-title.neutral-cls { color: var(--text-muted); }

.matchup-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.raw-json {
  margin: 0;
  padding: 16px;
  border-radius: var(--radius-sm);
  background: rgba(0, 0, 0, 0.2);
  border: 1px solid var(--border);
  font-size: var(--fs-xs);
  overflow-x: auto;
  color: var(--text-muted);
  font-family: 'SF Mono', ui-monospace, monospace;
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

@media (max-width: 768px) {
  .chart-card {
    padding: var(--space-3);
  }

  .type-grid {
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }

  .type-btn {
    padding: 10px 6px;
    font-size: var(--fs-sm);
  }

  .selection-bar {
    flex-direction: column;
    align-items: stretch;
    padding: 16px 18px;
  }

  .selection-actions {
    justify-content: stretch;
  }

  .btn-clear {
    flex: 1;
    justify-content: center;
  }

  .matchup-result {
    padding: 20px;
  }

  .guide-grid {
    grid-template-columns: 1fr;
  }
}

.type-btn.selected { border-color: var(--arena-base); box-shadow: 0 0 0 2px var(--text-primary); transform: none; }
.type-check {
  position: absolute; right: 2px; top: 2px; font-size: 14px; border-radius: 50%;
  background: var(--text-primary); color: var(--bg-primary);
}
.type-grid .type-btn { border-radius: 8px; }
.type-btn-name { text-transform: capitalize; }
@media(max-width: 640px) {
  .hint { margin-bottom: 14px; }
  .type-grid { margin-bottom: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .type-grid .type-btn { min-height: 48px; padding: 6px 2px; gap: 0; }
  .type-btn-en { font-size: 10px; }
  .mode-tabs :deep(.segment) { padding-inline: 4px; min-height: 44px; }
}
</style>
