<script setup>
// 對戰準備：選寶可夢 → 選 4 張招式 → 配 3 顆能量骰 → 對手設定。PVE 與之後的 PVP 共用。
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from './ui/PkButton.vue'
import PkSegmented from './ui/PkSegmented.vue'
import EnergyPip from './EnergyPip.vue'
import PlakoroMoveCard from './PlakoroMoveCard.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { playablePokemon, dieFaces, ENERGY_TYPES, MOVES_PER_BATTLE } from '../engine/index.js'
import { autoDice } from '../game/ai.js'
import { energySuccessRate } from '../game/probability.js'

const props = defineProps({
  /** 指定一開始選好的寶可夢（從圖鑑帶過來） */
  preset: { type: String, default: '' },
})
const emit = defineEmits(['start'])
const { t } = useI18n()
const { pokemonLabel, pokemonImage, typeLabel } = usePlakoroText()

const STORAGE_KEY = 'plakoro-setup-v1'
const roster = playablePokemon()
const byId = new Map(roster.map((p) => [p.id, p]))

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    const p = saved && byId.get(saved.pokemonId)
    if (!p) return null
    const ids = new Set(p.moves.map((m) => m.id))
    if (!Array.isArray(saved.moves) || !saved.moves.every((id) => ids.has(id))) return null
    const diceOk = Array.isArray(saved.dice) && saved.dice.length === 3 && saved.dice.every((d) =>
      d && [d.fixed, d.single].every((a) => Array.isArray(a) && a.length === 2 && a.every((x) => ENERGY_TYPES.includes(x)))
      && Array.isArray(d.double) && d.double.length === 2
      && d.double.every((c) => Array.isArray(c) && c.length === 2 && c.every((x) => ENERGY_TYPES.includes(x)))
      && d.fixed[0] !== d.fixed[1])
    if (!diceOk) return null
    return saved
  } catch {
    return null
  }
}

const saved = loadSaved()
const form = reactive({
  pokemonId: saved?.pokemonId ?? roster[0].id,
  moves: saved?.moves ? [...new Set(saved.moves)].slice(0, MOVES_PER_BATTLE) : [],
  dice: saved?.dice ?? null,
  diceManual: !!saved?.diceManual,
  level: ['easy', 'normal', 'hard'].includes(saved?.level) ? saved.level : 'normal',
  opponentId: byId.has(saved?.opponentId) ? saved.opponentId : 'random',
  first: ['you', 'cpu', 'random'].includes(saved?.first) ? saved.first : 'random',
})
if (!form.moves.length) form.moves = byId.get(form.pokemonId).moves.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
if (!form.dice) form.dice = autoDice(form.moves)

const pokemon = computed(() => byId.get(form.pokemonId))

function choosePokemon(id) {
  if (id === form.pokemonId) return
  form.pokemonId = id
  form.moves = byId.get(id).moves.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
  form.diceManual = false
  form.dice = autoDice(form.moves)
  slot.value = null
}

function toggleMove(id) {
  const i = form.moves.indexOf(id)
  if (i >= 0) form.moves.splice(i, 1)
  else if (form.moves.length < MOVES_PER_BATTLE) form.moves.push(id)
  else return
  // 還沒手動改過骰子時，跟著招式重新自動配置
  if (!form.diceManual && form.moves.length) form.dice = autoDice(form.moves)
}

// ── 能量骰編輯 ──
/** 目前選中的面：{ die, kind: 'fixed'|'single'|'double', index, half } */
const slot = ref(null)
const isSlot = (die, kind, index, half = 0) =>
  !!slot.value && slot.value.die === die && slot.value.kind === kind && slot.value.index === index && slot.value.half === half
const pickSlot = (die, kind, index, half = 0) => {
  slot.value = isSlot(die, kind, index, half) ? null : { die, kind, index, half }
}
const slotLabel = computed(() => {
  if (!slot.value) return ''
  const s = slot.value
  return `${t('plakoro.die', { n: s.die + 1 })} ${t(`plakoro.${s.kind}`)} ${s.index + 1}`
})

function setEnergy(type) {
  const s = slot.value
  if (!s) return
  const die = form.dice[s.die]
  if (s.kind === 'double') {
    die.double[s.index][s.half] = type
  } else if (s.kind === 'fixed') {
    // 兩個固定面不能同類型：選到和另一面相同的類型時，直接對調
    const other = 1 - s.index
    if (die.fixed[other] === type) die.fixed[other] = die.fixed[s.index]
    die.fixed[s.index] = type
  } else {
    die.single[s.index] = type
  }
  form.diceManual = true
}

function resetDice() {
  form.dice = autoDice(form.moves)
  form.diceManual = false
  slot.value = null
}

const tally = computed(() => {
  const counts = {}
  for (const die of form.dice) for (const face of dieFaces(die)) for (const e of face) counts[e] = (counts[e] || 0) + 1
  return Object.entries(counts).sort((a, b) => b[1] - a[1])
})

const rates = computed(() => {
  const out = {}
  for (const m of pokemon.value.moves) out[m.id] = energySuccessRate(form.dice, m.cost)
  return out
})

if (props.preset && byId.has(props.preset)) choosePokemon(props.preset)

const missing = computed(() => MOVES_PER_BATTLE - form.moves.length)

const levelOptions = computed(() => [
  { value: 'easy', label: t('plakoro.levelEasy') },
  { value: 'normal', label: t('plakoro.levelNormal') },
  { value: 'hard', label: t('plakoro.levelHard') },
])
const levelDesc = computed(() => t(`plakoro.level${form.level[0].toUpperCase()}${form.level.slice(1)}Desc`))
const firstOptions = computed(() => [
  { value: 'random', label: t('plakoro.firstRandom') },
  { value: 'you', label: t('plakoro.firstYou') },
  { value: 'cpu', label: t('plakoro.firstCpu') },
])

watch(form, () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(form))
  } catch {
    // 無痕模式等寫不進去時，只是下次不會記住配置
  }
}, { deep: true })

function start() {
  if (missing.value > 0) return
  emit('start', {
    player: { pokemonId: form.pokemonId, moves: [...form.moves], dice: JSON.parse(JSON.stringify(form.dice)) },
    opponentId: form.opponentId === 'random' ? null : form.opponentId,
    level: form.level,
    first: form.first,
  })
}
</script>

<template>
  <div class="pk-setup">
    <section class="pk-step" aria-labelledby="pk-step-pokemon">
      <h2 id="pk-step-pokemon" class="pk-step__title"><span class="pk-step__no">1</span>{{ t('plakoro.stepPokemon') }}</h2>
      <div class="pk-roster" role="radiogroup" :aria-labelledby="'pk-step-pokemon'">
        <button
          v-for="p in roster"
          :key="p.id"
          type="button"
          role="radio"
          class="pk-mon"
          :class="{ 'pk-mon--on': p.id === form.pokemonId }"
          :aria-checked="p.id === form.pokemonId"
          @click="choosePokemon(p.id)"
        >
          <img class="pk-mon__img" :src="pokemonImage(p.id)" alt="" width="64" height="64">
          <span class="pk-mon__name">{{ pokemonLabel(p.id) }}</span>
          <span class="pk-mon__meta">
            <EnergyPip :type="p.type" size="sm" />
            <span>{{ t('plakoro.hp', { n: p.hp }) }}</span>
          </span>
          <span class="pk-mon__meta">
            <span>{{ t('plakoro.weakness') }}</span>
            <EnergyPip :type="p.weakness" size="sm" />
          </span>
        </button>
      </div>
    </section>

    <section class="pk-step" aria-labelledby="pk-step-moves">
      <h2 id="pk-step-moves" class="pk-step__title"><span class="pk-step__no">2</span>{{ t('plakoro.stepMoves') }}</h2>
      <p class="pk-step__hint" aria-live="polite">
        {{ t('plakoro.movesHint', { n: form.moves.length }) }}
        <span v-if="missing === 0">　{{ t('plakoro.movesFull') }}</span>
      </p>
      <div class="pk-moves">
        <PlakoroMoveCard
          v-for="m in pokemon.moves"
          :key="m.id"
          :move="m"
          selectable
          :selected="form.moves.includes(m.id)"
          :disabled="!form.moves.includes(m.id) && missing === 0"
          :energy-rate="rates[m.id]"
          @select="toggleMove"
        />
      </div>
    </section>

    <section class="pk-step" aria-labelledby="pk-step-dice">
      <h2 id="pk-step-dice" class="pk-step__title"><span class="pk-step__no">3</span>{{ t('plakoro.stepDice') }}</h2>
      <p class="pk-step__hint">{{ t('plakoro.diceHint') }}</p>
      <div class="pk-dice">
        <div v-for="(die, d) in form.dice" :key="d" class="pk-die">
          <h3 class="pk-die__title">{{ t('plakoro.die', { n: d + 1 }) }}</h3>
          <div class="pk-die__faces">
            <template v-for="kind in ['fixed', 'single']" :key="kind">
              <button
                v-for="i in [0, 1]"
                :key="kind + i"
                type="button"
                class="pk-face"
                :class="{ 'pk-face--on': isSlot(d, kind, i) }"
                :aria-pressed="isSlot(d, kind, i)"
                :aria-label="`${t('plakoro.die', { n: d + 1 })} ${t(`plakoro.${kind}`)} ${i + 1}：${typeLabel(die[kind][i])}`"
                @click="pickSlot(d, kind, i)"
              >
                <EnergyPip :type="die[kind][i]" size="lg" />
                <span class="pk-face__kind">{{ t(`plakoro.${kind}`) }}</span>
              </button>
            </template>
            <div v-for="i in [0, 1]" :key="'double' + i" class="pk-face pk-face--double">
              <span class="pk-face__pair">
                <button
                  v-for="h in [0, 1]"
                  :key="h"
                  type="button"
                  class="pk-face__half"
                  :class="{ 'pk-face--on': isSlot(d, 'double', i, h) }"
                  :aria-pressed="isSlot(d, 'double', i, h)"
                  :aria-label="`${t('plakoro.die', { n: d + 1 })} ${t('plakoro.double')} ${i + 1}-${h + 1}：${typeLabel(die.double[i][h])}`"
                  @click="pickSlot(d, 'double', i, h)"
                >
                  <EnergyPip :type="die.double[i][h]" />
                </button>
              </span>
              <span class="pk-face__kind">{{ t('plakoro.double') }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="pk-palette" role="group" :aria-label="t('plakoro.pickEnergy')">
        <span class="pk-palette__label">{{ slot ? t('plakoro.selectedSlot', { slot: slotLabel }) : t('plakoro.pickEnergy') }}</span>
        <button
          v-for="type in ENERGY_TYPES"
          :key="type"
          type="button"
          class="pk-palette__btn"
          :disabled="!slot"
          :aria-label="typeLabel(type)"
          @click="setEnergy(type)"
        >
          <EnergyPip :type="type" size="lg" />
        </button>
      </div>

      <div class="pk-tally">
        <span class="pk-tally__label">{{ t('plakoro.energyTally') }}</span>
        <span v-for="[type, n] in tally" :key="type" class="pk-tally__item"><EnergyPip :type="type" size="sm" />{{ n }}</span>
        <PkButton size="sm" @click="resetDice">{{ t('plakoro.autoDice') }}</PkButton>
      </div>
    </section>

    <section class="pk-step" aria-labelledby="pk-step-opponent">
      <h2 id="pk-step-opponent" class="pk-step__title"><span class="pk-step__no">4</span>{{ t('plakoro.stepOpponent') }}</h2>
      <div class="pk-options">
        <label class="pk-field">
          <span class="pk-field__label">{{ t('plakoro.opponent') }}</span>
          <select v-model="form.opponentId" class="pk-select">
            <option value="random">{{ t('plakoro.opponentRandom') }}</option>
            <option v-for="p in roster" :key="p.id" :value="p.id">{{ pokemonLabel(p.id) }}</option>
          </select>
        </label>
        <div class="pk-field">
          <span class="pk-field__label">{{ t('plakoro.level') }}</span>
          <PkSegmented v-model="form.level" :options="levelOptions" :aria-label="t('plakoro.level')" size="sm" />
          <span class="pk-field__desc">{{ levelDesc }}</span>
        </div>
        <div class="pk-field">
          <span class="pk-field__label">{{ t('plakoro.firstPlayer') }}</span>
          <PkSegmented v-model="form.first" :options="firstOptions" :aria-label="t('plakoro.firstPlayer')" size="sm" />
        </div>
      </div>
    </section>

    <div class="pk-start">
      <p v-if="missing > 0" class="pk-start__warn" role="status">{{ t('plakoro.needMoves', { n: missing }) }}</p>
      <PkButton variant="primary" :disabled="missing > 0" @click="start">{{ t('plakoro.start') }}</PkButton>
    </div>
  </div>
</template>

<style scoped>
.pk-setup { display: flex; flex-direction: column; gap: 20px; }
.pk-step { padding: 18px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pk-step__title { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; font-size: 1.05rem; }
.pk-step__no {
  display: inline-flex; align-items: center; justify-content: center; width: 1.6rem; height: 1.6rem;
  font-size: 0.85rem; font-weight: 800; color: var(--on-accent); background: var(--accent-strong); border-radius: 50%;
}
.pk-step__hint { margin-bottom: 12px; font-size: 0.85rem; line-height: 1.6; color: var(--text-secondary); }

.pk-roster { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 10px; }
.pk-mon {
  display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 6px;
  font: inherit; color: var(--text-primary); background: var(--bg-glass);
  border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
}
.pk-mon:hover { background: var(--bg-card-hover); }
.pk-mon:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-mon--on { border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent) inset; }
.pk-mon__img { width: 64px; height: 64px; object-fit: contain; }
.pk-mon__name { font-weight: 700; font-size: 0.9rem; }
.pk-mon__meta { display: flex; align-items: center; gap: 4px; font-size: 0.72rem; color: var(--text-secondary); }

.pk-moves { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }

.pk-dice { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 12px; }
.pk-die { padding: 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-die__title { margin-bottom: 8px; font-size: 0.85rem; color: var(--text-secondary); }
.pk-die__faces { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.pk-face {
  display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 4px;
  font: inherit; color: var(--text-muted); background: transparent;
  border: 1px solid var(--border); border-radius: var(--radius-xs);
}
button.pk-face, .pk-face__half { cursor: pointer; }
button.pk-face:focus-visible, .pk-face__half:focus-visible, .pk-palette__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-face--on { border-color: var(--accent); background: var(--accent-soft); }
.pk-face__kind { font-size: 0.68rem; font-weight: 600; }
.pk-face__pair { display: flex; gap: 4px; }
.pk-face__half { padding: 3px; background: transparent; border: 1px solid transparent; border-radius: var(--radius-xs); }
.pk-face__half.pk-face--on { border-color: var(--accent); }

.pk-palette { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; }
.pk-palette__label { flex-basis: 100%; font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); }
.pk-palette__btn { padding: 4px; background: transparent; border: 1px solid var(--border); border-radius: var(--radius-xs); cursor: pointer; }
.pk-palette__btn:disabled { opacity: 0.4; cursor: not-allowed; }
.pk-palette__btn:hover:not(:disabled) { border-color: var(--border-light); background: var(--bg-card-hover); }

.pk-tally { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; font-size: 0.85rem; }
.pk-tally__label { font-weight: 600; color: var(--text-secondary); }
.pk-tally__item { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pk-tally > :last-child { margin-left: auto; }

.pk-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
.pk-field { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.pk-field__label { font-size: 0.82rem; font-weight: 700; color: var(--text-secondary); }
.pk-field__desc { font-size: 0.78rem; color: var(--text-muted); }
.pk-select {
  width: 100%; max-width: 260px; padding: 8px 10px; font: inherit; font-size: 16px;
  color: var(--text-primary); background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: var(--radius-xs);
}

.pk-start { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 12px; }
.pk-start__warn { font-size: 0.85rem; color: var(--warning); }
</style>
