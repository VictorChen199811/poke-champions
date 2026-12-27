<script setup>
// 隊伍成員卡片：隊伍總覽、隊伍詳情（我的隊伍）共用
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { localizedName, localizedEffect } from '../utils/localizedName'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { ALL_TYPES, STAT_KEYS, STAT_COLORS, calcStat } from '../composables/useTeamStore'
import { defenseMultipliers } from '../utils/battleRules'
import { useLocalePath } from '../composables/useLocalePath'
import ItemIcon from './ItemIcon.vue'

/** member: { pokemon, types, ability, nature, statPoints, moves, heldItem }；types 由呼叫端決定（例如 Mega 後屬性） */
const props = defineProps({
  member: { type: Object, required: true },
  // 編輯模式下整張卡可點，名稱不連到圖鑑，避免離開頁面
  linkName: { type: Boolean, default: true },
})

const { t } = useI18n()
const { localePath } = useLocalePath()

const m = computed(() => props.member)

function natureLabelZh(id) {
  return id && Object.hasOwn(NATURE_DEFS, id) ? t('pokemon.natures.' + id) : '—'
}

function natureEffect(id) {
  const def = NATURE_DEFS[id]
  if (!def?.mult || Object.keys(def.mult).length === 0) return t('teamOverview.noNatureEffect')
  const parts = []
  for (const [k, v] of Object.entries(def.mult)) {
    if (v > 1) parts.push(`${t('pokemon.stats.' + k)}↑`)
    else if (v < 1) parts.push(`${t('pokemon.stats.' + k)}↓`)
  }
  return parts.join(' ')
}

function natureTrendForStat(natureId, statKey) {
  if (statKey === 'hp') return 'neutral'
  const mult = NATURE_DEFS[natureId]?.mult?.[statKey]
  if (mult == null) return 'neutral'
  if (mult > 1) return 'up'
  if (mult < 1) return 'down'
  return 'neutral'
}

const stats = computed(() => {
  const mem = m.value
  if (!mem.pokemon) return []
  const pts = mem.statPoints || {}
  return STAT_KEYS.map(key => {
    const actual = calcStat(mem.pokemon, key, pts, mem.nature)
    return {
      key,
      label: t('pokemon.stats.' + key),
      actual,
      barPct: Math.min((actual / 260) * 100, 100),
      color: STAT_COLORS[key],
      evPts: pts[key] || 0,
      natureTrend: natureTrendForStat(mem.nature, key),
    }
  })
})

const total = computed(() => stats.value.reduce((sum, s) => sum + s.actual, 0))

const MULT_LABEL = { 4: '×4', 2: '×2', 0.5: '×½', 0.25: '×¼', 0: '×0' }

// 防禦相性依倍率分組（已計入特性）
const matchups = computed(() => {
  const map = defenseMultipliers(m.value.types, m.value.ability)
  const byMult = new Map()
  for (const tp of ALL_TYPES) {
    const mult = map[tp]
    if (mult == null || mult === 1) continue
    if (!byMult.has(mult)) byMult.set(mult, [])
    byMult.get(mult).push(tp)
  }
  // 每個倍率都保留一列（沒有就空著），讓同一排的卡片版面對齊
  const rows = (mults) => mults
    .map(x => ({ mult: x, label: MULT_LABEL[x], types: byMult.get(x) || [] }))
  return { weak: rows([4, 2]), resist: rows([0.25, 0.5]), immune: rows([0]) }
})

function moveTypeName(mv) {
  const tp = mv?.type || mv?.typeName
  if (tp && typeof tp === 'object') return tp.name || ''
  return tp || ''
}
</script>

<template>
  <article class="member-card">
    <!-- 頭部 -->
    <div class="mc-header">
      <div class="mc-avatar-wrap">
        <img :src="getPokemonImageUrl(m.pokemon)" :data-dex="m.pokemon.nationalDexNumber" :data-apiname="m.pokemon.apiName" class="mc-avatar" />
      </div>
      <div class="mc-info">
        <div class="mc-title">
          <span class="mc-dex">#{{ String(m.pokemon.nationalDexNumber ?? '').padStart(4, '0') }}</span>
          <component
            :is="linkName ? 'router-link' : 'span'"
            :to="linkName ? localePath(`/pokemon/${m.pokemon.apiName}`) : undefined"
            class="mc-name"
            :title="linkName ? t('teamOverview.viewDetail') : undefined"
          >
            <span class="mc-name-text">{{ localizedName(m.pokemon) || m.pokemon.apiName }}</span>
            <span v-if="linkName" translate="no" class="material-symbols-rounded mc-name-chevron" aria-hidden="true">chevron_right</span>
          </component>
        </div>
        <div class="mc-types">
          <span v-for="tp in m.types" :key="tp" :class="typeBadgeClasses(tp)">{{ t('pokemon.types.' + tp) }}</span>
        </div>
        <div class="mc-tags">
          <span v-if="m.ability" class="mc-tag" :title="localizedEffect(m.ability) || undefined">{{ localizedName(m.ability) }}</span>
          <span class="mc-tag" :title="natureEffect(m.nature)">{{ natureLabelZh(m.nature) }}</span>
          <span v-if="m.heldItem" class="mc-tag mc-tag-item" :title="localizedEffect(m.heldItem) || undefined">
            <ItemIcon :item="m.heldItem" :size="18" />
            {{ localizedName(m.heldItem) }}
          </span>
          <span v-else class="mc-tag mc-tag-muted">{{ t('teamOverview.noItem') }}</span>
        </div>
      </div>
      <div class="mc-total">
        <span class="mc-total-label">{{ t('teamOverview.total') }}</span>
        <span class="mc-total-val">{{ total }}</span>
      </div>
    </div>

    <!-- 能力值：兩欄 -->
    <div class="mc-stats">
      <div v-for="s in stats" :key="s.key" class="mc-stat-row">
        <span class="mc-stat-label">
          {{ s.label }}
          <span v-if="s.natureTrend === 'up'" class="nature-trend nature-trend-up" :title="t('pokemonDetail.natureUp')">▲</span>
          <span v-else-if="s.natureTrend === 'down'" class="nature-trend nature-trend-down" :title="t('pokemonDetail.natureDown')">▼</span>
        </span>
        <span class="mc-stat-val">{{ s.actual }}</span>
        <div class="mc-stat-bar-track">
          <div class="mc-stat-bar-fill" :style="{ width: s.barPct + '%', background: s.color }"></div>
        </div>
        <span class="mc-stat-ev">{{ s.evPts ? '+' + s.evPts : '' }}</span>
      </div>
    </div>

    <!-- 弱點 / 抗性：左弱點、右抗性，同一列共用高度；免疫橫跨整列 -->
    <div class="mc-matchups">
      <span class="mc-mu-title mc-mu-span2">{{ t('teamOverview.weaknesses') }}</span>
      <span class="mc-mu-title mc-mu-span2">{{ t('teamOverview.resistances') }}</span>
      <template v-for="(weakRow, i) in matchups.weak" :key="weakRow.mult">
        <template v-for="cell in [{ key: 'weak', row: weakRow }, { key: 'resist', row: matchups.resist[i] }]" :key="cell.key">
          <span class="mc-mu-mult" :class="'mc-mu-' + cell.key">{{ cell.row.label }}</span>
          <div class="mc-mu-badges">
            <span v-for="tp in cell.row.types" :key="tp" :class="typeBadgeClasses(tp)" class="mc-mu-badge">{{ t('pokemon.types.' + tp) }}</span>
            <span v-if="!cell.row.types.length" class="mc-mu-none">—</span>
          </div>
        </template>
      </template>
      <span class="mc-mu-title mc-mu-span4">{{ t('teamOverview.immunities') }}</span>
      <template v-for="row in matchups.immune" :key="row.mult">
        <span class="mc-mu-mult mc-mu-immune">{{ row.label }}</span>
        <div class="mc-mu-badges mc-mu-span3">
          <span v-for="tp in row.types" :key="tp" :class="typeBadgeClasses(tp)" class="mc-mu-badge">{{ t('pokemon.types.' + tp) }}</span>
          <span v-if="!row.types.length" class="mc-mu-none">—</span>
        </div>
      </template>
    </div>

    <!-- 招式 -->
    <div class="mc-moves">
      <div v-for="(mv, mi) in m.moves" :key="mi" class="mc-move-chip" :class="{ empty: !mv }">
        <template v-if="mv">
          <span :class="typeBadgeClasses(moveTypeName(mv))" class="mc-move-dot"></span>
          <span class="mc-move-name">{{ localizedName(mv) }}</span>
          <span class="mc-move-cat">
            {{ mv.category ? t('pokemon.categories.' + mv.category) : '' }}<template v-if="mv.power">&nbsp;{{ t('teamBuilder.movePower', { power: mv.power }) }}</template>
          </span>
        </template>
        <template v-else>
          <span class="mc-move-empty">—</span>
        </template>
      </div>
    </div>
  </article>
</template>

<style scoped>
.member-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  transition: border-color 0.2s;
}

.member-card:hover {
  border-color: var(--border-light);
}

/* 卡片頭部 */
.mc-header {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.mc-avatar-wrap { flex-shrink: 0; }

.mc-avatar {
  display: block;
  width: 72px;
  height: 72px;
  object-fit: contain;
  image-rendering: pixelated;
}

.mc-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mc-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.mc-dex {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.mc-name {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  font-size: var(--fs-lg);
  font-weight: 700;
  color: var(--text-primary);
  text-decoration: none;
  border-bottom: 1px solid var(--border-light);
}

.mc-name:hover { color: var(--accent-text); border-color: var(--accent-text); }

.mc-name-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mc-name-chevron { font-size: 20px; color: var(--text-muted); }

.mc-types { display: flex; gap: 5px; }

.mc-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: var(--fs-sm);
}

.mc-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-secondary);
  border-bottom: 1px dotted var(--text-muted);
  line-height: 1.4;
  cursor: help;
}

.mc-tag-muted { color: var(--text-muted); cursor: default; }

.mc-total {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex-shrink: 0;
  gap: 2px;
}

.mc-total-label { font-size: var(--fs-xs); color: var(--text-muted); }

.mc-total-val {
  font-size: var(--fs-xl);
  font-weight: 800;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

/* 能力值：兩欄 */
.mc-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}

.mc-stat-row {
  display: grid;
  grid-template-columns: 44px 36px 1fr 26px;
  align-items: center;
  gap: 6px;
}

.mc-stat-label {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  white-space: nowrap;
}

.nature-trend { font-size: 0.6em; vertical-align: middle; }
.nature-trend-up { color: var(--success); }
.nature-trend-down { color: var(--danger); }

.mc-stat-val {
  font-size: var(--fs-md);
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.mc-stat-ev {
  font-size: var(--fs-2xs);
  color: var(--points);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.mc-stat-bar-track {
  height: 8px;
  background: var(--bg-glass);
  border-radius: 4px;
  overflow: hidden;
}

.mc-stat-bar-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.3s ease;
}

/* 弱點 / 抗性 */
.mc-matchups {
  display: grid;
  grid-template-columns: 28px 1fr 28px 1fr;
  align-items: start;
  gap: 8px;
  column-gap: 8px;
}

.mc-mu-span2 { grid-column: span 2; }
.mc-mu-span3 { grid-column: span 3; }
.mc-mu-span4 { grid-column: span 4; margin-top: 2px; }

.mc-mu-title { font-size: var(--fs-sm); color: var(--text-secondary); }

.mc-mu-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  min-height: 22px;
  min-width: 0;
}

.mc-mu-none { font-size: var(--fs-sm); color: var(--text-muted); opacity: 0.5; line-height: 22px; }

.mc-mu-badge {
  font-size: var(--fs-2xs) !important;
  padding: 2px 8px !important;
}

.mc-mu-mult { font-size: var(--fs-sm); font-weight: 600; line-height: 22px; font-variant-numeric: tabular-nums; }
.mc-mu-weak { color: var(--eff-weak); }
.mc-mu-resist { color: var(--eff-resist); }
.mc-mu-immune { color: var(--eff-immune); }

/* 招式：固定貼在卡片底部，卡片等高時仍對齊 */
.mc-moves {
  margin-top: auto;
  display: grid;
  /* minmax(0, …)：欄寬不被招式名稱撐開，名稱太長時以 … 截斷，卡片才不會比畫面寬 */
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
}

.mc-move-chip {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: var(--bg-glass);
  border-radius: var(--radius-xs);
  font-size: var(--fs-xs);
}

.mc-move-chip.empty {
  justify-content: center;
  color: var(--text-muted);
}

.mc-move-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  padding: 0 !important;
  font-size: 0 !important;
}

.mc-move-name {
  flex: 1;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mc-move-cat { font-size: var(--fs-2xs); color: var(--text-muted); white-space: nowrap; flex-shrink: 0; }
.mc-move-empty { color: var(--text-muted); }

/* 手機：兩欄放不下「招式名 + 分類・威力」，改成一欄 */
@media (max-width: 480px) {
  .mc-moves { grid-template-columns: minmax(0, 1fr); }
  /* 頭部空間不夠：頭像縮小、圖鑑編號與名稱分兩行，四個字的名稱才不會被截成「ゲン…」 */
  .mc-header { gap: 10px; }
  .mc-avatar { width: 56px; height: 56px; }
  .mc-title { flex-wrap: wrap; gap: 0 10px; }
}
</style>
