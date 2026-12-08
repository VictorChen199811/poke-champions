<script setup>
// HP 計數：用實體骰子對戰時，把手機放在桌上記雙方的 HP。
// 選了寶可夢就用牠角色卡上的 HP 當上限，並提示屬性與弱點；可以復原、重新開始，面對面時上方會轉向對手。
// 狀態存在這台裝置，重新整理或不小心關掉都不會不見。
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from '../components/ui/PkButton.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { db } from '../engine/index.js'
import { DEFAULT_HP, createHpState, parseHpState, applyHp, setPokemon, resetHp, undoHp } from '../game/hpCounter.js'

const { t } = useI18n()
const { pokemonLabel, pokemonImage } = usePlakoroText()

const STORAGE_KEY = 'plakoro-hp'
const DAMAGE = [10, 20, 30, 40, 50]
const HEAL = [10, 20, 30]

function load() {
  try {
    return parseHpState(localStorage.getItem(STORAGE_KEY))
  } catch {
    return createHpState()
  }
}
const state = reactive(load())
watch(state, (s) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    // 存不了就只留在這次的畫面
  }
}, { deep: true })

const pokemonList = computed(() => [...db.pokemon.values()]
  .map((p) => ({ id: p.id, label: pokemonLabel(p.id), hp: p.hp }))
  .sort((a, b) => a.label.localeCompare(b.label)))

const sides = computed(() => state.sides.map((s, i) => {
  const p = s.pokemonId ? db.pokemon.get(s.pokemonId) : null
  return {
    ...s,
    index: i,
    pokemon: p,
    pct: `${Math.round((s.hp / s.max) * 100)}%`,
    low: s.hp > 0 && s.hp <= s.max / 4,
    down: s.hp === 0,
  }
}))

const change = (i, delta) => Object.assign(state, applyHp(state, i, delta))
const choose = (i, id) => Object.assign(state, setPokemon(state, i, id || null, db.pokemon.get(id)?.hp ?? DEFAULT_HP))
const undo = () => Object.assign(state, undoHp(state))
const confirmReset = ref(false)
function reset() {
  Object.assign(state, resetHp(state))
  confirmReset.value = false
}

// ── 讓螢幕保持開啟（支援 Wake Lock 的瀏覽器才顯示） ──
const canWake = typeof navigator !== 'undefined' && 'wakeLock' in navigator
const awake = ref(false)
let lock = null
async function requestWake() {
  try {
    lock = await navigator.wakeLock.request('screen')
    awake.value = true
    lock.addEventListener('release', () => { awake.value = false })
  } catch {
    awake.value = false
  }
}
async function toggleWake() {
  if (awake.value) {
    await lock?.release()
    lock = null
    wantAwake = false
    return
  }
  wantAwake = true
  await requestWake()
}
// 切到別的 App 再回來時，瀏覽器會自動放掉，要重新要一次
let wantAwake = false
const onVisible = () => { if (wantAwake && document.visibilityState === 'visible' && !awake.value) requestWake() }
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  lock?.release()
})
</script>

<template>
  <div class="container hp">
    <header class="hp__head">
      <h1 class="hp__title">{{ t('hp.title') }}</h1>
      <p class="hp__desc">{{ t('hp.desc') }}</p>
    </header>

    <div class="hp__board" :class="{ 'hp__board--facing': state.facing }">
      <section
        v-for="s in sides"
        :key="s.index"
        class="hp__side"
        :class="{ 'hp__side--flip': state.facing && s.index === 0, 'hp__side--down': s.down, 'hp__side--low': s.low }"
        :aria-label="t('hp.player', { n: s.index + 1 })"
      >
        <div class="hp__who">
          <img v-if="s.pokemon" class="hp__img" :src="pokemonImage(s.pokemon.id)" alt="" width="44" height="44">
          <label class="hp__pick">
            <span class="sr-only">{{ t('hp.pickPokemon', { n: s.index + 1 }) }}</span>
            <select :value="s.pokemonId ?? ''" @change="choose(s.index, $event.target.value)">
              <option value="">{{ t('hp.player', { n: s.index + 1 }) }} · {{ t('plakoro.hp', { n: DEFAULT_HP }) }}</option>
              <option v-for="p in pokemonList" :key="p.id" :value="p.id">{{ p.label }} · {{ t('plakoro.hp', { n: p.hp }) }}</option>
            </select>
          </label>
          <span v-if="s.pokemon" class="hp__types">
            {{ t(`plakoro.types.${s.pokemon.type}`) }} · {{ t('plakoro.weakness') }} {{ t(`plakoro.types.${s.pokemon.weakness}`) }}
          </span>
        </div>

        <p class="hp__value" role="status" aria-live="polite">
          <span class="hp__num">{{ s.hp }}</span><span class="hp__max">/ {{ s.max }}</span>
        </p>
        <div class="hp__bar" aria-hidden="true"><span :style="{ width: s.pct }" /></div>
        <p v-if="s.down" class="hp__ko">{{ t('hp.down') }}</p>

        <div class="hp__btns">
          <button v-for="n in DAMAGE" :key="`d${n}`" type="button" class="hp__btn hp__btn--dmg" :disabled="s.down" :aria-label="t('hp.damage', { n })" @click="change(s.index, -n)">−{{ n }}</button>
        </div>
        <div class="hp__btns">
          <button v-for="n in HEAL" :key="`h${n}`" type="button" class="hp__btn hp__btn--heal" :disabled="s.hp >= s.max" :aria-label="t('hp.heal', { n })" @click="change(s.index, n)">+{{ n }}</button>
        </div>
      </section>
    </div>

    <div class="hp__tools">
      <PkButton :disabled="!state.history.length" @click="undo">↶ {{ t('hp.undo') }}</PkButton>
      <template v-if="confirmReset">
        <span class="hp__hint">{{ t('hp.resetAsk') }}</span>
        <PkButton variant="primary" @click="reset">{{ t('hp.reset') }}</PkButton>
        <PkButton variant="ghost" @click="confirmReset = false">{{ t('account.cancel') }}</PkButton>
      </template>
      <PkButton v-else @click="confirmReset = true">{{ t('hp.reset') }}</PkButton>
      <PkButton :aria-pressed="state.facing" @click="state.facing = !state.facing">{{ state.facing ? t('hp.facingOn') : t('hp.facingOff') }}</PkButton>
      <PkButton v-if="canWake" :aria-pressed="awake" @click="toggleWake">{{ awake ? t('hp.awakeOn') : t('hp.awakeOff') }}</PkButton>
    </div>
    <p class="hp__hint">{{ t('hp.note') }}</p>
  </div>
</template>

<style scoped>
.hp { display: flex; flex-direction: column; gap: 14px; }
.hp__title { font-size: 1.7rem; }
.hp__desc, .hp__hint { color: var(--text-secondary); line-height: 1.7; }
.hp__hint { font-size: 0.85rem; }
.hp__board { display: grid; grid-template-columns: 1fr; gap: 12px; }
@media (min-width: 760px) {
  .hp__board:not(.hp__board--facing) { grid-template-columns: 1fr 1fr; }
}
.hp__side {
  display: flex; flex-direction: column; gap: 10px; padding: 16px;
  background: var(--bg-card); border: 2px solid var(--border); border-radius: var(--radius);
  transition: border-color 0.2s;
}
.hp__side--flip { transform: rotate(180deg); }
.hp__side--low { border-color: var(--warning); }
.hp__side--down { border-color: var(--danger); }
.hp__who { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
.hp__img { flex: none; width: 44px; height: 44px; object-fit: contain; background: #fff; border-radius: 10px; }
.hp__pick select {
  min-height: 44px; max-width: 100%; padding: 0 10px; font: inherit; font-weight: 700; color: var(--text-primary);
  background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.hp__pick select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.hp__types { font-size: 0.85rem; color: var(--text-secondary); }
.hp__value { display: flex; align-items: baseline; justify-content: center; gap: 8px; font-variant-numeric: tabular-nums; }
.hp__num { font-size: clamp(4rem, 18vw, 7rem); font-weight: 900; line-height: 1; }
.hp__max { font-size: 1.2rem; color: var(--text-muted); }
.hp__side--low .hp__num { color: var(--warning); }
.hp__side--down .hp__num { color: var(--danger); }
.hp__bar { height: 12px; overflow: hidden; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 999px; }
.hp__bar span { display: block; height: 100%; background: var(--success); border-radius: 999px; transition: width 0.25s; }
.hp__side--low .hp__bar span { background: var(--warning); }
.hp__ko { font-weight: 800; text-align: center; color: var(--danger); }
.hp__btns { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
.hp__btns + .hp__btns { grid-template-columns: repeat(3, 1fr); }
.hp__btn {
  min-height: 52px; font: inherit; font-size: 1.15rem; font-weight: 800; font-variant-numeric: tabular-nums;
  color: var(--text-primary); background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
  cursor: pointer; touch-action: manipulation;
}
.hp__btn:hover:not(:disabled) { border-color: var(--accent); }
.hp__btn:active:not(:disabled) { transform: scale(0.96); }
.hp__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.hp__btn:disabled { opacity: 0.4; cursor: default; }
.hp__btn--dmg { color: var(--danger); }
.hp__btn--heal { color: var(--success); }
.hp__tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; }
</style>
