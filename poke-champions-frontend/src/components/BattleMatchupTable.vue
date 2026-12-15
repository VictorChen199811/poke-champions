<script setup>
/**
 * 選出推薦的對位表：列是我方、欄是對手，每格顯示雙方最佳招式的傷害與先後手。
 * 點一格在下方展開細節（招式、擊倒次數、速度範圍、對手假設）。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { formatKoPercent } from '../utils/damageCalc'

const props = defineProps({
  /** analyzeMatchups() 的結果 */
  analysis: { type: Object, required: true },
  /** 目前方案選出的成員（標示「推薦」用） */
  picks: { type: Array, default: () => [] },
})
const { t, te } = useI18n()
const detailId = `matchup-detail-${useId()}`

const VERDICT_ICONS = {
  great: 'keyboard_double_arrow_up',
  good: 'keyboard_arrow_up',
  even: 'drag_handle',
  bad: 'keyboard_arrow_down',
  awful: 'keyboard_double_arrow_down',
}
const NATURES = { jolly: 'speed', timid: 'speed', adamant: 'attack', modest: 'attack' }

const selected = ref(null)
const detailEl = ref(null)
// 隊伍變動後原本的格子可能不存在或換了人
watch(
  () => [props.analysis.rows.map((r) => r.member.pokemon.apiName), props.analysis.opponents.map((o) => o.member.pokemon.apiName)].join('|'),
  () => { selected.value = null },
)
const pickedIndexes = computed(() => new Set(props.picks.map((r) => r.index)))

const detail = computed(() => {
  if (!selected.value) return null
  const row = props.analysis.rows.find((r) => r.index === selected.value.row)
  const opponent = props.analysis.opponents[selected.value.col]
  const duel = row?.duels[selected.value.col]
  return duel && opponent ? { row, opponent, duel } : null
})

function toggle(row, col) {
  const same = selected.value?.row === row && selected.value?.col === col
  selected.value = same ? null : { row, col }
  // 細節在表格下方，手機上可能在畫面外；捲到看得見的位置
  if (!same) nextTick(() => detailEl.value?.scrollIntoView({ block: 'nearest' }))
}
const isSelected = (row, col) => selected.value?.row === row && selected.value?.col === col

const nameOf = (pokemon) => localizedName(pokemon) || pokemon?.displayName || pokemon?.apiName || ''
function moveName(move) {
  if (!move) return ''
  if (move._typeFallback) return t('battleAdvisor.typedMove', { type: t(`pokemon.types.${move.type}`) })
  return localizedName(move) || move.displayName || move.name || ''
}
const rangeText = (hit, digits = 0) => `${hit.pctMin.toFixed(digits)}–${hit.pctMax.toFixed(digits)}%`
function koText(hit) {
  const ko = hit?.ko
  if (!ko) return ''
  if (ko.beyond) return t('damageCalc.koBeyond', { n: ko.hits })
  if (ko.chance >= 1) return t('damageCalc.koGuaranteed', { n: ko.hits })
  return t('damageCalc.koChance', { n: ko.hits, pct: formatKoPercent(ko.chance) })
}
function cellLabel(row, opponent, duel) {
  return t('battleAdvisor.cellAria', {
    mine: nameOf(row.member.pokemon),
    foe: nameOf(opponent.member.pokemon),
    verdict: t(`battleAdvisor.verdict.${duel.verdict}`),
    out: duel.attack ? rangeText(duel.attack) : t('battleAdvisor.noDamage'),
    in: duel.threat ? rangeText(duel.threat) : t('battleAdvisor.noDamage'),
    speed: t(`battleAdvisor.speed.${duel.speed}`),
  })
}
function drawbackText(hit) {
  return (hit?.drawbacks || [])
    .map((d) => `damageCalc.drawback.${d.key}`)
    .filter((key) => te(key))
    .map((key) => t(key))
    .join(' · ')
}
function spreadText(fighter) {
  return t('battleAdvisor.assumedSpread', {
    stat: t(fighter.spread.attackKey === 'attack' ? 'battleAdvisor.statAttack' : 'battleAdvisor.statSpAttack'),
    second: t(fighter.spread.fast ? 'battleAdvisor.statSpeed' : 'battleAdvisor.statHp'),
    boost: t(NATURES[fighter.spread.nature] === 'speed' ? 'battleAdvisor.statSpeed'
      : fighter.spread.attackKey === 'attack' ? 'battleAdvisor.statAttack' : 'battleAdvisor.statSpAttack'),
  })
}
</script>

<template>
  <div class="matchup">
    <p class="matchup-legend">{{ t('battleAdvisor.tableHint') }}</p>
    <div class="matchup-scroll" tabindex="0" role="region" :aria-label="t('battleAdvisor.tableTitle')">
      <table>
        <thead>
          <tr>
            <th scope="col" class="corner">{{ t('battleAdvisor.tableCorner') }}</th>
            <th v-for="o in analysis.opponents" :key="o.member.pokemon.apiName" scope="col">
              <img :src="getPokemonImageUrl(o.member.pokemon)" alt="" />
              <span>{{ nameOf(o.member.pokemon) }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in analysis.rows" :key="row.index">
            <th scope="row" :class="{ picked: pickedIndexes.has(row.index) }">
              <img :src="getPokemonImageUrl(row.member.pokemon)" alt="" />
              <span>{{ nameOf(row.member.pokemon) }}</span>
              <small v-if="pickedIndexes.has(row.index)" class="picked-tag">{{ t('battleAdvisor.pickedTag') }}</small>
            </th>
            <td v-for="(duel, col) in row.duels" :key="col">
              <button
                type="button"
                class="cell"
                :class="[`is-${duel.verdict}`, { selected: isSelected(row.index, col) }]"
                :aria-label="cellLabel(row, analysis.opponents[col], duel)"
                :aria-expanded="isSelected(row.index, col)"
                :aria-controls="detailId"
                @click="toggle(row.index, col)"
              >
                <span class="cell-verdict">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ VERDICT_ICONS[duel.verdict] }}</span>
                  {{ t(`battleAdvisor.verdict.${duel.verdict}`) }}
                </span>
                <span class="cell-line"><i>{{ t('battleAdvisor.deal') }}</i>{{ duel.attack ? rangeText(duel.attack) : '—' }}</span>
                <span class="cell-line"><i>{{ t('battleAdvisor.take') }}</i>{{ duel.threat ? rangeText(duel.threat) : '—' }}</span>
                <span class="cell-speed">{{ t(`battleAdvisor.speed.${duel.speed}`) }}</span>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div :id="detailId" ref="detailEl" class="matchup-detail" aria-live="polite">
      <p v-if="!detail" class="matchup-empty">{{ t('battleAdvisor.detailHint') }}</p>
      <template v-else>
        <h4>{{ t('battleAdvisor.detailTitle', { mine: nameOf(detail.row.member.pokemon), foe: nameOf(detail.opponent.member.pokemon) }) }}</h4>
        <dl>
          <div v-for="side in ['attack', 'threat']" :key="side">
            <dt>{{ t(side === 'attack' ? 'battleAdvisor.myBest' : 'battleAdvisor.foeBest') }}</dt>
            <dd v-if="detail.duel[side]">
              <strong>{{ moveName(detail.duel[side].move) }}</strong>
              {{ rangeText(detail.duel[side], 1) }} · {{ koText(detail.duel[side]) }}
              <small v-if="detail.duel[side].opener">{{ t('battleAdvisor.afterFakeOut', { pct: Math.round(detail.duel[side].opener.avgPct) }) }}</small>
              <small v-if="detail.duel[side === 'attack' ? 'theirIntimidate' : 'myIntimidate']">{{ t('battleAdvisor.intimidateApplied') }}</small>
              <small v-if="detail.duel[side].endured">{{ t('battleAdvisor.endured') }}</small>
              <small v-if="drawbackText(detail.duel[side])">{{ drawbackText(detail.duel[side]) }}</small>
              <small v-if="side === 'threat' && detail.duel.threat.rate != null">
                {{ t('battleAdvisor.moveRate', { pct: Math.round(detail.duel.threat.rate * 100) }) }}
              </small>
            </dd>
            <dd v-else>{{ t(side === 'attack' && !detail.row.fighter.moves.length ? 'battleAdvisor.noAttackMoves' : 'battleAdvisor.noDamage') }}</dd>
          </div>
          <div>
            <dt>{{ t('battleAdvisor.speedTitle') }}</dt>
            <dd>
              <strong>{{ t(`battleAdvisor.speed.${detail.duel.speed}`) }}</strong>
              {{ t('battleAdvisor.speedDetail', {
                mine: detail.row.fighter.speed,
                est: detail.opponent.fighter.speed,
                min: detail.opponent.fighter.speedMin,
                max: detail.opponent.fighter.speedMax,
              }) }}
              <small v-if="detail.duel.byPriority">{{ t('battleAdvisor.byPriority') }}</small>
              <small v-if="detail.opponent.fighter.scarfPossible">{{ t('battleAdvisor.scarfPossible') }}</small>
            </dd>
          </div>
          <div>
            <dt>{{ t('battleAdvisor.assumedTitle') }}</dt>
            <dd>
              {{ [
                localizedName(detail.opponent.member.heldItem),
                localizedName(detail.opponent.member.ability),
                spreadText(detail.opponent.fighter),
              ].filter(Boolean).join(' · ') }}
              <small v-if="detail.opponent.fighter.estimated">{{ t('battleAdvisor.typeFallback') }}</small>
            </dd>
          </div>
        </dl>
      </template>
    </div>
  </div>
</template>

<style scoped>
.matchup-legend,
.matchup-empty { margin: 0 0 10px; color: var(--text-secondary); font-size: var(--fs-sm); }
.matchup-scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius); }
.matchup-scroll:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
table { width: 100%; border-collapse: separate; border-spacing: 0; }
th, td { padding: 4px; border-bottom: 1px solid var(--border); text-align: center; vertical-align: middle; }
tbody tr:last-child > * { border-bottom: 0; }
td { min-width: 108px; }
th { color: var(--text-primary); font-size: var(--fs-xs); font-weight: 600; }
th img { display: block; width: 44px; height: 44px; margin: 0 auto 2px; object-fit: contain; }
/* 橫向捲動時，我方名稱固定在左側 */
tbody th, .corner { position: sticky; left: 0; z-index: 1; min-width: 88px; max-width: 120px; background: var(--bg-secondary); border-right: 1px solid var(--border); }
.corner { color: var(--text-secondary); }
.picked-tag { display: block; width: fit-content; margin: 2px auto 0; padding: 1px 8px; border-radius: var(--radius-pill); background: var(--accent-soft); color: var(--accent-text); font-size: var(--fs-2xs); }

.cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  min-height: 92px;
  padding: 6px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--fs-xs);
  cursor: pointer;
}
.cell:hover, .cell.selected { border-color: var(--text-secondary); }
.cell:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.cell.is-great { background: color-mix(in srgb, var(--success) 28%, transparent); }
.cell.is-awful { background: color-mix(in srgb, var(--danger) 28%, transparent); }
.cell.is-good { background: color-mix(in srgb, var(--success) 14%, transparent); }
.cell.is-bad { background: color-mix(in srgb, var(--danger) 14%, transparent); }
.cell-verdict { display: flex; align-items: center; justify-content: center; gap: 2px; font-weight: 700; }
.cell-verdict .material-symbols-rounded { font-size: 16px; }
.is-great .material-symbols-rounded,
.is-good .material-symbols-rounded { color: var(--success); }
.is-awful .material-symbols-rounded,
.is-bad .material-symbols-rounded { color: var(--danger); }
.cell-line { display: flex; justify-content: space-between; gap: 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.cell-line i { font-style: normal; color: var(--text-secondary); }
.cell-speed { color: var(--text-secondary); }

/* 預留手機底部導覽列的高度 */
.matchup-detail { scroll-margin-bottom: 96px; margin-top: 12px; padding: 14px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-glass); }
.matchup-empty { margin: 0; }
.matchup-detail h4 { margin: 0 0 10px; color: var(--text-primary); }
.matchup-detail dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; margin: 0; }
.matchup-detail dt { color: var(--text-secondary); font-size: var(--fs-xs); }
.matchup-detail dd { margin: 2px 0 0; color: var(--text-primary); font-size: var(--fs-sm); line-height: 1.5; }
.matchup-detail small { display: block; color: var(--text-secondary); font-size: var(--fs-xs); }
</style>
