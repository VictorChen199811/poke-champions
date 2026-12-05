<script setup>
import { computed, ref } from 'vue'

const props = defineProps({
  history: {
    type: Object,
    default: null,
  },
  labelFor: {
    type: Function,
    required: true,
  },
  detailPathFor: {
    type: Function,
    required: true,
  },
  emptyText: {
    type: String,
    default: '',
  },
})

const W = 720
const H = 300
const PAD = { t: 18, r: 12, b: 40, l: 48 }
const DOT_R = 4.5        // 正常圓點半徑
const DOT_HIT_R = 10    // 不可見的觸控/hover 命中區

const COLORS = [
  '#f97316',
  '#38bdf8',
  '#a78bfa',
  '#4ade80',
  '#f472b6',
  '#facc15',
  '#fb7185',
  '#2dd4bf',
]

// tooltip state
const tooltip = ref(null) // { x, y, label, weekLabel, pct }

const weeks = computed(() => (Array.isArray(props.history?.weeks) ? props.history.weeks : []))
const species = computed(() => (Array.isArray(props.history?.species) ? props.history.species : []))

const chartW = W - PAD.l - PAD.r
const chartH = H - PAD.t - PAD.b

const maxRate = computed(() => {
  let max = 0.05
  for (const week of weeks.value) {
    const rates = week?.rates || {}
    for (const sid of species.value) {
      max = Math.max(max, Number(rates[sid] ?? 0))
    }
  }
  return max * 1.12
})

function xAt(index) {
  const n = weeks.value.length
  if (n <= 1) return PAD.l
  return PAD.l + (index / (n - 1)) * chartW
}

function yAt(rate) {
  const clamped = Math.max(0, Math.min(rate, maxRate.value))
  return PAD.t + (1 - clamped / maxRate.value) * chartH
}

const yTicks = computed(() => {
  const max = maxRate.value
  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const value = max * ratio
    return {
      value,
      y: yAt(value),
      label: `${(value * 100).toFixed(0)}%`,
    }
  })
})

const lines = computed(() =>
  species.value.map((sid, idx) => {
    const points = weeks.value.map((week, i) => {
      const rate = Number(week?.rates?.[sid] ?? 0)
      return {
        x: xAt(i),
        y: yAt(rate),
        rate,
        weekLabel: formatWeekLabel(week),
      }
    })
    const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
    return {
      sid,
      path,
      points,
      color: COLORS[idx % COLORS.length],
    }
  }),
)

const xLabels = computed(() =>
  weeks.value.map((week, i) => ({
    x: xAt(i),
    label: formatWeekLabel(week),
  })),
)

const hasChart = computed(() => weeks.value.length >= 2 && species.value.length > 0)

function formatWeekLabel(week) {
  const raw = week?.end || week?.start
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function showTooltip(line, pt) {
  tooltip.value = {
    svgX: pt.x,
    svgY: pt.y,
    label: props.labelFor(line.sid),
    weekLabel: pt.weekLabel,
    pct: `${(pt.rate * 100).toFixed(1)}%`,
    color: line.color,
  }
}

function hideTooltip() {
  tooltip.value = null
}

// 計算 tooltip 框的位置（避免超出圖表邊界）
const TIP_W = 130
const TIP_H = 46
const tooltipBox = computed(() => {
  const tip = tooltip.value
  if (!tip) return null
  let bx = tip.svgX + 12
  let by = tip.svgY - TIP_H - 6
  // 右邊超界
  if (bx + TIP_W > W - PAD.r) bx = tip.svgX - TIP_W - 12
  // 上方超界
  if (by < PAD.t) by = tip.svgY + 10
  return { x: bx, y: by }
})
</script>

<template>
  <div class="species-trend-chart">
    <p v-if="!hasChart" class="chart-empty">{{ emptyText }}</p>
    <template v-else>
      <div class="chart-wrap" role="img" aria-hidden="false">
        <svg
          class="chart-svg"
          :viewBox="`0 0 ${W} ${H}`"
          preserveAspectRatio="xMidYMid meet"
          @mouseleave="hideTooltip"
        >
          <!-- 網格線 -->
          <line
            v-for="tick in yTicks"
            :key="tick.value"
            :x1="PAD.l"
            :y1="tick.y"
            :x2="W - PAD.r"
            :y2="tick.y"
            class="grid-line"
          />
          <!-- Y 軸標籤 -->
          <text
            v-for="tick in yTicks"
            :key="`y-${tick.value}`"
            :x="PAD.l - 8"
            :y="tick.y + 4"
            class="axis-label y-label"
            text-anchor="end"
          >
            {{ tick.label }}
          </text>
          <!-- X 軸標籤 -->
          <text
            v-for="(lbl, idx) in xLabels"
            :key="`x-${idx}`"
            :x="lbl.x"
            :y="H - 10"
            class="axis-label x-label"
            text-anchor="middle"
          >
            {{ lbl.label }}
          </text>
          <!-- 折線 -->
          <path
            v-for="line in lines"
            :key="line.sid"
            :d="line.path"
            fill="none"
            :stroke="line.color"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <!-- 節點（可見圓 + 不可見大命中區） -->
          <template v-for="line in lines" :key="`dots-${line.sid}`">
            <g
              v-for="(pt, di) in line.points"
              :key="`${line.sid}-${di}`"
              class="dot-group"
              @mouseenter="showTooltip(line, pt)"
            >
              <circle
                :cx="pt.x"
                :cy="pt.y"
                :r="DOT_HIT_R"
                fill="transparent"
                stroke="none"
              />
              <circle
                :cx="pt.x"
                :cy="pt.y"
                :r="DOT_R"
                :fill="line.color"
                class="dot-visible"
              />
            </g>
          </template>

          <!-- Tooltip 浮層 -->
          <g v-if="tooltip && tooltipBox" class="tooltip-group">
            <rect
              :x="tooltipBox.x"
              :y="tooltipBox.y"
              :width="TIP_W"
              :height="TIP_H"
              rx="6"
              class="tooltip-bg"
            />
            <text
              :x="tooltipBox.x + TIP_W / 2"
              :y="tooltipBox.y + 16"
              class="tooltip-text tooltip-name"
              text-anchor="middle"
              :fill="tooltip.color"
            >{{ tooltip.label }}</text>
            <text
              :x="tooltipBox.x + TIP_W / 2"
              :y="tooltipBox.y + 34"
              class="tooltip-text tooltip-val"
              text-anchor="middle"
            >{{ tooltip.weekLabel }}　{{ tooltip.pct }}</text>
          </g>
        </svg>
      </div>
      <ul class="chart-legend">
        <li v-for="line in lines" :key="line.sid">
          <span class="swatch" :style="{ background: line.color }" />
          <router-link :to="detailPathFor(line.sid)" class="legend-link">
            {{ labelFor(line.sid) }}
          </router-link>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.chart-wrap {
  width: 100%;
  overflow-x: auto;
}

.chart-svg {
  width: 100%;
  min-width: 320px;
  height: auto;
  display: block;
}

.grid-line {
  stroke: var(--border);
  stroke-width: 1;
  stroke-dasharray: 4 4;
}

.axis-label {
  fill: var(--text-muted);
  font-size: 11px;
}

/* 命中區讓游標變成 pointer */
.dot-group {
  cursor: crosshair;
}

.dot-visible {
  transition: r 0.1s ease;
}

.dot-group:hover .dot-visible {
  r: 6;
}

/* Tooltip */
.tooltip-bg {
  fill: var(--bg-card);
  stroke: var(--border);
  stroke-width: 1;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.4));
}

.tooltip-text {
  font-size: 11.5px;
  pointer-events: none;
}

.tooltip-name {
  font-weight: 700;
}

.tooltip-val {
  fill: var(--text-secondary);
}

/* 圖例 */
.chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-top: 14px;
  padding: 0;
  list-style: none;
}

.chart-legend li {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
}

.swatch {
  width: 10px;
  height: 10px;
  border-radius: var(--radius-pill);
  flex-shrink: 0;
}

.legend-link {
  color: var(--accent-text);
  text-decoration: none;
  font-weight: 600;
}

.legend-link:hover {
  text-decoration: underline;
}

.chart-empty {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  margin: 0;
}
</style>
