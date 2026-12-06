<script setup>
// 對戰畫面。只透過「對戰來源」拿狀態與送動作，不直接呼叫規則引擎的結算，
// 所以同一個元件可以接本機（PVE）或連線（PVP）的來源。
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from './ui/PkButton.vue'
import PkModal from './ui/PkModal.vue'
import EnergyPip from './EnergyPip.vue'
import PlakoroMoveCard from './PlakoroMoveCard.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { db, legalMoves, energyDiceCount, defaultDiceSelection } from '../engine/index.js'
import { energySuccessRate } from '../game/probability.js'

const props = defineProps({
  /** createLocalBattleSource 或之後連線版回傳的物件 */
  source: { type: Object, required: true },
  /** 對手顯示的名稱（PVE 是「電腦」，PVP 會是對方的暱稱） */
  opponentLabel: { type: String, default: '' },
})
defineEmits(['again', 'edit'])

const { t } = useI18n()
const text = usePlakoroText()
const you = props.source.you
const foe = 1 - you

// ── 播放佇列：來源一次可能送來好幾批（自己的動作 + 對手的回應），畫面一批一批、一個事件一個事件播 ──
const shown = ref(props.source.getState()) // 已經播完的狀態；按鈕是否可按都看它
const hp = reactive([shown.value.players[0].hp, shown.value.players[1].hp])
const busy = ref(false)
const skip = ref(false)
const log = ref([])
const logEl = ref(null)
const lastRoll = reactive({ player: null, energy: [], success: null, chars: [] })
const flash = reactive([null, null]) // 'hit' | 'heal'
const queue = []
let logId = 0
let alive = true

const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const wait = (ms) => (skip.value || reducedMotion || !alive ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)))

const who = (player) => (player === you ? t('plakoro.board.you') : props.opponentLabel || t('plakoro.board.cpu'))

function addLog(message, tone = '') {
  log.value.push({ id: ++logId, message, tone })
  nextTick(() => {
    if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
  })
}

function pulse(player, kind) {
  flash[player] = kind
  setTimeout(() => {
    if (flash[player] === kind) flash[player] = null
  }, 450)
}

async function playEvent(e) {
  switch (e.type) {
    case 'moveChosen':
      Object.assign(lastRoll, { player: e.player, energy: [], success: null, chars: [] })
      addLog(t('plakoro.log.moveChosen', { who: who(e.player), move: text.moveLabel(e.moveId), n: e.diceCount }), 'head')
      return wait(550)
    case 'energyRoll': {
      Object.assign(lastRoll, { player: e.player, energy: e.rolls.map((r) => r.energies), success: e.success, chars: [] })
      const energies = text.energiesLabel(e.rolls.flatMap((r) => r.energies))
      addLog(t(e.success ? 'plakoro.log.energyOk' : 'plakoro.log.energyFail', { energies }), e.success ? 'good' : 'bad')
      return wait(750)
    }
    case 'charRoll':
      lastRoll.chars.push({ face: e.face, hit: e.hit })
      if (e.forced) addLog(t('plakoro.log.charForced', { face: text.faceLabel(e.face) }))
      addLog(t(e.hit ? 'plakoro.log.charHit' : 'plakoro.log.charMiss', { face: text.faceLabel(e.face) }), e.hit ? 'good' : '')
      return wait(650)
    case 'charRollBlocked':
      addLog(t('plakoro.log.charBlocked'))
      return wait(450)
    case 'opponentCharRoll':
      addLog(t('plakoro.log.opponentChar', { who: who(e.player), face: text.faceLabel(e.face) }), e.hit ? 'good' : '')
      return wait(500)
    case 'opponentEnergyRoll':
      addLog(t('plakoro.log.opponentEnergy', { who: who(e.player), energies: text.energiesLabel(e.rolls.flatMap((r) => r.energies)) }))
      return wait(500)
    case 'moveFailed':
      if (e.reason === 'charDice') addLog(t('plakoro.log.failedChar'), 'bad')
      return wait(350)
    case 'damage': {
      hp[e.target] -= e.amount
      if (e.amount > 0) pulse(e.target, 'hit')
      const key = e.amount === 0 ? 'damageNone' : e.weakness ? 'damageWeak' : 'damage'
      let message = t(`plakoro.log.${key}`, { who: who(e.target), n: e.amount })
      if (e.blocked > 0) message += t('plakoro.log.blocked', { n: e.blocked })
      addLog(message, e.amount > 0 ? 'damage' : '')
      return wait(650)
    }
    case 'heal':
      hp[e.target] += e.amount
      pulse(e.target, 'heal')
      addLog(t('plakoro.log.heal', { who: who(e.target), n: e.amount }), 'good')
      return wait(500)
    case 'selfDamage':
      hp[e.target] -= e.amount
      pulse(e.target, 'hit')
      addLog(t('plakoro.log.selfDamage', { who: who(e.target), n: e.amount }), 'damage')
      return wait(550)
    case 'moveLocked':
      addLog(t('plakoro.log.moveLocked', { who: who(e.player), move: text.moveLabel(e.moveId) }))
      return wait(450)
    case 'battleEnded':
      addLog(t('plakoro.log.win', { who: who(e.winner) }), 'head')
      return wait(300)
    default:
      return undefined
  }
}

async function drain() {
  if (busy.value) return
  busy.value = true
  while (queue.length && alive) {
    const batch = queue.shift()
    if (batch.actor === null) {
      addLog(t('plakoro.log.start', { who: who(batch.state.firstPlayer) }), 'head')
    } else if (batch.actor === foe) {
      await wait(500) // 對手出招前停一下，比較看得出是誰在行動
    }
    for (const e of batch.events) await playEvent(e)
    shown.value = batch.state
    // 以引擎的狀態為準校正一次，避免播放過程累積誤差
    hp[0] = batch.state.players[0].hp
    hp[1] = batch.state.players[1].hp
  }
  busy.value = false
  skip.value = false
}

let unsubscribe = null
onMounted(() => {
  unsubscribe = props.source.subscribe((batch) => {
    queue.push(batch)
    drain()
  })
  props.source.start?.()
})
onBeforeUnmount(() => {
  alive = false
  unsubscribe?.()
})

// ── 畫面狀態 ──
const finished = computed(() => !busy.value && shown.value.phase === 'finished')
const myTurn = computed(() => !busy.value && shown.value.phase === 'chooseMove' && shown.value.active === you)
const choosingLock = computed(() => !busy.value && shown.value.phase === 'chooseLock' && shown.value.active === you)
const banner = computed(() => {
  if (finished.value) return shown.value.winner === you ? t('plakoro.board.win') : t('plakoro.board.lose')
  if (busy.value) return t('plakoro.board.playing')
  return shown.value.active === you ? t('plakoro.board.yourTurn') : t('plakoro.board.cpuTurn')
})
const diceCount = computed(() => (shown.value.phase === 'chooseMove' ? energyDiceCount(shown.value) : null))

const side = (player) => {
  const p = shown.value.players[player]
  return {
    player,
    data: p,
    moves: p.moves.map((id) => db.moves.get(id)),
    hp: Math.max(0, hp[player]),
    percent: Math.max(0, Math.min(100, (hp[player] / p.maxHp) * 100)),
  }
}
const mine = computed(() => side(you))
const theirs = computed(() => side(foe))

/** 目前生效或即將生效的狀態，用小標籤顯示 */
function chips(player) {
  const p = shown.value.players[player]
  const out = []
  // 輪到自己時 next 已經換成 current；還沒輪到時看 next
  const mods = shown.value.active === player && shown.value.phase !== 'finished' ? p.current : p.next
  if (mods.energyDelta) out.push(t('plakoro.board.nextEnergy', { n: (mods.energyDelta > 0 ? '+' : '') + mods.energyDelta }))
  if (p.shield.reduction) out.push(t('plakoro.board.shield', { n: p.shield.reduction }))
  if (p.shield.immunity.length) out.push(t('plakoro.board.immune'))
  return out
}

const legal = computed(() => (myTurn.value ? new Set(legalMoves(shown.value, you)) : new Set()))
function moveNote(id) {
  const p = shown.value.players[you]
  if (p.lastTurn?.moveId === id) return t('plakoro.board.usedLastTurn')
  if (shown.value.active === you && p.current.lockedMoveId === id) return t('plakoro.board.lockedByOpponent')
  return ''
}
const rates = computed(() => {
  const out = {}
  if (!myTurn.value) return out
  const p = shown.value.players[you]
  for (const id of p.moves) {
    const dice = defaultDiceSelection(shown.value, id, you).map((i) => p.dice[i])
    out[id] = energySuccessRate(dice, db.moves.get(id).cost)
  }
  return out
})

const error = ref('')
async function act(action) {
  error.value = ''
  try {
    await props.source.submit(action)
  } catch (e) {
    error.value = e.message
  }
}
const useMove = (moveId) => myTurn.value && legal.value.has(moveId) && act({ type: 'useMove', moveId })
const lockMove = (moveId) => choosingLock.value && act({ type: 'lockMove', moveId })
</script>

<template>
  <div class="pk-board">
    <section v-for="s in [theirs, mine]" :key="s.player" class="pk-side" :class="{ 'pk-side--mine': s.player === you }">
      <div class="pk-side__info" :class="flash[s.player] ? `pk-side__info--${flash[s.player]}` : ''">
        <img class="pk-side__img" :src="text.pokemonImage(s.data.pokemonId)" alt="" width="72" height="72">
        <div class="pk-side__body">
          <p class="pk-side__name">
            <span class="pk-side__who">{{ who(s.player) }}</span>
            {{ text.pokemonLabel(s.data.pokemonId) }}
            <EnergyPip :type="s.data.type" size="sm" />
          </p>
          <div
            class="pk-hp"
            role="progressbar"
            :aria-label="`${who(s.player)} HP`"
            :aria-valuenow="s.hp"
            aria-valuemin="0"
            :aria-valuemax="s.data.maxHp"
          >
            <div class="pk-hp__bar" :class="{ 'pk-hp__bar--low': s.percent <= 34 }" :style="{ width: s.percent + '%' }" />
          </div>
          <p class="pk-side__stats">
            <span class="pk-side__hp">{{ s.hp }} / {{ s.data.maxHp }}</span>
            <span class="pk-side__weak">{{ t('plakoro.weakness') }} <EnergyPip :type="s.data.weakness" size="sm" /></span>
            <span v-for="c in chips(s.player)" :key="c" class="pk-chip">{{ c }}</span>
          </p>
        </div>
      </div>

      <!-- 對手的招式：雙方的招式卡本來就是公開的 -->
      <details v-if="s.player === foe" class="pk-foe-moves">
        <summary>{{ t('plakoro.board.opponentMoves') }}</summary>
        <div class="pk-foe-moves__grid">
          <PlakoroMoveCard v-for="m in s.moves" :key="m.id" :move="m" compact />
        </div>
      </details>

      <!-- 中間：回合狀態與最近一次擲骰 -->
      <div v-if="s.player === foe" class="pk-center">
        <p class="pk-banner" :class="{ 'pk-banner--end': finished }" role="status" aria-live="polite">
          <span class="pk-banner__turn">{{ t('plakoro.board.turn', { n: shown.turn }) }}</span>
          {{ banner }}
          <span v-if="myTurn && diceCount !== null" class="pk-banner__dice">{{ t('plakoro.board.diceThisTurn', { n: diceCount }) }}</span>
        </p>
        <div v-if="lastRoll.player !== null" class="pk-roll" aria-hidden="true">
          <span class="pk-roll__label">{{ who(lastRoll.player) }} · {{ t('plakoro.board.energyDie') }}</span>
          <span class="pk-roll__dice">
            <span v-for="(face, i) in lastRoll.energy" :key="i" class="pk-roll__die" :class="{ 'pk-roll__die--ok': lastRoll.success, 'pk-roll__die--ng': lastRoll.success === false }">
              <EnergyPip v-for="(e, j) in face" :key="j" :type="e" />
            </span>
            <span v-if="!lastRoll.energy.length" class="pk-roll__none">—</span>
          </span>
          <template v-if="lastRoll.chars.length">
            <span class="pk-roll__label">{{ t('plakoro.board.charDie') }}</span>
            <span class="pk-roll__dice">
              <span v-for="(c, i) in lastRoll.chars" :key="i" class="pk-roll__char" :class="{ 'pk-roll__char--hit': c.hit }">{{ text.faceLabel(c.face) }}</span>
            </span>
          </template>
        </div>
        <div v-if="finished" class="pk-end">
          <PkButton variant="primary" @click="$emit('again')">{{ t('plakoro.board.again') }}</PkButton>
          <PkButton @click="$emit('edit')">{{ t('plakoro.board.edit') }}</PkButton>
        </div>
        <PkButton v-else-if="busy && !skip" size="sm" variant="ghost" @click="skip = true">{{ t('plakoro.board.skip') }}</PkButton>
      </div>

      <!-- 自己的招式 -->
      <div v-if="s.player === you" class="pk-my-moves">
        <h2 class="pk-my-moves__title">{{ t('plakoro.board.chooseMove') }}</h2>
        <p v-if="error" class="pk-error" role="alert">{{ error }}</p>
        <div class="pk-my-moves__grid">
          <PlakoroMoveCard
            v-for="m in s.moves"
            :key="m.id"
            :move="m"
            selectable
            :disabled="!legal.has(m.id)"
            :note="moveNote(m.id)"
            :energy-rate="rates[m.id] ?? null"
            @select="useMove"
          />
        </div>
      </div>
    </section>

    <section class="pk-log" aria-labelledby="pk-log-title">
      <h2 id="pk-log-title" class="pk-log__title">{{ t('plakoro.board.log') }}</h2>
      <ol ref="logEl" class="pk-log__list" tabindex="0">
        <li v-if="!log.length" class="pk-log__empty">{{ t('plakoro.board.logEmpty') }}</li>
        <li v-for="l in log" :key="l.id" class="pk-log__item" :class="l.tone ? `pk-log__item--${l.tone}` : ''">{{ l.message }}</li>
      </ol>
    </section>

    <PkModal :open="choosingLock" :title="t('plakoro.board.lockTitle')" persistent>
      <p class="pk-lock__desc">{{ t('plakoro.board.lockDesc') }}</p>
      <div class="pk-lock__grid">
        <PlakoroMoveCard v-for="m in theirs.moves" :key="m.id" :move="m" selectable compact @select="lockMove" />
      </div>
    </PkModal>
  </div>
</template>

<style scoped>
.pk-board { display: flex; flex-direction: column; gap: 14px; }
.pk-side { display: flex; flex-direction: column; gap: 12px; }

.pk-side__info {
  display: flex; align-items: center; gap: 14px; padding: 12px 16px;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
  transition: border-color 0.2s, background 0.2s;
}
.pk-side--mine .pk-side__info { border-color: var(--side-ally-solid); }
.pk-side__info--hit { border-color: var(--danger); background: rgba(255, 107, 107, 0.12); }
.pk-side__info--heal { border-color: var(--success); background: rgba(74, 222, 128, 0.1); }
.pk-side__img { width: 72px; height: 72px; object-fit: contain; flex: none; }
.pk-side__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.pk-side__name { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 700; }
.pk-side__who { padding: 1px 8px; font-size: 0.72rem; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.pk-side__stats { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; font-size: 0.82rem; color: var(--text-secondary); }
.pk-side__hp { font-size: 1rem; font-weight: 800; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.pk-side__weak { display: inline-flex; align-items: center; gap: 4px; }
.pk-chip { padding: 1px 8px; font-size: 0.72rem; font-weight: 700; color: var(--info); border: 1px solid currentColor; border-radius: 999px; }

.pk-hp { height: 12px; overflow: hidden; background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.pk-hp__bar { height: 100%; background: var(--success); border-radius: 999px; transition: width 0.4s ease; }
.pk-hp__bar--low { background: var(--danger); }

.pk-foe-moves { padding: 8px 14px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-foe-moves > summary { cursor: pointer; font-size: 0.85rem; font-weight: 700; color: var(--text-secondary); }
.pk-foe-moves__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; margin-top: 10px; }

.pk-center { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 14px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); }
.pk-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; font-size: 1.1rem; font-weight: 800; text-align: center; }
.pk-banner--end { font-size: 1.5rem; color: var(--accent-text); }
.pk-banner__turn { padding: 2px 10px; font-size: 0.78rem; font-weight: 700; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.pk-banner__dice { flex-basis: 100%; font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); }
.pk-roll { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 8px 12px; width: 100%; max-width: 520px; }
.pk-roll__label { font-size: 0.75rem; font-weight: 700; color: var(--text-muted); }
.pk-roll__dice { display: flex; flex-wrap: wrap; gap: 6px; min-height: 2rem; align-items: center; }
.pk-roll__die { display: inline-flex; gap: 2px; padding: 3px; border: 1px solid var(--border-light); border-radius: 8px; }
.pk-roll__die--ok { border-color: var(--success); }
.pk-roll__die--ng { border-color: var(--danger); }
.pk-roll__none { color: var(--text-muted); }
.pk-roll__char { padding: 3px 10px; font-size: 0.85rem; font-weight: 700; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 8px; }
.pk-roll__char--hit { color: var(--success); border-color: currentColor; }
.pk-end { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }

.pk-my-moves__title { margin-bottom: 8px; font-size: 0.95rem; color: var(--text-secondary); }
.pk-my-moves__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px; }
.pk-error { margin-bottom: 8px; font-size: 0.85rem; color: var(--danger); }

.pk-log { padding: 14px 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pk-log__title { margin-bottom: 8px; font-size: 0.95rem; color: var(--text-secondary); }
.pk-log__list { max-height: 260px; overflow-y: auto; list-style: none; display: flex; flex-direction: column; gap: 3px; font-size: 0.85rem; line-height: 1.5; }
.pk-log__list:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-log__empty { color: var(--text-muted); }
.pk-log__item { color: var(--text-secondary); padding-left: 12px; }
.pk-log__item--head { margin-top: 6px; padding-left: 0; font-weight: 700; color: var(--text-primary); }
.pk-log__item--good { color: var(--success); }
.pk-log__item--bad { color: var(--text-muted); }
.pk-log__item--damage { color: var(--danger); }

.pk-lock__desc { margin-bottom: 12px; font-size: 0.9rem; color: var(--text-secondary); }
.pk-lock__grid { display: grid; gap: 8px; }

@media (prefers-reduced-motion: reduce) {
  .pk-hp__bar, .pk-side__info { transition: none; }
}
</style>
