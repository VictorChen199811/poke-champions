<script setup>
// 對戰畫面。只透過「對戰來源」拿狀態與送動作，不直接呼叫規則引擎的結算，
// 所以同一個元件可以接本機（PVE）或連線（PVP）的來源。
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from './ui/PkButton.vue'
import PkModal from './ui/PkModal.vue'
import EnergyPip from './EnergyPip.vue'
import EnergyFace from './EnergyFace.vue'
import FaceIcon from './FaceIcon.vue'
import PlakoroMoveCard from './PlakoroMoveCard.vue'
import RichText from './RichText.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { db, legalMoves, energyDiceCount, extraDiceCount, defaultDiceSelection, defaultExtraSelection, deciderOf, dieFaces, ENERGY_TYPES, FACES } from '../engine/index.js'
import { energySuccessRate, energySuccessRateWithExtra } from '../game/probability.js'
import { DOUBLE_CHIPS, doubleChipKey } from '../game/chips.js'
import evolutionIcon from '../assets/evolution.png'
import { soundOn, play } from '../game/sfx.js'

const props = defineProps({
  /** createLocalBattleSource 或之後連線版回傳的物件 */
  source: { type: Object, required: true },
  /** 對手顯示的名稱（PVE 是「電腦」，PVP 會是對方的暱稱） */
  opponentLabel: { type: String, default: '' },
  /** 好友對戰：結束後只有「再來一場」一個按鈕（要等對方也同意），文字由外面給 */
  online: { type: Boolean, default: false },
  againLabel: { type: String, default: '' },
  againDisabled: { type: Boolean, default: false },
})
const emit = defineEmits(['again', 'edit', 'finished', 'quit'])

const { t } = useI18n()
const text = usePlakoroText()
const you = props.source.you
const foe = 1 - you

// ── 播放佇列：來源一次可能送來好幾批（自己的動作 + 對手的回應），畫面一批一批、一個事件一個事件播 ──
const shown = ref(props.source.getState()) // 已經播完的狀態；按鈕是否可按都看它
const hp = reactive([shown.value.players[0].hp, shown.value.players[1].hp])
const busy = ref(false)
const log = ref([])
const logEl = ref(null)
const lastRoll = reactive({ player: null, moveId: null, energy: [], success: null, chars: [], foeChars: [], evolution: null, extraSkipped: 0 })
/** 這次擲骰是為了哪一張招式：名稱、屬性與需要的能量，顯示在擲骰結果上方 */
/** 這一組追加效果有沒有被擲出的角色骰觸發（骰子還在滾時不算） */
const groupHit = (g) => !rolling.char && lastRoll.chars.some((c) => c.hit && g.faces.includes(c.face))
/** 不需要能量的招式（進化機會！）不顯示空的能量骰那一列 */
const showEnergyRow = computed(() => !lastMove.value || lastMove.value.cost.length > 0 || lastRoll.energy.length > 0)
const lastMove = computed(() => (lastRoll.moveId ? db.moves.get(lastRoll.moveId) ?? null : null))
// ── 判定舞台 ──
/** 出招到判定結束（含回合中途要做決定的時候）：判定區放大蓋掉招式區 */
const staging = ref(false)
/** 對手的招式卡還蓋著 */
const cardBack = ref(false)
/** 每出一招加一，招式卡的進場動畫才會重播 */
const cardKey = ref(0)
/** 已經停下來的能量骰擲出的能量 */
const landedEnergies = computed(() => lastRoll.energy.filter((_, i) => !rolling.energy.includes(i)).flat())
/** 招式需要的每一格能量，以及目前被哪個擲出的能量填上（指定類型先配，無色用剩下的任何能量補） */
const slots = computed(() => {
  const pool = [...landedEnergies.value]
  const out = (lastMove.value?.cost ?? []).map((type) => ({ type, filled: null }))
  for (const slot of out) {
    const i = slot.type === 'normal' ? -1 : pool.indexOf(slot.type)
    if (i >= 0) slot.filled = pool.splice(i, 1)[0]
  }
  for (const slot of out) if (slot.type === 'normal' && pool.length) slot.filled = pool.shift()
  return out
})
const slotsMissing = computed(() => slots.value.filter((slot) => !slot.filled).length)
const flash = reactive([null, null]) // 'hit' | 'heal'
// 播放途中發生的進化：畫面先換成新型態，等這批事件播完、狀態更新後就清掉
const evolvedTo = reactive([null, null])
const queue = []
let logId = 0
let alive = true

const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const wait = (ms) => (reducedMotion || !alive ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)))

// ── 擲骰動畫：骰子先翻滾（快速換面），再一顆一顆停在實際擲出的結果 ──
/** energy：還在滾的能量骰位置；char：最後一顆角色骰是否在滾；evo：進化骰是否在滾 */
const rolling = reactive({ energy: [], char: false, evo: false })
/** 進化骰滾動時輪流閃過的面：true 是進化圖案，false 是空白面 */
const evoFace = ref(false)
const animating = () => !reducedMotion && alive
const pickRandom = (list) => list[Math.floor(Math.random() * list.length)]
/** 每隔一小段時間呼叫 tick 換一次面，持續 ms 毫秒；減少動態效果的設定下直接結束 */
async function tumble(ms, tick) {
  tick()
  const timer = setInterval(tick, 170)
  await wait(ms)
  clearInterval(timer)
}

async function rollEnergy(e) {
  const final = e.rolls.map((r) => r.energies)
  // 重擲時只有被重擲的那幾顆會滾；多擲時只有新加進來的那幾顆會滾，前面擲好的留在原地
  const kept = lastRoll.energy.length
  const moving = e.added?.length && kept === final.length - e.added.length
    ? e.added
    : !e.rerolled?.length && kept === final.length && kept > 0 && final.every((face, i) => face.join() === lastRoll.energy[i].join())
      ? [] // 同一批結果再送一次（接著要對手指定重擲）：不用重播
      : e.rerolled?.length && kept === final.length ? e.rerolled.filter((i) => i < final.length) : final.map((_, i) => i)
  if (!animating() || !moving.length) {
    lastRoll.energy = final
    return
  }
  const pool = shown.value.players[e.player].dice.flatMap(dieFaces)
  lastRoll.energy = final.map((face, i) => (moving.includes(i) ? pickRandom(pool) : face))
  rolling.energy = [...moving]
  await tumble(550, () => {
    for (const i of rolling.energy) lastRoll.energy[i] = pickRandom(pool)
  })
  // 一顆一顆停：每停一顆，上面的能量格就填一次，看得出離成功還差多少
  for (const i of moving) {
    const before = slotsMissing.value
    lastRoll.energy[i] = final[i]
    rolling.energy = rolling.energy.filter((x) => x !== i)
    play(slotsMissing.value < before ? 'fill' : 'land')
    await wait(280)
  }
  lastRoll.energy = final
  rolling.energy = []
}

async function rollChar(e, replaceLast) {
  const entry = reactive({ face: e.face, hit: e.hit })
  if (replaceLast) lastRoll.chars.splice(-1, 1, entry)
  else lastRoll.chars.push(entry)
  if (!animating()) return
  rolling.char = true
  // 越轉越慢再停下：每換一面，卡上列著那一面的效果會跟著亮一下，像輪盤
  let prev = null
  for (const ms of [70, 75, 85, 95, 110, 130, 155, 190, 235, 290]) {
    const others = FACES.filter((f) => f !== prev)
    prev = entry.face = pickRandom(others)
    play('tick')
    await wait(ms)
    if (!alive) break
  }
  entry.face = e.face
  rolling.char = false
  play(e.hit ? 'trigger' : 'land')
}

/** 飄在記分板上的數字：每位玩家一個（傷害、回復、弱點） */
const floats = reactive([null, null])
let floatId = 0
function float(player, text, kind) {
  const id = ++floatId
  floats[player] = { id, text, kind }
  setTimeout(() => {
    if (floats[player]?.id === id) floats[player] = null
  }, 1100)
}
/** 舞台上的攻擊動作：造成傷害的那一下，出招的一方往對手衝過去 */
const lunge = ref(null)
function strike(player) {
  lunge.value = player
  setTimeout(() => {
    if (lunge.value === player) lunge.value = null
  }, 380)
}
/** 對手被要求擲的角色骰裡命中了幾次，以及因此追加的傷害（這一招的效果寫的是「每出現…追加 N」時才算得出來） */
const foeCharBonus = computed(() => {
  const hits = lastRoll.foeChars.filter((c) => c.hit && !c.rolling).length
  const fx = lastMove.value?.dice.flatMap((g) => g.effects).find((e) => e.kind === 'damagePerOpponentDice')
  return fx && hits ? hits * fx.amount : 0
})
/** 角色骰還在轉時，目前閃過的那一面屬於這一組效果 */
const groupLive = (g) => rolling.char && g.faces.includes(lastRoll.chars[lastRoll.chars.length - 1]?.face)

const who = (player) => (player === you ? t('plakoro.board.you') : props.opponentLabel || t('plakoro.board.cpu'))

/** 完整的對戰紀錄在彈窗裡；畫面上只留最近一筆 */
const logOpen = ref(false)
const foeMovesOpen = ref(false)
const latestLog = computed(() => log.value[log.value.length - 1] ?? null)
const scrollLogToEnd = () => nextTick(() => {
  if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
})
watch(logOpen, (open) => open && scrollLogToEnd())
function addLog(message, tone = '') {
  log.value.push({ id: ++logId, message, tone })
  if (logOpen.value) scrollLogToEnd()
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
      Object.assign(lastRoll, { player: e.player, moveId: e.moveId, energy: [], success: null, chars: [], foeChars: [], evolution: null, extraSkipped: 0 })
      staging.value = true
      cardKey.value += 1
      play('card')
      // 對手的招式卡先蓋著，停一下再翻開
      if (e.player === foe && animating()) {
        cardBack.value = true
        await wait(450)
        cardBack.value = false
      }
      addLog(t(e.evolution ? 'plakoro.log.moveChosenEvo' : 'plakoro.log.moveChosen', { who: who(e.player), move: text.moveLabel(e.moveId), n: e.diceCount }), 'head')
      if (e.chosenBy != null) addLog(t('plakoro.log.moveChosenBy', { who: who(e.player) }))
      return wait(600)
    case 'energyRoll': {
      Object.assign(lastRoll, { player: e.player, success: null, chars: [] })
      await rollEnergy(e)
      lastRoll.success = e.success
      lastRoll.extraSkipped = e.extraSkipped ?? 0
      if (e.success !== null) play(e.success ? 'ok' : 'fail')
      const energies = text.energiesLabel(e.rolls.flatMap((r) => r.energies))
      if (e.success === null) {
        // 還要等對手指定重擲，先只顯示擲出的結果
        addLog(t('plakoro.log.energyRolled', { energies }))
        return wait(600)
      }
      if (e.rerolled?.length) addLog(t('plakoro.log.energyRerolled', { n: e.rerolled.length }))
      addLog(t(e.success ? 'plakoro.log.energyOk' : 'plakoro.log.energyFail', { energies }), e.success ? 'good' : 'bad')
      if (e.extraSkipped) addLog(t('plakoro.board.extraSkipped', { n: e.extraSkipped }))
      return wait(700)
    }
    case 'charRoll':
      if (e.reroll) {
        await rollChar(e, true)
        addLog(t(e.hit ? 'plakoro.log.charReroll' : 'plakoro.log.charRerollMiss', { face: text.faceLabel(e.face) }), e.hit ? 'good' : '')
        return wait(650)
      }
      await rollChar(e, false)
      if (e.forced) addLog(t('plakoro.log.charForced', { face: text.faceLabel(e.face) }))
      addLog(t(e.hit ? 'plakoro.log.charHit' : 'plakoro.log.charMiss', { face: text.faceLabel(e.face) }), e.hit ? 'good' : '')
      return wait(650)
    case 'chipsSwapped':
      addLog(t('plakoro.log.chipsSwapped', { who: who(e.player), n: e.die + 1 }))
      return wait(450)
    case 'evolutionRoll':
      lastRoll.evolution = e.success
      if (animating()) {
        rolling.evo = true
        await tumble(750, () => {
          evoFace.value = !evoFace.value
        })
        rolling.evo = false
      }
      addLog(t(e.success ? 'plakoro.log.evoRollOk' : 'plakoro.log.evoRollNg'), e.success ? 'good' : '')
      return wait(750)
    case 'evolved':
      // 進化當下就換成新的型態與 HP，不等整批事件播完
      evolvedTo[e.player] = { pokemonId: e.to, maxHp: e.maxHp }
      hp[e.player] = e.hp
      pulse(e.player, 'heal')
      addLog(t('plakoro.log.evolved', { who: who(e.player), name: text.pokemonLabel(e.to), hp: e.hp, max: e.maxHp, n: e.dice }), 'good')
      return wait(900)
    case 'evolutionFailed':
      addLog(t('plakoro.log.evolutionFailed'))
      return wait(400)
    case 'extraTurn':
      addLog(t('plakoro.log.extraTurn', { who: who(e.player) }), 'head')
      return wait(500)
    case 'charRollBlocked':
      addLog(t('plakoro.log.charBlocked'))
      return wait(450)
    case 'opponentCharRoll': {
      // 招式要對手擲角色骰（可能連擲好幾次）：每一次都在舞台上擲給玩家看，命中的標出來
      const entry = reactive({ face: e.face, hit: e.hit, rolling: animating() })
      lastRoll.foeChars.push(entry)
      if (entry.rolling) {
        let prev = null
        for (const ms of [70, 80, 95, 115, 145, 190]) {
          prev = entry.face = pickRandom(FACES.filter((f) => f !== prev))
          play('tick')
          await wait(ms)
          if (!alive) break
        }
        entry.face = e.face
        entry.rolling = false
      }
      play(e.hit ? 'trigger' : 'land')
      addLog(t('plakoro.log.opponentChar', { who: who(e.player), face: text.faceLabel(e.face) }), e.hit ? 'good' : '')
      return wait(450)
    }
    case 'opponentEnergyRoll':
      addLog(t('plakoro.log.opponentEnergy', { who: who(e.player), energies: text.energiesLabel(e.rolls.flatMap((r) => r.energies)) }))
      return wait(500)
    case 'moveFailed':
      if (e.reason === 'charDice') addLog(t('plakoro.log.failedChar'), 'bad')
      return wait(350)
    case 'damage': {
      hp[e.target] -= e.amount
      if (e.amount > 0) {
        if (lastRoll.player !== null && lastRoll.player !== e.target) strike(lastRoll.player)
        pulse(e.target, 'hit')
        float(e.target, `-${e.amount}`, e.weakness ? 'weak' : 'hit')
        play(hp[e.target] <= 0 ? 'ko' : 'hit')
      }
      const key = e.amount === 0 ? 'damageNone' : e.weakness ? 'damageWeak' : 'damage'
      let message = t(`plakoro.log.${key}`, { who: who(e.target), n: e.amount })
      if (e.blocked > 0) message += t('plakoro.log.blocked', { n: e.blocked })
      addLog(message, e.amount > 0 ? 'damage' : '')
      return wait(e.amount > 0 ? 850 : 500)
    }
    case 'heal':
      hp[e.target] += e.amount
      pulse(e.target, 'heal')
      float(e.target, `+${e.amount}`, 'heal')
      play('heal')
      addLog(t('plakoro.log.heal', { who: who(e.target), n: e.amount }), 'good')
      return wait(500)
    case 'selfDamage':
      hp[e.target] -= e.amount
      pulse(e.target, 'hit')
      float(e.target, `-${e.amount}`, 'hit')
      play(hp[e.target] <= 0 ? 'ko' : 'hit')
      addLog(t('plakoro.log.selfDamage', { who: who(e.target), n: e.amount }), 'damage')
      return wait(550)
    case 'moveLocked':
      addLog(t('plakoro.log.moveLocked', { who: who(e.player), move: text.moveLabel(e.moveId) }))
      return wait(450)
    case 'battleEnded':
      // 連線對戰可能因為超時或認輸而結束
      if (e.winner === you) play('win')
      addLog(t(e.reason === 'timeout' ? 'plakoro.log.winTimeout' : e.reason === 'forfeit' ? 'plakoro.log.winForfeit' : 'plakoro.log.win', { who: who(e.winner) }), 'head')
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
    Object.assign(rolling, { energy: [], char: false, evo: false })
    evolvedTo[0] = evolvedTo[1] = null
    // 以引擎的狀態為準校正一次，避免播放過程累積誤差
    hp[0] = batch.state.players[0].hp
    hp[1] = batch.state.players[1].hp
  }
  busy.value = false
  cardBack.value = false
  // 回合中途還有決定要做（重擲、替對手選招式…）時舞台留著；整個回合結束才收起來
  staging.value = !!shown.value.pending && shown.value.phase !== 'finished'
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
// 一場打完、結果播完時通知外面記戰績。帶的是開場時的寶可夢（進化前）。
// 進來時就已經結束（重新整理、重連）的不算，避免同一場記兩次。
const startPokemon = shown.value.players.map((p) => p.pokemonId)
let reported = shown.value.phase === 'finished'
watch(finished, (done) => {
  if (!done || reported) return
  reported = true
  const s = shown.value
  emit('finished', { win: s.winner === you, me: startPokemon[you], foe: startPokemon[foe], first: s.firstPlayer === you, turns: s.turn })
})
const myTurn = computed(() => !busy.value && shown.value.phase === 'chooseMove' && shown.value.active === you)
/** 輪到自己做的回合中途決定（重擲、封鎖招式、替對手選招式…）；沒有就是 null */
const decision = computed(() => (!busy.value && shown.value.pending?.player === you ? shown.value.pending : null))
const deciding = (kind) => decision.value?.kind === kind
const choosingLock = computed(() => deciding('lockMove'))
const banner = computed(() => {
  if (finished.value) return shown.value.winner === you ? t('plakoro.board.win') : t('plakoro.board.lose')
  if (busy.value) return t('plakoro.board.playing')
  if (decision.value) return t('plakoro.board.decide')
  if (deciderOf(shown.value) !== you) return shown.value.active === you ? t('plakoro.board.waiting') : props.online ? t('plakoro.board.foeTurn', { who: who(foe) }) : t('plakoro.board.cpuTurn')
  return t('plakoro.board.yourTurn')
})
// ── 換回合時，輪到的玩家畫面中央跳出「輪到你了」──
const turnToast = ref(false)
let turnToastTimer = null
watch(myTurn, (mine) => {
  if (!mine) return
  clearTimeout(turnToastTimer)
  turnToast.value = true
  turnToastTimer = setTimeout(() => { turnToast.value = false }, 1400)
// immediate：一開場就輪到自己（先攻）時也要提示
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(turnToastTimer))

const diceCount = computed(() => (shown.value.phase === 'chooseMove' ? energyDiceCount(shown.value) : null))

// ── 自己選要擲哪幾顆能量骰（骰數不是 3 顆時；要擲哪幾顆由擲骰的人決定）──
/** 每顆骰要擲幾次；null 表示交給系統依招式自動挑 */
const diceCounts = ref(null)
watch(() => shown.value.turn, () => (diceCounts.value = null))
// 手上的能量骰顆數：一般 3 顆，進化後 4 顆、5 顆
const baseDice = computed(() => shown.value.players[you].dice.length)
// 出招前能選的只有「少擲時要擲哪幾顆」；多擲是擲完第一次、看過結果之後才選（見下面的 extraEnergy）
const canChooseDice = computed(() => myTurn.value && diceCount.value > 0 && diceCount.value < baseDice.value)
const maxPerDie = computed(() => 1)
const minPerDie = computed(() => 0)
/** 這個回合多擲幾顆（輪到自己選招式時才有值） */
const extraCount = computed(() => (myTurn.value ? extraDiceCount(shown.value, you) : 0))
function cycleDie(i) {
  const counts = diceCounts.value ? [...diceCounts.value] : Array(baseDice.value).fill(minPerDie.value)
  counts[i] = counts[i] >= maxPerDie.value ? minPerDie.value : counts[i] + 1
  diceCounts.value = counts
}
const diceMissing = computed(() => (diceCounts.value ? diceCount.value - diceCounts.value.reduce((a, b) => a + b, 0) : 0))
const manualSelection = computed(() =>
  canChooseDice.value && diceCounts.value && diceMissing.value === 0
    ? diceCounts.value.map((_, i) => i).filter((i) => diceCounts.value[i] > 0).concat(diceCounts.value.flatMap((c, i) => Array(Math.max(0, c - 1)).fill(i)))
    : null)
const diceBlocked = computed(() => canChooseDice.value && !!diceCounts.value && diceMissing.value !== 0)
const myDice = computed(() => shown.value.players[you].dice.map(dieFaces))
/** 每顆骰子的配置都一樣時，擲哪幾顆沒有差別，不必讓玩家選 */
const diceIdentical = computed(() => {
  const keys = myDice.value.map((faces) => faces.map((f) => [...f].sort().join('+')).sort().join('|'))
  return keys.every((k) => k === keys[0])
})
const dicePicked = computed(() => (diceCounts.value ? diceCounts.value.reduce((a, b) => a + b, 0) : 0))
/** 開始自己選：先帶入一組合法的選法，再讓玩家調整，不會一打開就是「還缺 2 顆」 */
function startManualDice() {
  const counts = Array(baseDice.value).fill(minPerDie.value)
  let left = diceCount.value - counts.reduce((a, b) => a + b, 0)
  for (let i = 0; left > 0; i = (i + 1) % counts.length) {
    if (counts[i] < maxPerDie.value) {
      counts[i] += 1
      left -= 1
    }
  }
  diceCounts.value = counts
}

// ── 回合中途的決定 ──
const stage = computed(() => shown.value.turnCtx?.stage ?? null)
/** 這個面有沒有命中目前這一招的任何一組效果 */
const groupHitFace = (face) => !!lastMove.value?.dice.some((g) => g.faces.includes(face))
const rerollFace = computed(() => stage.value?.faces?.[stage.value.faces.length - 1] ?? null)
const energyPicks = ref([])
watch(() => decision.value?.kind, () => (energyPicks.value = []))
function toggleEnergyPick(i) {
  const picks = energyPicks.value
  if (picks.includes(i)) energyPicks.value = picks.filter((x) => x !== i)
  else if (picks.length < decision.value.count) energyPicks.value = [...picks, i]
}
// ── 多擲：第一次擲完、能量格填到一半時，選哪幾顆能量骰再擲一次 ──
const extraPicks = ref([])
watch(() => (decision.value?.kind === 'extraEnergy' ? `${shown.value.turn}-${stage.value?.rolls.length}` : ''), (on) => {
  // 先帶入建議的選法（最容易補上還缺的能量），玩家可以改
  extraPicks.value = on ? defaultExtraSelection(shown.value) : []
})
function toggleExtraPick(i) {
  const picks = extraPicks.value
  if (picks.includes(i)) extraPicks.value = picks.filter((x) => x !== i)
  else if (picks.length < decision.value.count) extraPicks.value = [...picks, i]
}
/** 每顆骰第一次擲出了什麼，顯示在選擇的按鈕上 */
const firstRollOf = (die) => stage.value?.rolls.find((r) => r.die === die)?.energies ?? null
const confirmExtraPicks = () => extraPicks.value.length === decision.value?.count && act({ type: 'extraEnergy', dice: extraPicks.value })
const foeLegalMoves = computed(() => (deciding('pickOpponentMove') ? legalMoves(shown.value, foe).map((id) => db.moves.get(id)) : []))

const swap = reactive({ die: 0, single: [], double: [] })
function loadSwapDie(i) {
  const die = shown.value.players[you].dice[i]
  Object.assign(swap, { die: i, single: [...die.single], double: die.double.map((c) => [...c]) })
}
/** 換晶片的選單：出過的雙能量晶片；手上那片若不在清單裡（舊房間的配置）也列出來，才看得到目前是什麼 */
const swapDoubleOptions = (current) =>
  DOUBLE_CHIPS.some((c) => c.key === doubleChipKey(current)) ? DOUBLE_CHIPS : [{ key: doubleChipKey(current), pair: current }, ...DOUBLE_CHIPS]
loadSwapDie(0) // 彈窗的內容在關閉時也會渲染，草稿一開始就要有完整的結構
watch(() => deciding('swapChips'), (on) => on && loadSwapDie(0))

const side = (player) => {
  const p = { ...shown.value.players[player], ...(evolvedTo[player] ?? {}) }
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
  // 比招式名稱：進化後換了一組卡，上一回合用過「進化機會！」的話，新的那張也不能用
  if (p.lastTurn && db.moves.get(id).nameJa === p.lastTurn.moveName) return t('plakoro.board.usedLastTurn')
  if (shown.value.active === you && p.current.lockedMoveId === id) return t('plakoro.board.lockedByOpponent')
  return ''
}
const rates = computed(() => {
  const out = {}
  if (!myTurn.value || diceBlocked.value) return out
  const p = shown.value.players[you]
  for (const id of p.moves) {
    const dice = (manualSelection.value ?? defaultDiceSelection(shown.value, id, you)).map((i) => p.dice[i])
    out[id] = extraCount.value ? energySuccessRateWithExtra(dice, db.moves.get(id).cost, extraCount.value) : energySuccessRate(dice, db.moves.get(id).cost)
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
// ── 對戰中畫面固定在一個螢幕裡，整頁不捲動 ──
// 對戰區的高度 = 視窗高度扣掉它上面的東西（導覽列，好友對戰還有房間列與計時）。
// 放不下時只有招式那一區自己捲；視窗太矮（橫放的手機）就不固定，照一般頁面往下排。
const boardEl = ref(null)
const fixed = ref(false)
const boardTop = ref(0)
const MIN_FIXED_HEIGHT = 520
function measure() {
  if (!boardEl.value) return
  fixed.value = window.innerHeight >= MIN_FIXED_HEIGHT
  document.documentElement.style.overflow = fixed.value ? 'hidden' : ''
  if (!fixed.value) return
  if (window.scrollY) window.scrollTo(0, 0)
  boardTop.value = Math.max(0, Math.round(boardEl.value.getBoundingClientRect().top))
}
let layoutObserver = null
onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
  // 上面的區塊高度變了（計時列出現、提示訊息換行）要重新量
  layoutObserver = new ResizeObserver(measure)
  if (boardEl.value?.parentElement) layoutObserver.observe(boardEl.value.parentElement)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure)
  layoutObserver?.disconnect()
  document.documentElement.style.overflow = ''
})

function useMove(moveId) {
  if (!myTurn.value || diceBlocked.value || !legal.value.has(moveId)) return
  act({ type: 'useMove', moveId, ...(manualSelection.value ? { dice: manualSelection.value } : {}) })
}
const lockMove = (moveId) => choosingLock.value && act({ type: 'lockMove', moveId })
const pickOpponentMove = (moveId) => deciding('pickOpponentMove') && act({ type: 'pickOpponentMove', moveId })
const confirmEnergyPicks = () => energyPicks.value.length === decision.value?.count && act({ type: 'rerollEnergy', dice: energyPicks.value })
const applySwap = () => act({ type: 'swapChips', changes: [{ die: swap.die, single: [...swap.single], double: swap.double.map((c) => [...c]) }] })
const skipSwap = () => act({ type: 'swapChips', changes: [] })
</script>

<template>
  <div ref="boardEl" class="pk-board" :class="{ 'pk-board--fixed': fixed }" :style="fixed ? { height: `calc(100dvh - ${boardTop}px - 8px)` } : null">
    <!-- 記分板與擲骰結果在上方，招式在中間，最下面一列是最近一筆紀錄與對手的招式 -->
    <div class="pk-hud">
      <div class="pk-score">
        <div
          v-for="s in [mine, theirs]"
          :key="s.player"
          class="pk-side__info"
          :class="[{ 'pk-side__info--mine': s.player === you }, flash[s.player] ? `pk-side__info--${flash[s.player]}` : '']"
        >
          <img class="pk-side__img" :class="{ 'pk-side__img--shake': flash[s.player] === 'hit', 'pk-side__img--ko': s.hp <= 0 }" :src="text.pokemonImage(s.data.pokemonId)" alt="" width="44" height="44">
          <!-- 受到傷害、回復時飄出來的數字；打到弱點會多一個標記 -->
          <span v-if="floats[s.player] && !staging" :key="floats[s.player].id" class="pk-float" :class="`pk-float--${floats[s.player].kind}`" aria-hidden="true">
            {{ floats[s.player].text }}<small v-if="floats[s.player].kind === 'weak'">{{ t('plakoro.board.weakHit') }}</small>
          </span>
          <div class="pk-side__body">
            <p class="pk-side__name">
              <span class="pk-side__who">{{ who(s.player) }}</span>
              <span class="pk-side__mon">{{ text.pokemonLabel(s.data.pokemonId) }}</span>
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
              <!-- 殘影：HP 條先扣，殘影晚一點才跟上，看得出這一下扣了多少 -->
              <div class="pk-hp__ghost" :style="{ width: s.percent + '%' }" />
              <div class="pk-hp__bar" :class="{ 'pk-hp__bar--mid': s.percent <= 50 && s.percent > 25, 'pk-hp__bar--low': s.percent <= 25 }" :style="{ width: s.percent + '%' }" />
            </div>
            <p class="pk-side__stats">
              <span class="pk-side__hp">{{ s.hp }}<span class="pk-side__max"> / {{ s.data.maxHp }}</span></span>
              <span class="pk-side__weak">{{ t('plakoro.weakness') }} <EnergyPip :type="s.data.weakness" size="sm" /></span>
              <span v-for="c in chips(s.player)" :key="c" class="pk-chip">{{ c }}</span>
            </p>
          </div>
        </div>
      </div>

      <!-- 分出勝負後這一列收起來（只留給讀屏軟體唸）：結果改用遮罩蓋在招式區上面 -->
      <div class="pk-center" :class="{ 'sr-only': finished }">
      <!-- 換回合提示：只給輪到的玩家看，蓋在狀態列自己上面，不擋記分板和招式卡；文字同時由狀態列唸給讀屏軟體 -->
      <Transition name="pk-turn">
        <p v-if="turnToast" class="pk-turn" aria-hidden="true">{{ t('plakoro.board.yourTurnToast') }}</p>
      </Transition>
      <p class="pk-banner" :class="{ 'pk-banner--end': finished, 'pk-banner--win': finished && shown.winner === you, 'pk-banner--lose': finished && shown.winner !== you }" role="status" aria-live="polite">
        {{ banner }}
        <span v-if="myTurn && diceCount !== null && !canChooseDice" class="pk-banner__dice">{{ extraCount ? t('plakoro.board.diceExtraNote', { base: baseDice, extra: extraCount }) : t('plakoro.board.diceThisTurn', { n: diceCount }) }}</span>
      </p>
      </div>
    </div>

    <!-- 判定：出招後這一區放大成「舞台」，蓋掉招式區，一步一步演出；判定結束後縮回成上一招的摘要 -->
    <div v-if="lastRoll.player !== null" class="pk-roll" :class="{ 'pk-roll--stage': staging }" aria-hidden="true">
      <!-- 舞台上方：雙方的寶可夢面對面，出招的一方亮起來、箭頭指向對手；傷害與回復的數字飄在挨打的那一隻上面 -->
      <div v-if="staging" class="pk-arena">
        <div
          v-for="s in [mine, theirs]"
          :key="s.player"
          class="pk-arena__mon"
          :class="[s.player === you ? 'pk-arena__mon--mine' : 'pk-arena__mon--foe', flash[s.player] ? `pk-arena__mon--${flash[s.player]}` : '', { 'pk-arena__mon--active': lastRoll.player === s.player, 'pk-arena__mon--lunge': lunge === s.player, 'pk-arena__mon--ko': s.hp <= 0 }]"
        >
          <img class="pk-arena__img" :src="text.pokemonImage(s.data.pokemonId)" alt="" width="84" height="84">
          <span v-if="floats[s.player]" :key="floats[s.player].id" class="pk-float" :class="`pk-float--${floats[s.player].kind}`">
            {{ floats[s.player].text }}<small v-if="floats[s.player].kind === 'weak'">{{ t('plakoro.board.weakHit') }}</small>
          </span>
          <span class="pk-arena__name">{{ text.pokemonLabel(s.data.pokemonId) }}</span>
        </div>
        <span class="pk-arena__dir" :class="{ 'pk-arena__dir--foe': lastRoll.player === foe }"><i /><i /><i /></span>
      </div>
      <!-- 出的那張招式卡：自己的從下方升起；對手的先蓋著再翻開 -->
      <p v-if="lastMove" :key="`${cardKey}-${cardBack}`" class="pk-roll__move" :class="[lastRoll.player === you ? 'pk-roll__move--mine' : 'pk-roll__move--foe', { 'pk-roll__move--back': cardBack }]">
        <span class="pk-side__who">{{ who(lastRoll.player) }}</span>
        <strong v-if="cardBack" class="pk-roll__hidden">？</strong>
        <template v-else>
          <EnergyPip v-if="lastMove.type" :type="lastMove.type" size="sm" />
          <strong>{{ text.moveLabel(lastMove) }}</strong>
          <span v-if="lastMove.damage != null" class="pk-roll__dmg">{{ t('plakoro.damage') }} {{ lastMove.damage }}</span>
        </template>
      </p>
      <!-- 左欄：能量的需求與擲出的結果；右欄：角色骰擲出的面，以及每一組面會觸發的追加效果 -->
      <div class="pk-roll__cols">
        <div class="pk-roll__col">
          <!-- 能量檢定：招式需要的能量是一排空格，骰子一顆一顆停下來，擲出的能量就填進去 -->
          <div v-if="lastMove?.cost.length && !cardBack" class="pk-roll__row pk-roll__row--slots">
            <span class="pk-roll__label">{{ t('plakoro.board.need') }}</span>
            <span class="pk-slots">
              <span v-for="(slot, i) in slots" :key="`${i}-${slot.filled ? 1 : 0}`" class="pk-slot" :class="{ 'pk-slot--filled': slot.filled, 'pk-slot--missing': !slot.filled && lastRoll.success === false }">
                <EnergyPip :type="slot.filled || slot.type" :size="staging ? 'lg' : undefined" />
              </span>
              <!-- 結果的章直接蓋在能量格上面 -->
              <span v-if="lastRoll.success !== null && !rolling.energy.length" class="pk-stamp" :class="lastRoll.success ? 'pk-stamp--ok' : 'pk-stamp--ng'">
                {{ lastRoll.success ? t('plakoro.board.energyOk') : slotsMissing ? t('plakoro.board.energyShort', { n: slotsMissing }) : t('plakoro.board.energyNg') }}
              </span>
            </span>
          </div>
          <p v-if="showEnergyRow && !cardBack" class="pk-roll__row pk-roll__row--rolled">
            <span class="pk-roll__label">{{ lastMove ? '' : who(lastRoll.player) + ' · ' }}{{ t('plakoro.board.rolled') }}</span>
            <span class="pk-roll__dice">
              <span v-for="(face, i) in lastRoll.energy" :key="i" class="pk-roll__die" :class="rolling.energy.includes(i) ? 'pk-roll__die--rolling' : { 'pk-roll__die--ok': lastRoll.success, 'pk-roll__die--ng': lastRoll.success === false, 'pk-roll__die--landed': lastRoll.success === null }">
                <EnergyFace :energies="face" :size="staging ? 'lg' : undefined" />
              </span>
              <span v-if="!lastRoll.energy.length" class="pk-roll__none">—</span>
            </span>
          </p>
          <!-- 能量已經夠了，原本可以多擲的骰子就不擲 -->
          <p v-if="lastRoll.extraSkipped && !rolling.energy.length" class="pk-roll__skip">{{ t('plakoro.board.extraSkipped', { n: lastRoll.extraSkipped }) }}</p>
          <p v-if="lastRoll.evolution !== null" class="pk-roll__row">
          <span class="pk-roll__label">{{ t('plakoro.board.evoDie') }}</span>
          <span class="pk-roll__dice">
            <!-- 官方的進化圖案；沒擲出時是空白面 -->
            <span class="pk-roll__char pk-roll__evo" :class="rolling.evo ? 'pk-roll__char--rolling' : { 'pk-roll__char--hit': lastRoll.evolution, 'pk-roll__char--landed': true }">
              <img v-if="rolling.evo ? evoFace : lastRoll.evolution" :src="evolutionIcon" alt="" width="28" height="28">
              <span v-else class="pk-roll__blank" />
            </span>
            <span v-if="!rolling.evo" class="pk-roll__evo-text" :class="{ 'pk-roll__evo-text--ok': lastRoll.evolution }">{{ lastRoll.evolution ? t('plakoro.board.evoOk') : t('plakoro.board.evoNg') }}</span>
          </span>
          </p>
          <p v-if="lastMove?.baseEffects.length" class="pk-roll__fx">
            <span class="pk-roll__label">{{ t('plakoro.baseEffect') }}</span>
            <RichText :text="text.effectsText(lastMove.baseEffects)" />
          </p>
        </div>
        <div v-if="lastMove?.dice.length || lastRoll.chars.length" class="pk-roll__col">
          <p class="pk-roll__row">
            <span class="pk-roll__label">{{ t('plakoro.board.charDie') }}</span>
            <span class="pk-roll__dice">
              <span v-for="(c, i) in lastRoll.chars" :key="i" class="pk-roll__char" :class="rolling.char && i === lastRoll.chars.length - 1 ? 'pk-roll__char--rolling' : { 'pk-roll__char--hit': c.hit, 'pk-roll__char--landed': true }"><FaceIcon :face="c.face" /></span>
            </span>
            <span v-if="!lastRoll.chars.length" class="pk-roll__none">—</span>
          </p>
          <!-- 這一招要對手擲的角色骰：擲幾次就顯示幾顆，命中的標出來，旁邊是因此追加的傷害 -->
          <p v-if="lastRoll.foeChars.length" class="pk-roll__row pk-roll__row--foe">
            <span class="pk-roll__label">{{ t('plakoro.board.foeCharDie', { who: who(1 - lastRoll.player) }) }}</span>
            <span class="pk-roll__dice">
              <span v-for="(c, i) in lastRoll.foeChars" :key="i" class="pk-roll__char" :class="c.rolling ? 'pk-roll__char--rolling' : { 'pk-roll__char--hit': c.hit, 'pk-roll__char--landed': true }"><FaceIcon :face="c.face" /></span>
            </span>
            <strong v-if="foeCharBonus" class="pk-roll__bonus">{{ t('plakoro.fx.damage', { n: foeCharBonus }) }}</strong>
          </p>
          <ul v-if="lastMove?.dice.length" class="pk-roll__groups">
            <li v-for="(g, i) in lastMove.dice" :key="i" class="pk-roll__group" :class="{ 'pk-roll__group--hit': groupHit(g), 'pk-roll__group--live': groupLive(g) }">
              <span class="pk-roll__faces"><FaceIcon v-for="(face, j) in g.faces" :key="j" :face="face" size="sm" /></span>
              <span class="pk-roll__fxtext"><RichText :text="text.effectsText(g.effects)" /></span>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- 自己的招式：判定演出中先收起來，把位置讓給上面的舞台 -->
    <div v-show="!staging" class="pk-my-moves" :class="{ 'pk-my-moves--over': finished }">
      <!-- 分出勝負：結果與「再打一場」蓋在招式上面 -->
      <Transition name="pk-over">
        <div v-if="finished" class="pk-over" :class="shown.winner === you ? 'pk-over--win' : 'pk-over--lose'">
          <p class="pk-over__text" aria-hidden="true">{{ banner }}</p>
          <div class="pk-end">
            <PkButton variant="primary" :disabled="againDisabled" @click="$emit('again')">{{ againLabel || t('plakoro.board.again') }}</PkButton>
            <PkButton v-if="!online" @click="$emit('edit')">{{ t('plakoro.board.edit') }}</PkButton>
          </div>
        </div>
      </Transition>
      <h2 class="pk-my-moves__title">{{ t('plakoro.board.chooseMove') }}</h2>
      <p v-if="error" class="pk-error" role="alert">{{ error }}</p>
      <div v-if="canChooseDice" class="pk-dice-choice" role="group" :aria-label="t('plakoro.board.diceChoice')">
        <!-- 平常只有一行：這回合擲幾顆、由誰挑。要自己選才展開三顆骰子 -->
        <div class="pk-dice-choice__head">
          <p class="pk-dice-choice__desc">
            <strong>{{ t('plakoro.board.diceThisTurn', { n: diceCount }) }}</strong>
            <span v-if="diceIdentical">{{ t('plakoro.board.diceSame') }}</span>
            <span v-else-if="!diceCounts">{{ t('plakoro.board.diceAutoNote') }}</span>
            <span v-else>{{ t('plakoro.board.diceFewer', { n: diceCount }) }}</span>
          </p>
          <template v-if="!diceIdentical">
            <PkButton v-if="!diceCounts" size="sm" @click="startManualDice">{{ t('plakoro.board.diceManual') }}</PkButton>
            <PkButton v-else size="sm" variant="ghost" @click="diceCounts = null">{{ t('plakoro.board.diceAuto') }}</PkButton>
          </template>
        </div>
        <template v-if="diceCounts && !diceIdentical">
          <div class="pk-dice-choice__row">
            <button
              v-for="(faces, i) in myDice"
              :key="i"
              type="button"
              class="pk-pick pk-pick--die"
              :class="{ 'pk-pick--on': diceCounts[i] > 0, 'pk-pick--off': diceCounts[i] === 0 }"
              :aria-pressed="diceCounts[i] > minPerDie"
              :aria-label="`${t('plakoro.board.dieN', { n: i + 1 })}${t('site.labelSep')}${diceCounts[i] ? t('plakoro.board.dieTimes', { n: diceCounts[i] }) : t('plakoro.board.dieSkip')}`"
              @click="cycleDie(i)"
            >
              <span class="pk-pick__label">
                {{ t('plakoro.board.dieN', { n: i + 1 }) }}
                <span class="pk-pick__state">{{ diceCounts[i] ? t('plakoro.board.dieTimes', { n: diceCounts[i] }) : t('plakoro.board.dieSkip') }}</span>
              </span>
              <span class="pk-pick__faces"><EnergyFace v-for="(face, f) in faces" :key="f" :energies="face" size="sm" /></span>
            </button>
          </div>
          <p class="pk-dice-choice__state" role="status">
            <span :class="{ 'pk-dice-choice__warn': diceMissing !== 0 }">{{ t('plakoro.board.dicePicked', { n: dicePicked, total: diceCount }) }}</span>
            <span v-if="diceMissing > 0" class="pk-dice-choice__warn">{{ t('plakoro.board.diceNeed', { n: diceMissing }) }}</span>
            <span v-else-if="diceMissing < 0" class="pk-dice-choice__warn">{{ t('plakoro.board.diceOver', { n: -diceMissing }) }}</span>
          </p>
        </template>
      </div>
      <div class="pk-my-moves__grid">
        <PlakoroMoveCard
          v-for="m in mine.moves"
          :key="m.id"
          :move="m"
          selectable
          :disabled="!legal.has(m.id) || diceBlocked"
          :note="moveNote(m.id)"
          :energy-rate="rates[m.id] ?? null"
          @select="useMove"
        />
      </div>
    </div>

    <!-- 最下面一列：最近一筆對戰紀錄（點開看全部）、對手的招式（點開看） -->
    <div class="pk-foot">
      <button type="button" class="pk-foot__log" aria-haspopup="dialog" @click="logOpen = true">
        <span class="pk-foot__label">{{ t('plakoro.board.log') }}</span>
        <span class="pk-foot__latest" :class="latestLog?.tone ? `pk-log__item--${latestLog.tone}` : ''">{{ latestLog ? latestLog.message : t('plakoro.board.logEmpty') }}</span>
        <span class="pk-foot__more" aria-hidden="true">▸</span>
      </button>
      <!-- 雙方的招式卡本來就是公開的 -->
      <PkButton class="pk-foot__foe" aria-haspopup="dialog" @click="foeMovesOpen = true">{{ t('plakoro.board.opponentMoves') }}</PkButton>
      <!-- 和電腦對戰可以中途結束（好友對戰用上方的「認輸」）；要不要結束由外面確認 -->
      <button v-if="!online && !finished" type="button" class="pk-foot__sound pk-foot__quit" :aria-label="t('plakoro.board.quit')" :title="t('plakoro.board.quit')" @click="$emit('quit')">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" />
        </svg>
      </button>
      <!-- 音效與震動：預設關閉 -->
      <button type="button" class="pk-foot__sound" :aria-pressed="soundOn" :aria-label="t('plakoro.board.sound')" :title="t('plakoro.board.sound')" @click="soundOn = !soundOn">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 5 6 9H3v6h3l5 4z" />
          <template v-if="soundOn"><path d="M15.5 8.500a5 5 0 0 1 0 7" /><path d="M18.500 5.500a9 9 0 0 1 0 13" /></template>
          <template v-else><path d="m16 9 5 6" /><path d="m21 9-5 6" /></template>
        </svg>
      </button>
    </div>

    <PkModal :open="logOpen" :title="t('plakoro.board.log')" @close="logOpen = false">
      <ol ref="logEl" class="pk-log__list" tabindex="0">
        <li v-if="!log.length" class="pk-log__empty">{{ t('plakoro.board.logEmpty') }}</li>
        <li v-for="l in log" :key="l.id" class="pk-log__item" :class="l.tone ? `pk-log__item--${l.tone}` : ''">{{ l.message }}</li>
      </ol>
    </PkModal>

    <PkModal :open="foeMovesOpen" :title="`${t('plakoro.board.opponentMoves')}${t('site.labelSep')}${text.pokemonLabel(theirs.data.pokemonId)}`" @close="foeMovesOpen = false">
      <div class="pk-lock__grid">
        <PlakoroMoveCard v-for="m in theirs.moves" :key="m.id" :move="m" compact />
      </div>
    </PkModal>

    <!-- 回合中途要自己決定的事都用懸浮視窗問（一定要回答，不能關掉） -->
    <PkModal :open="deciding('rerollChar')" :title="t('plakoro.board.rerollTitle')" persistent>
      <div v-if="deciding('rerollChar')" class="pk-extra">
        <p v-if="lastMove" class="pk-extra__need">
          <EnergyPip v-if="lastMove.type" :type="lastMove.type" size="sm" />
          <strong>{{ text.moveLabel(lastMove) }}</strong>
          <span class="pk-roll__label">{{ t('plakoro.board.charDie') }}</span>
          <span class="pk-roll__char" :class="{ 'pk-roll__char--hit': groupHitFace(rerollFace) }"><FaceIcon :face="rerollFace" /></span>
        </p>
        <p class="pk-decide__desc">{{ t('plakoro.board.rerollDesc', { face: text.faceLabel(rerollFace), n: decision.left }) }}</p>
        <!-- 這一招每一組面會觸發什麼，決定要不要重擲時用得到 -->
        <ul v-if="lastMove?.dice.length" class="pk-roll__groups pk-extra__groups">
          <li v-for="(g, i) in lastMove.dice" :key="i" class="pk-roll__group" :class="{ 'pk-roll__group--hit': g.faces.includes(rerollFace) }">
            <span class="pk-roll__faces"><FaceIcon v-for="(face, j) in g.faces" :key="j" :face="face" size="sm" /></span>
            <span class="pk-roll__fxtext"><RichText :text="text.effectsText(g.effects)" /></span>
          </li>
        </ul>
        <div class="pk-decide__actions">
          <PkButton variant="primary" @click="act({ type: 'reroll' })">{{ t('plakoro.board.rerollYes') }}</PkButton>
          <PkButton @click="act({ type: 'keepRoll' })">{{ t('plakoro.board.rerollNo') }}</PkButton>
        </div>
      </div>
    </PkModal>

    <PkModal :open="deciding('rerollEnergy')" :title="t('plakoro.board.rerollEnergyTitle')" persistent>
      <div v-if="deciding('rerollEnergy')" class="pk-extra">
        <p v-if="lastMove" class="pk-extra__need">
          <span class="pk-side__who">{{ who(foe) }}</span>
          <EnergyPip v-if="lastMove.type" :type="lastMove.type" size="sm" />
          <strong>{{ text.moveLabel(lastMove) }}</strong>
          <span class="pk-roll__label">{{ t('plakoro.board.need') }}</span>
          <span class="pk-roll__dice"><EnergyPip v-for="(c, i) in lastMove.cost" :key="i" :type="c" size="sm" /></span>
        </p>
        <p class="pk-decide__desc">{{ t('plakoro.board.rerollEnergyDesc', { n: decision.count }) }}</p>
        <div class="pk-decide__dice">
          <button
            v-for="(r, i) in stage.rolls"
            :key="i"
            type="button"
            class="pk-pick"
            :class="{ 'pk-pick--on': energyPicks.includes(i) }"
            :aria-pressed="energyPicks.includes(i)"
            :aria-label="`${t('plakoro.board.dieN', { n: i + 1 })}${t('site.labelSep')}${text.energiesLabel(r.energies)}`"
            @click="toggleEnergyPick(i)"
          >
            <EnergyFace :energies="r.energies" />
          </button>
        </div>
        <PkButton variant="primary" :disabled="energyPicks.length !== decision.count" @click="confirmEnergyPicks">{{ t('plakoro.board.confirm') }}</PkButton>
      </div>
    </PkModal>

    <!-- 多擲：第一次擲完後，用懸浮視窗選要重擲的能量骰（一定要選，不能關掉） -->
    <PkModal :open="deciding('extraEnergy')" :title="decision?.kind === 'extraEnergy' ? t('plakoro.board.extraTitle', { n: decision.count }) : ''" persistent>
      <template v-if="deciding('extraEnergy')">
        <div class="pk-extra">
          <!-- 這一招需要的能量，以及第一次擲完填到哪裡 -->
          <p v-if="lastMove" class="pk-extra__need">
            <EnergyPip v-if="lastMove.type" :type="lastMove.type" size="sm" />
            <strong>{{ text.moveLabel(lastMove) }}</strong>
            <span class="pk-roll__label">{{ t('plakoro.board.need') }}</span>
            <span class="pk-slots">
              <span v-for="(slot, i) in slots" :key="i" class="pk-slot" :class="{ 'pk-slot--filled': slot.filled }"><EnergyPip :type="slot.filled || slot.type" size="sm" /></span>
            </span>
          </p>
      <p class="pk-decide__desc">{{ t('plakoro.board.extraDesc') }}</p>
      <div class="pk-decide__dice">
        <button
          v-for="(faces, i) in myDice"
          :key="i"
          type="button"
          class="pk-pick pk-pick--die"
          :class="{ 'pk-pick--on': extraPicks.includes(i) }"
          :aria-pressed="extraPicks.includes(i)"
          :aria-label="`${t('plakoro.board.dieN', { n: i + 1 })}${firstRollOf(i) ? `${t('site.labelSep')}${text.energiesLabel(firstRollOf(i))}` : ''}`"
          @click="toggleExtraPick(i)"
        >
          <span class="pk-pick__label">
            {{ t('plakoro.board.dieN', { n: i + 1 }) }}
            <span v-if="firstRollOf(i)" class="pk-pick__rolled"><EnergyFace :energies="firstRollOf(i)" size="sm" /></span>
          </span>
          <span class="pk-pick__faces"><EnergyFace v-for="(face, f) in faces" :key="f" :energies="face" size="sm" /></span>
        </button>
      </div>
      <PkButton variant="primary" :disabled="extraPicks.length !== decision.count" @click="confirmExtraPicks">{{ t('plakoro.board.extraConfirm', { n: extraPicks.length, total: decision.count }) }}</PkButton>
        </div>
      </template>
    </PkModal>

    <PkModal :open="deciding('pickOpponentMove')" :title="t('plakoro.board.pickTitle')" persistent>
      <p class="pk-lock__desc">{{ t('plakoro.board.pickDesc') }}</p>
      <div class="pk-lock__grid">
        <PlakoroMoveCard v-for="m in foeLegalMoves" :key="m.id" :move="m" selectable compact @select="pickOpponentMove" />
      </div>
    </PkModal>

    <PkModal :open="deciding('swapChips')" :title="t('plakoro.board.swapTitle')" persistent>
      <p class="pk-lock__desc">{{ t('plakoro.board.swapDesc') }}</p>
      <div class="pk-swap">
        <div class="pk-swap__dice" role="radiogroup" :aria-label="t('plakoro.board.swapPick')">
          <button
            v-for="(_, i) in shown.players[you].dice"
            :key="i"
            type="button"
            role="radio"
            class="pk-pick"
            :class="{ 'pk-pick--on': swap.die === i }"
            :aria-checked="swap.die === i"
            @click="loadSwapDie(i)"
          >
            {{ t('plakoro.board.dieN', { n: i + 1 }) }}
          </button>
        </div>
        <div class="pk-swap__chips">
          <label v-for="i in [0, 1]" :key="'s' + i" class="pk-swap__chip">
            <span>{{ t('plakoro.single') }} {{ i + 1 }}</span>
            <select v-model="swap.single[i]">
              <option v-for="type in ENERGY_TYPES" :key="type" :value="type">{{ text.typeLabel(type) }}</option>
            </select>
          </label>
          <!-- 雙能量晶片整片換，而且只能是實際出過的組合 -->
          <label v-for="i in [0, 1]" :key="'d' + i" class="pk-swap__chip">
            <span>{{ t('plakoro.double') }} {{ i + 1 }}</span>
            <select :value="doubleChipKey(swap.double[i])" @change="swap.double[i] = [...DOUBLE_CHIPS.find((c) => c.key === $event.target.value).pair]">
              <option v-for="chip in swapDoubleOptions(swap.double[i])" :key="chip.key" :value="chip.key">{{ chip.pair.map(text.typeLabel).join(' + ') }}</option>
            </select>
          </label>
        </div>
        <div class="pk-decide__actions">
          <PkButton variant="primary" @click="applySwap">{{ t('plakoro.board.swapApply') }}</PkButton>
          <PkButton @click="skipSwap">{{ t('plakoro.board.swapSkip') }}</PkButton>
        </div>
      </div>
    </PkModal>

    <PkModal :open="choosingLock" :title="t('plakoro.board.lockTitle')" persistent>
      <p class="pk-lock__desc">{{ t('plakoro.board.lockDesc') }}</p>
      <div class="pk-lock__grid">
        <PlakoroMoveCard v-for="m in theirs.moves" :key="m.id" :move="m" selectable compact @select="lockMove" />
      </div>
    </PkModal>
  </div>
</template>

<style scoped>
.pk-board { display: flex; flex-direction: column; gap: 10px; }
/* 固定在一個螢幕裡：上方記分板與擲骰結果、下方那一列都不動，放不下時只有招式區自己捲 */
.pk-board--fixed { min-height: 0; overflow: hidden; }
.pk-board--fixed .pk-hud { flex: none; max-height: 62%; overflow-y: auto; overscroll-behavior: contain; }
.pk-board--fixed .pk-my-moves { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; container: moves / size; }
/* 四張招式卡把招式區的高度分完，字級跟著可用的高度放大（cqh 是招式區高度的 1%），空間多就不留白、字也不擠 */
.pk-board--fixed .pk-my-moves__grid { flex: 1 0 auto; grid-auto-rows: 1fr; max-height: 460px; }
.pk-board--fixed .pk-my-moves__grid :deep(.pk-move) { gap: clamp(6px, 1.6cqh, 12px); }
.pk-board--fixed .pk-my-moves__grid :deep(.pk-move__name) { font-size: clamp(1rem, 4cqh, 1.2rem); }
.pk-board--fixed .pk-my-moves__grid :deep(.pk-move__damage) { font-size: clamp(1.15rem, 5cqh, 1.6rem); }
.pk-board--fixed .pk-my-moves__grid :deep(.pk-move__rate) { font-size: clamp(0.78rem, 3cqh, 0.9rem); }
.pk-board--fixed .pk-my-moves__grid :deep(.pk-move__line) { font-size: clamp(0.82rem, 3.4cqh, 0.98rem); }
.pk-board--fixed .pk-foot { flex: none; }
/* 上一招的摘要不能被壓扁蓋到招式卡上：固定高度上限，太長就自己捲 */
.pk-board--fixed .pk-roll { flex: none; max-height: 36%; overflow-y: auto; overscroll-behavior: contain; }
.pk-board--fixed .pk-roll--stage { flex: 1; max-height: none; }
/* 手機：一個螢幕要同時放得下記分板、擲骰結果和四張招式卡，所以全部排緊一點——
   擲骰結果的兩欄並排、招式卡兩張一排、字級與留白縮小 */
@media (max-width: 520px) {
  .pk-board--fixed { gap: 6px; }
  .pk-board--fixed .pk-hud { gap: 6px; max-height: 56%; }
  .pk-board--fixed .pk-side__info { padding: 6px 8px; }
  .pk-board--fixed .pk-center { gap: 4px; padding: 6px 8px; }
  .pk-board--fixed .pk-banner { font-size: var(--fs-md); }
  .pk-board--fixed .pk-banner__dice { font-size: var(--fs-sm); }
  .pk-board--fixed .pk-roll { gap: 4px; padding: 6px 8px; }
  /* 判定結束後留在畫面上的摘要只留結果（招式、能量格、擲出的骰子、角色骰的面）；
     每一面的效果說明在舞台上演過了，要回頭看可以開對戰記錄或招式卡 */
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) { max-height: 30%; }
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-roll__groups,
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-roll__fx,
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-roll__row--rolled:not(:first-child) { display: none; }
  /* 摘要排成兩行：招式一行，能量格與角色骰一行，不再各自一個框 */
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-roll__cols { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 12px; }
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-roll__col { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 0; background: none; border: 0; }
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-slot { padding: 1px; }
  .pk-board--fixed .pk-roll:not(.pk-roll--stage) .pk-stamp { font-size: var(--fs-xs); }
  /* 記分板也排緊：圖片小一點，HP 數字與弱點同一行 */
  .pk-board--fixed .pk-side__img { width: 30px; height: 30px; }
  .pk-board--fixed .pk-side__info { gap: 6px; }
  .pk-board--fixed .pk-side__body { gap: 2px; }
  .pk-board--fixed .pk-side__name { font-size: var(--fs-sm); }
  .pk-board--fixed .pk-side__stats { gap: 2px 6px; font-size: var(--fs-xs); }
  .pk-board--fixed .pk-side__hp { font-size: var(--fs-md); }
  .pk-board--fixed .pk-side__max { font-size: var(--fs-xs); }
  .pk-board--fixed .pk-roll--stage { gap: 10px; padding: 12px 8px; }
  .pk-board--fixed .pk-roll--stage .pk-roll__move { font-size: var(--fs-lg); padding: 10px 14px; }
  .pk-board--fixed .pk-roll--stage .pk-roll__cols { grid-auto-flow: row; grid-auto-columns: auto; grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .pk-board--fixed .pk-arena__img { width: 68px; height: 68px; border-radius: 14px; }
  .pk-board--fixed .pk-roll--stage .pk-roll__col { gap: 8px; padding: 10px; }
  .pk-board--fixed .pk-roll--stage .pk-roll__group, .pk-board--fixed .pk-roll--stage .pk-roll__fx { font-size: var(--fs-sm); }
  .pk-board--fixed .pk-roll__move { font-size: var(--fs-md); }
  .pk-board--fixed .pk-roll__cols { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
  .pk-board--fixed .pk-roll__col { gap: 4px; padding: 6px; }
  .pk-board--fixed .pk-roll__row { flex-wrap: wrap; gap: 2px 4px; min-height: 0; }
  .pk-board--fixed .pk-roll__row > .pk-roll__label { min-width: 0; }
  .pk-board--fixed .pk-roll__dice { gap: 3px; }
  .pk-board--fixed .pk-roll__die { padding: 2px; }
  .pk-board--fixed .pk-roll__char { padding: 2px 6px; }
  .pk-board--fixed .pk-roll__group { gap: 4px; padding: 2px 4px; font-size: var(--fs-xs); line-height: 1.4; }
  .pk-board--fixed .pk-roll__fx { font-size: var(--fs-xs); line-height: 1.4; }
  .pk-board--fixed .pk-my-moves__title { margin-bottom: 4px; font-size: var(--fs-sm); }
  .pk-board--fixed .pk-dice-choice { margin-bottom: 6px; padding: 6px 8px; }
  .pk-board--fixed .pk-my-moves__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move) { gap: clamp(3px, 1.2cqh, 8px); padding: 8px; }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move__head) { gap: 4px; }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move__name) { font-size: clamp(0.88rem, 3.6cqh, 1rem); }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move__damage) { font-size: clamp(1rem, 4.2cqh, 1.25rem); }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move__label) { margin-right: 2px; }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move__rate) { flex-basis: 100%; margin-left: 0; font-size: clamp(0.7rem, 2.9cqh, 0.8rem); }
  .pk-board--fixed .pk-my-moves__grid :deep(.pk-move__line) { font-size: clamp(0.72rem, 3.1cqh, 0.85rem); line-height: 1.4; }
  .pk-board--fixed .pk-foot__log { padding: 4px 10px; }
  /* 底部一列有三個按鈕，「對戰記錄」的小標收起來，把寬度留給最近一筆的內容 */
  .pk-board--fixed .pk-foot { gap: 6px; }
  .pk-board--fixed .pk-foot__label { display: none; }
  .pk-board--fixed .pk-foot :deep(.pk-btn) { padding: 0 12px; font-size: var(--fs-md); }
}

.pk-turn {
  position: absolute; inset: -1px; z-index: 3; display: flex; align-items: center; justify-content: center;
  font-size: clamp(1.15rem, 5vw, 1.5rem); font-weight: 800; letter-spacing: 0.04em; white-space: nowrap;
  color: var(--on-accent); background: var(--accent-strong); border-radius: var(--radius); pointer-events: none;
}
.pk-turn-enter-active { transition: opacity 0.2s ease-out, transform 0.25s ease-out; }
.pk-turn-leave-active { transition: opacity 0.35s ease-in; }
.pk-turn-enter-from { opacity: 0; transform: scale(1.08); }
.pk-turn-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .pk-turn-enter-active, .pk-turn-leave-active { transition: none; } }
.pk-hud { display: flex; flex-direction: column; gap: 8px; }
.pk-score { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }

.pk-side__info {
  display: flex; align-items: center; gap: 10px; min-width: 0; padding: 8px 10px;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm);
  transition: border-color 0.2s, background 0.2s;
}
.pk-side__info--mine { border-color: var(--side-ally-solid); }
.pk-side__info--hit { border-color: var(--danger); background: rgba(255, 107, 107, 0.12); }
.pk-side__info--heal { border-color: var(--success); background: rgba(74, 222, 128, 0.1); }
.pk-side__img { width: 44px; height: 44px; object-fit: contain; flex: none; background: #fff; border-radius: 10px; }
.pk-side__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.pk-side__name { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 5px; min-width: 0; font-size: var(--fs-md); font-weight: 700; line-height: 1.3; }
.pk-side__mon { min-width: 0; overflow-wrap: anywhere; }
.pk-side__who { flex: none; padding: 0 7px; font-size: var(--fs-xs); color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.pk-side__stats { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; font-size: var(--fs-xs); color: var(--text-secondary); }
.pk-side__hp { font-size: var(--fs-base); font-weight: 800; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.pk-side__max { font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); }
.pk-side__weak { display: inline-flex; align-items: center; gap: 4px; }
.pk-chip { padding: 0 7px; font-size: var(--fs-xs); font-weight: 700; color: var(--info); border: 1px solid currentColor; border-radius: 999px; }
@media (max-width: 420px) {
  .pk-side__img { width: 36px; height: 36px; }
  .pk-side__info { gap: 8px; padding: 8px; }
}

.pk-side__info { position: relative; }
.pk-side__img--shake { animation: pk-shake 0.4s ease-in-out; }
/* 擊倒：倒下、褪色 */
.pk-side__img--ko { filter: grayscale(1); opacity: 0.55; transform: rotate(80deg) translateX(6px); transition: transform 0.5s ease-in, filter 0.5s, opacity 0.5s; }
@keyframes pk-shake {
  0%, 100% { transform: none; }
  20% { transform: translateX(-6px) rotate(-8deg); }
  45% { transform: translateX(6px) rotate(8deg); }
  70% { transform: translateX(-4px) rotate(-4deg); }
}
.pk-float {
  position: absolute; right: 10px; top: 2px; z-index: 2; display: flex; flex-direction: column; align-items: flex-end; pointer-events: none;
  font-size: var(--fs-title); font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; color: var(--danger);
  text-shadow: 0 0 6px var(--bg-card), 0 0 2px var(--bg-card); animation: pk-float 1.1s ease-out both;
}
.pk-float small { margin-top: 2px; padding: 1px 6px; font-size: var(--fs-xs); color: var(--on-accent); background: var(--danger); border-radius: 999px; text-shadow: none; }
.pk-float--weak { font-size: 2.1rem; }
.pk-float--heal { color: var(--success); }
@keyframes pk-float {
  0% { transform: translateY(14px) scale(1.7); opacity: 0; }
  18% { transform: translateY(0) scale(1); opacity: 1; }
  75% { transform: translateY(-4px); opacity: 1; }
  100% { transform: translateY(-16px); opacity: 0; }
}

.pk-hp { position: relative; height: 8px; overflow: hidden; background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.pk-hp__bar { position: relative; height: 100%; background: var(--success); border-radius: 999px; transition: width 0.25s ease; }
.pk-hp__ghost { position: absolute; inset: 0 auto 0 0; background: var(--danger); opacity: 0.55; border-radius: 999px; transition: width 0.5s ease 0.45s; }
.pk-hp__bar--mid { background: var(--warning); }
.pk-hp__bar--low { background: var(--danger); }

.pk-foot { display: flex; gap: 8px; }
.pk-foot__log {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 6px 12px; text-align: left;
  font: inherit; color: var(--text-primary); background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
.pk-foot__log:hover { background: var(--bg-card-hover); }
.pk-foot__log:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-foot__label { flex: none; font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); }
.pk-foot__latest { flex: 1; min-width: 0; padding-left: 0; font-size: var(--fs-md); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pk-foot__more { flex: none; color: var(--text-muted); }
.pk-foot__foe { flex: none; }
.pk-foot__sound {
  flex: none; display: inline-flex; align-items: center; justify-content: center; width: 44px; min-height: 44px; padding: 0;
  color: var(--text-muted); background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
.pk-foot__sound[aria-pressed="true"] { color: var(--accent-text); border-color: var(--accent); background: var(--accent-soft); }
.pk-foot__sound:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

/* 分出勝負的遮罩：蓋住整個招式區，底下的招式隱約看得到 */
.pk-my-moves { position: relative; }
.pk-board--fixed .pk-my-moves--over { overflow: hidden; }
.pk-over {
  position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
  min-height: 150px; padding: 16px; text-align: center; border-radius: var(--radius);
  background: color-mix(in srgb, var(--bg-primary) 82%, transparent); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
}
.pk-my-moves--over { min-height: 170px; }
.pk-over__text { font-size: clamp(2.2rem, 11vw, 3.4rem); font-weight: 800; line-height: 1.1; letter-spacing: 0.04em; }
.pk-over--win .pk-over__text { color: var(--success); }
.pk-over--lose .pk-over__text { color: var(--danger); }
.pk-over-enter-active { transition: opacity 0.25s ease; }
.pk-over-enter-active .pk-over__text { animation: pk-over-pop 0.35s ease-out both; }
.pk-over-enter-from { opacity: 0; }
@keyframes pk-over-pop {
  from { transform: scale(1.5); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) { .pk-over-enter-active, .pk-over-enter-active .pk-over__text { transition: none; animation: none; } }
/* 本檔的 .pk-center 樣式比全站的 .sr-only 優先，所以收起來時要再寫一次 */
.pk-center.sr-only { position: absolute; padding: 0; border: 0; }
.pk-center { position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 10px 12px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); }
.pk-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 10px; font-size: var(--fs-base); font-weight: 800; text-align: center; }
.pk-banner--end { font-size: var(--fs-2xl); color: var(--accent-text); }
/* 贏是綠色，輸是紅色，一眼分得出來 */
.pk-banner--win { color: var(--success); }
.pk-banner--lose { color: var(--danger); }
.pk-roll__row--foe { flex-wrap: wrap; }
.pk-roll__bonus { font-size: var(--fs-md); color: var(--success); font-variant-numeric: tabular-nums; }
.pk-roll__skip { font-size: var(--fs-sm); font-weight: 700; line-height: 1.4; color: var(--danger); }
.pk-roll--stage .pk-roll__skip { text-align: center; font-size: var(--fs-md); }
/* 接在「輪到你」後面同一行；太長（看過結果再重擲的說明）才會自己換行 */
.pk-banner__dice { font-size: var(--fs-md); font-weight: 600; color: var(--text-secondary); }
.pk-roll { display: flex; flex-direction: column; gap: 8px; width: 100%; padding: 10px 12px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); }
.pk-roll__move { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 6px; font-size: var(--fs-base); }
.pk-roll__row--slots { flex-wrap: wrap; }
/* 能量格：還沒填的是虛線框裡淡淡的圖示，填上之後變實線並彈一下 */
.pk-slots { position: relative; display: inline-flex; flex-wrap: wrap; gap: 4px; }
.pk-slot { display: inline-flex; padding: 2px; border: 1.5px dashed var(--border-light); border-radius: 8px; }
.pk-slot > * { opacity: 0.3; filter: grayscale(1); }
.pk-slot--filled { border-style: solid; border-color: var(--success); background: rgba(74, 222, 128, 0.12); animation: pk-land 0.28s ease-out; }
.pk-slot--filled > * { opacity: 1; filter: none; }
.pk-slot--missing { border-color: var(--danger); }
/* 章蓋在能量格正中央，斜斜的、底色半透明，底下填了哪幾格還看得到 */
.pk-stamp {
  position: absolute; left: 50%; top: 50%; z-index: 1; padding: 1px 8px; font-size: var(--fs-sm); font-weight: 800; white-space: nowrap; pointer-events: none;
  background: color-mix(in srgb, var(--bg-card) 78%, transparent); border: 2px solid currentColor; border-radius: 6px;
  transform: translate(-50%, -50%) rotate(-8deg); animation: pk-stamp 0.3s ease-out;
}
.pk-stamp--ok { color: var(--success); }
.pk-stamp--ng { color: var(--danger); }
@keyframes pk-stamp {
  0% { transform: translate(-50%, -50%) rotate(-8deg) scale(2.2); opacity: 0; }
  100% { transform: translate(-50%, -50%) rotate(-8deg) scale(1); opacity: 1; }
}

/* ── 判定舞台：出招後放大、佔掉招式區的位置，中間打一道光 ── */
.pk-roll--stage {
  flex: 1; min-height: 260px; overflow-y: auto; overscroll-behavior: contain; align-items: center; justify-content: center; gap: 14px; padding: 16px 12px;
  background: radial-gradient(ellipse at 50% 25%, color-mix(in srgb, var(--accent-strong) 26%, transparent), transparent 70%), var(--bg-secondary);
  border-color: var(--accent);
}
.pk-board--fixed .pk-roll--stage { min-height: 0; }
.pk-roll--stage .pk-roll__move {
  gap: 6px 10px; padding: 12px 20px; font-size: var(--fs-xl); background: var(--bg-card); border: 2px solid var(--accent); border-radius: var(--radius);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
}
.pk-roll--stage .pk-roll__dmg { font-size: var(--fs-xl); }
.pk-roll--stage .pk-roll__move--mine { animation: pk-card-rise 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.2); }
.pk-roll--stage .pk-roll__move--foe { animation: pk-card-flip 0.35s ease-out; }
.pk-roll--stage .pk-roll__move--back { min-width: 9em; color: var(--text-muted); border-style: dashed; animation: pk-card-drop 0.25s ease-out; }
.pk-roll__hidden { font-size: var(--fs-2xl); }
.pk-roll--stage { justify-content: safe center; }
/* 舞台上直向空間多：能量和角色骰上下排，每一欄貼著內容的寬度置中，
   「需要」和「擲出」兩列從同一條線開始，能量格放不下時只在自己那一格裡換行 */
.pk-roll--stage .pk-roll__cols { grid-template-columns: minmax(0, 1fr); max-width: 420px; }
/* 能量那一欄是兩欄的格線（標籤、內容）：每一列的標籤對齊、內容從同一條線開始，整塊置中 */
.pk-roll--stage .pk-roll__col:first-child { display: grid; grid-template-columns: auto auto; justify-content: center; align-items: center; gap: 8px 10px; }
.pk-roll--stage .pk-roll__col:first-child > .pk-roll__row { display: contents; }
.pk-roll--stage .pk-roll__col:first-child > :not(.pk-roll__row) { grid-column: 1 / -1; text-align: center; }

/* 舞台上的雙方：自己在左、對手在右，出招的一方亮起來 */
.pk-arena { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 4px 14px; width: 100%; max-width: 420px; }
.pk-arena__mon { position: relative; grid-row: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; opacity: 0.6; transition: opacity 0.2s, transform 0.2s; }
.pk-arena__mon--mine { grid-column: 1; justify-self: end; }
.pk-arena__mon--foe { grid-column: 3; justify-self: start; }
.pk-arena__mon--active { opacity: 1; transform: scale(1.06); }
.pk-arena__img { width: 84px; height: 84px; object-fit: contain; background: #fff; border: 3px solid var(--border-light); border-radius: 18px; transition: border-color 0.2s, box-shadow 0.2s; }
.pk-arena__mon--mine .pk-arena__img { border-color: var(--side-ally-solid); }
.pk-arena__mon--active .pk-arena__img { box-shadow: 0 0 0 4px var(--accent-soft), 0 10px 26px rgba(0, 0, 0, 0.35); }
.pk-arena__name { max-width: 100%; font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); overflow-wrap: anywhere; text-align: center; }
.pk-arena__mon--hit { opacity: 1; }
.pk-arena__mon--hit .pk-arena__img { border-color: var(--danger); animation: pk-shake 0.4s ease-in-out; }
.pk-arena__mon--heal { opacity: 1; }
.pk-arena__mon--heal .pk-arena__img { border-color: var(--success); }
.pk-arena__mon--lunge.pk-arena__mon--mine .pk-arena__img { animation: pk-lunge-right 0.36s ease-out; }
.pk-arena__mon--lunge.pk-arena__mon--foe .pk-arena__img { animation: pk-lunge-left 0.36s ease-out; }
.pk-arena__mon--ko { opacity: 1; }
.pk-arena__mon--ko .pk-arena__img { filter: grayscale(1); opacity: 0.55; transform: rotate(80deg); transition: transform 0.5s ease-in, filter 0.5s, opacity 0.5s; }
.pk-arena__mon .pk-float { left: 0; right: 0; top: 14px; align-items: center; font-size: 2.2rem; }
.pk-arena__mon .pk-float--weak { font-size: 2.6rem; }
@keyframes pk-lunge-right {
  0%, 100% { transform: none; }
  40% { transform: translateX(34px) scale(1.08); }
}
@keyframes pk-lunge-left {
  0%, 100% { transform: none; }
  40% { transform: translateX(-34px) scale(1.08); }
}
/* 中間的箭頭：三個箭尖朝出招的方向依序亮起 */
.pk-arena__dir { grid-column: 2; grid-row: 1; display: inline-flex; gap: 2px; margin-bottom: 20px; }
.pk-arena__dir--foe { transform: scaleX(-1); }
.pk-arena__dir i { width: 10px; height: 10px; border-top: 3px solid var(--accent); border-right: 3px solid var(--accent); transform: rotate(45deg); opacity: 0.25; animation: pk-dir 0.9s linear infinite; }
.pk-arena__dir i:nth-child(2) { animation-delay: 0.15s; }
.pk-arena__dir i:nth-child(3) { animation-delay: 0.3s; }
@keyframes pk-dir {
  0%, 60%, 100% { opacity: 0.25; }
  30% { opacity: 1; }
}
.pk-roll--stage .pk-slots { gap: 8px; }
.pk-roll--stage .pk-slot { padding: 5px; border-width: 2px; border-radius: 12px; }
.pk-roll--stage .pk-stamp { padding: 3px 12px; font-size: var(--fs-base); }
.pk-roll--stage .pk-roll__row { justify-content: center; }
@keyframes pk-card-rise {
  0% { transform: translateY(60px) scale(0.8); opacity: 0; }
  100% { transform: none; opacity: 1; }
}
@keyframes pk-card-drop {
  0% { transform: translateY(-40px); opacity: 0; }
  100% { transform: none; opacity: 1; }
}
@keyframes pk-card-flip {
  0% { transform: rotateY(90deg) scale(1.08); }
  100% { transform: none; }
}
.pk-roll__dmg { margin-left: 6px; font-weight: 800; color: var(--accent-text); font-variant-numeric: tabular-nums; }
/* 左右兩欄並排；窄螢幕排不下時上下疊 */
.pk-roll__cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px 14px; width: 100%; }
.pk-roll__col { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-roll__row { display: flex; align-items: center; gap: 8px; min-height: 2rem; }
.pk-roll__row > .pk-roll__label { flex: none; min-width: 3.2em; }
.pk-roll__fx { font-size: var(--fs-sm); line-height: 1.5; color: var(--text-secondary); }
.pk-roll__fx .pk-roll__label { margin-right: 6px; }
.pk-roll__groups { display: flex; flex-direction: column; gap: 4px; list-style: none; }
.pk-roll__group { display: flex; align-items: flex-start; gap: 8px; padding: 4px 6px; font-size: var(--fs-sm); line-height: 1.5; color: var(--text-secondary); border: 1px solid transparent; border-radius: var(--radius-xs); }
.pk-roll__group--hit { color: var(--text-primary); background: rgba(74, 222, 128, 0.12); border-color: var(--success); animation: pk-land 0.3s ease-out; }
/* 角色骰轉到這一組的面時亮一下 */
.pk-roll__group--live { color: var(--text-primary); background: var(--accent-soft); border-color: var(--accent); }
.pk-roll--stage .pk-roll__char { padding: 6px 14px; }
.pk-roll--stage .pk-roll__char :deep(svg), .pk-roll--stage .pk-roll__char :deep(img) { width: 34px; height: 34px; }
.pk-roll__faces { flex: none; display: inline-flex; flex-wrap: wrap; max-width: 5.6em; row-gap: 2px; }
.pk-roll__fxtext { min-width: 0; }
.pk-roll__label { font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); }
.pk-roll__dice { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.pk-roll__die { display: inline-flex; gap: 2px; padding: 3px; border: 1px solid var(--border-light); border-radius: 8px; }
.pk-roll__die--ok { border-color: var(--success); }
.pk-roll__die--ng { border-color: var(--danger); }
.pk-roll__none { color: var(--text-muted); }
.pk-roll__char { padding: 3px 10px; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 8px; }
.pk-roll__char--hit { color: var(--success); border-color: currentColor; }
.pk-roll__evo { display: inline-flex; padding: 3px; }
.pk-roll__evo img { display: block; width: 28px; height: 28px; }
.pk-roll__blank { display: block; width: 28px; height: 28px; background: var(--bg-secondary); border-radius: 6px; }
.pk-roll__evo-text { font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary); }
.pk-roll__evo-text--ok { color: var(--success); }
/* 擲骰動畫：跑馬燈。骰子本身不動，骰面在格子裡由上往下一格一格捲過，停下來時彈一下 */
.pk-roll__die--rolling, .pk-roll__char--rolling { overflow: hidden; border-style: dashed; }
.pk-roll__die--rolling > *, .pk-roll__char--rolling > * { animation: pk-reel 0.17s linear infinite; }
.pk-roll__die--landed, .pk-roll__die--ok, .pk-roll__die--ng, .pk-roll__char--landed { animation: pk-land 0.28s ease-out; }
@keyframes pk-reel {
  0% { transform: translateY(-85%); opacity: 0.35; }
  50% { transform: translateY(0); opacity: 1; }
  100% { transform: translateY(85%); opacity: 0.35; }
}
@keyframes pk-land {
  0% { transform: scale(1.35); }
  60% { transform: scale(0.94); }
  100% { transform: scale(1); }
}
.pk-end { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }

.pk-my-moves__title { margin-bottom: 8px; font-size: var(--fs-base); color: var(--text-secondary); }

.pk-decide { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; padding: 12px; text-align: center; background: var(--accent-soft); border: 1px solid var(--accent); border-radius: var(--radius-sm); }
.pk-decide__title { font-weight: 800; }
.pk-decide__desc { font-size: var(--fs-md); color: var(--text-secondary); }
.pk-decide__actions, .pk-decide__dice { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.pk-pick {
  display: inline-flex; align-items: center; gap: 3px; min-height: 44px; padding: 6px 10px;
  font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-primary);
  background: var(--bg-card); border: 2px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer;
}
.pk-pick:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-pick--on { border-color: var(--accent); background: var(--accent-soft); }
.pk-pick--die { flex-direction: column; align-items: stretch; gap: 6px; min-width: 0; padding: 8px; text-align: left; }
.pk-pick--off { opacity: 0.55; border-style: dashed; }
.pk-pick__label { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 6px; font-size: var(--fs-sm); color: var(--text-secondary); white-space: nowrap; }
.pk-extra { display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
.pk-extra__need { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 8px; }
.pk-extra .pk-slot { animation: none; }
.pk-extra__groups { width: 100%; text-align: left; }
.pk-extra .pk-roll__group { animation: none; }
.pk-extra .pk-decide__dice { width: 100%; }
.pk-pick__rolled { display: inline-flex; padding: 1px; border: 1px solid var(--success); border-radius: 6px; }
.pk-pick__state { padding: 1px 8px; font-size: var(--fs-xs); font-weight: 800; color: var(--text-muted); border: 1px solid var(--border-light); border-radius: 999px; white-space: nowrap; }
.pk-pick--on .pk-pick__state { color: var(--on-accent); background: var(--accent-strong); border-color: transparent; }
/* 六個面固定排成 3×2，三顆骰子等寬並排，手機上也不會掉到第二行 */
.pk-pick__faces { display: grid; grid-template-columns: repeat(3, max-content); justify-content: start; gap: 3px; }

.pk-dice-choice { margin-bottom: 10px; padding: 10px 12px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-dice-choice__head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.pk-dice-choice__desc { display: flex; flex-wrap: wrap; gap: 2px 10px; min-width: 0; font-size: var(--fs-md); line-height: 1.5; color: var(--text-secondary); }
.pk-dice-choice__desc strong { color: var(--text-primary); }
.pk-dice-choice__head :deep(.pk-btn) { flex: none; }
.pk-dice-choice__row { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; margin-top: 10px; }
.pk-dice-choice__state { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 8px; font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.pk-dice-choice__warn { color: var(--warning); }

.pk-swap { display: flex; flex-direction: column; gap: 12px; }
.pk-swap__dice { display: flex; gap: 8px; }
.pk-swap__chips { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.pk-swap__chip { display: flex; flex-direction: column; gap: 3px; font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.pk-swap__chip select { height: 40px; padding: 0 8px; font: inherit; font-size: 16px; color: var(--text-primary); background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-xs); }
.pk-my-moves__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.pk-error { margin-bottom: 8px; font-size: var(--fs-md); color: var(--danger); }

.pk-log__list { max-height: min(60vh, 520px); overflow-y: auto; list-style: none; display: flex; flex-direction: column; gap: 3px; font-size: var(--fs-md); line-height: 1.6; }
.pk-log__list:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-log__empty { color: var(--text-muted); }
.pk-log__item { color: var(--text-secondary); padding-left: 12px; }
.pk-log__item--head { margin-top: 6px; padding-left: 0; font-weight: 700; color: var(--text-primary); }
.pk-log__item--good { color: var(--success); }
.pk-log__item--bad { color: var(--text-muted); }
.pk-log__item--damage { color: var(--danger); }

.pk-lock__desc { margin-bottom: 12px; font-size: var(--fs-md); color: var(--text-secondary); }
.pk-lock__grid { display: grid; gap: 8px; }

@media (prefers-reduced-motion: reduce) {
  .pk-hp__bar, .pk-hp__ghost, .pk-side__info, .pk-side__img--ko { transition: none; }
  .pk-side__img--shake, .pk-float, .pk-roll__group--hit, .pk-arena__img, .pk-arena__dir i { animation: none !important; }
  .pk-arena__mon, .pk-arena__img { transition: none; }
  .pk-roll__die, .pk-roll__char, .pk-roll__die > *, .pk-roll__char > *, .pk-roll__move, .pk-slot, .pk-stamp { animation: none !important; }
}
</style>
