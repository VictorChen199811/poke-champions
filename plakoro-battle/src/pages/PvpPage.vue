<script setup>
// 好友對戰：開房間 → 把代碼或連結給朋友 → 各自配置 → 對戰。
// 配置與對戰畫面和「對戰模擬」共用同一套元件，這裡只負責房間與連線。
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PlakoroSetup from '../components/PlakoroSetup.vue'
import PlakoroBoard from '../components/PlakoroBoard.vue'
import PkButton from '../components/ui/PkButton.vue'
import PkSegmented from '../components/ui/PkSegmented.vue'
import RpsDuel from '../components/RpsDuel.vue'
import { randomSetup } from '../game/ai.js'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { inBattle } from '../game/battleMode.js'
import { deciderOf } from '../engine/index.js'
import { createOnlineBattleSource } from '../game/online/onlineBattleSource.js'
import { callRoom, watchRoom, serverClock, savedName, saveName } from '../game/online/roomClient.js'
import { account } from '../game/account/auth.js'
import { friends, inviteFriend, invitedTo, withdrawInvites, settleInvites } from '../game/account/friends.js'

const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/
const NAME_MAX = 16
/** 開房間時可以選的賽制（和 server/room.js 的 FORMATS 對應） */
const FORMATS = ['single', 'bo3']
const FORMAT_KEY = 'plakoro-pvp-format'
/** 三戰兩勝開場要交出的隊伍數（和 server/room.js 的 TEAM_COUNT 對應） */
const TEAM_COUNT = 3
/** 自己在三戰兩勝交出的三隊記在瀏覽器裡：伺服器不公開還沒用到的隊伍，選隊畫面要靠這份來顯示內容 */
const TEAMS_KEY = 'plakoro-pvp-teams'
function loadTeams(roomCode) {
  try {
    const saved = JSON.parse(localStorage.getItem(TEAMS_KEY) || 'null')
    return saved?.code === roomCode && Array.isArray(saved.teams) ? saved.teams : []
  } catch {
    return []
  }
}
function storeTeams(roomCode, list) {
  try {
    localStorage.setItem(TEAMS_KEY, JSON.stringify({ code: roomCode, teams: list }))
  } catch {
    // 記不住時，選隊畫面只顯示「第幾隊」
  }
}
function savedFormat() {
  try {
    const saved = localStorage.getItem(FORMAT_KEY)
    return FORMATS.includes(saved) ? saved : FORMATS[0]
  } catch {
    return FORMATS[0]
  }
}

const { t, te, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const router = useRouter()

const name = ref(savedName())
const format = ref(savedFormat())
const codeInput = ref('')
const busy = ref(false)
const error = ref('')

const code = computed(() => (typeof route.params.code === 'string' ? route.params.code.toUpperCase() : ''))
const seat = ref(-1) // 自己的座位；-1 表示還沒加入
const pub = ref(null) // 房間的公開資料
const needName = ref(false)
const source = shallowRef(null)
const battleKey = ref(0)
const now = ref(Date.now())
let clock = () => Date.now()
let unwatch = null
let ticker = null

// ── 開戰倒數：雙方都準備好的那一刻，整頁顯示 3、2、1、開始，再進對戰畫面 ──
/** 3、2、1 是數字，0 是「開始！」，null 表示沒有在倒數 */
const countdown = ref(null)
let countdownTimer = null
/** 倒數期間收到的房間更新先留著，對戰畫面出現後再照順序交給它播放 */
let held = []
/** 先後攻決定後先亮出雙方的拳與誰先攻，再開始倒數；{ mine, theirs, youWon, youFirst } */
const reveal = ref(null)
/** 自己這一輪出的拳。伺服器不會把它放進公開資料，所以只記在這裡 */
const myHand = ref(null)
function stopCountdown() {
  clearTimeout(countdownTimer)
  countdown.value = null
  reveal.value = null
  held = []
}
function startReveal(rps) {
  // 舊版伺服器沒有 first（贏的人直接先攻）
  const first = rps.first ?? rps.winner
  reveal.value = { mine: rps.hands[seat.value], theirs: rps.hands[1 - seat.value], youWon: rps.winner === seat.value, youFirst: first === seat.value }
  countdownTimer = setTimeout(() => {
    if (!reveal.value) return
    reveal.value = null
    startCountdown()
  }, 2200)
}
function startCountdown() {
  countdown.value = 3
  const step = () => {
    if (countdown.value === null) return
    if (countdown.value > 0) {
      countdown.value -= 1
      countdownTimer = setTimeout(step, countdown.value === 0 ? 650 : 750)
      return
    }
    countdown.value = null
    const queued = held
    held = []
    // 對戰畫面掛上去、開始接收之後才補送
    nextTick(() => queued.forEach((next) => source.value?.receive(next)))
  }
  countdownTimer = setTimeout(step, 750)
}

const errorText = (e) => {
  if (e?.code === 'rule') return e.message
  for (const key of [`pvp.errors.${e?.code}`, `friends.errors.${e?.code}`]) if (te(key)) return t(key)
  return t('pvp.errors.unknown')
}

async function run(fn) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await fn()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}

// ── 大廳：開房間、輸入代碼加入 ──
const cleanCode = computed(() => codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
const formatOptions = computed(() => FORMATS.map((value) => ({ value, label: t(`pvp.format.${value}`) })))
const goRoom = (c) => router.push({ name: 'pvp-room', params: { locale: locale.value, code: c } })
async function createRoom() {
  let created = null
  await run(async () => {
    saveName(name.value.trim())
    try {
      localStorage.setItem(FORMAT_KEY, format.value)
    } catch {
      // 不記住也沒關係
    }
    created = await callRoom('create', { name: name.value, format: format.value })
  })
  // 進房間要等上面的操作結束之後，否則「加入房間」會被當成重複操作擋掉
  if (created) goRoom(created.code)
}
function joinByCode() {
  error.value = ''
  if (!CODE_RE.test(cleanCode.value)) {
    error.value = t('pvp.errors.bad-code')
    return
  }
  saveName(name.value.trim())
  goRoom(cleanCode.value)
}

// ── 房間 ──
/** 目前在哪個房間裡（離開時網址上的代碼已經換掉了，所以另外記） */
let joined = ''
function leaveRoom() {
  // 朋友還沒進來就離開：把從這個房間寄給好友的對戰邀請收回
  if (seat.value >= 0 && pub.value?.status === 'waiting') withdrawInvites(joined)
  joined = ''
  unwatch?.()
  unwatch = null
  clearInterval(ticker)
  stopCountdown()
  source.value?.dispose()
  source.value = null
  pub.value = null
  seat.value = -1
  needName.value = false
}

function onRoom(next) {
  // 親眼看到先後攻決定才亮結果、倒數；重新整理或斷線回來時直接進對戰
  const fromRps = pub.value?.status === 'rps'
  // 換了一輪（平手重猜）或離開猜拳：自己出過的拳不算了
  if (next?.status !== 'rps' || next.rps.round !== pub.value?.rps?.round) myHand.value = null
  pub.value = next
  if (!next) {
    // 房間被清掉了
    backToLobby()
    return
  }
  // 有人進來了：寄出去的對戰邀請已經用掉
  if (next.status !== 'waiting') settleInvites(code.value)
  const inBattle = next.status === 'playing' || next.status === 'finished'
  if (!inBattle) {
    // 回到配置階段（再來一場）：收掉上一場
    stopCountdown()
    source.value?.dispose()
    source.value = null
    return
  }
  if (!source.value) {
    const roomCode = code.value
    source.value = createOnlineBattleSource({
      seat: seat.value,
      pub: next,
      // 把伺服器的錯誤代碼換成看得懂的說明，對戰畫面會直接顯示
      send: (action) => callRoom('act', { code: roomCode, action }).catch((e) => { throw new Error(errorText(e)) }),
    })
    battleKey.value += 1
    window.scrollTo({ top: 0 })
    if (fromRps && next.status === 'playing' && next.rps?.hands) startReveal(next.rps)
  } else if (countdown.value !== null || reveal.value) {
    held.push(next)
  } else {
    source.value.receive(next)
  }
}

const enterRoom = () => run(async () => {
  needName.value = false
  saveName(name.value.trim())
  const roomCode = code.value
  const res = await callRoom('join', { code: roomCode, name: name.value })
  if (roomCode !== code.value) return // 等待期間已經離開這個房間
  seat.value = res.seat
  joined = roomCode
  myTeams.value = loadTeams(roomCode)
  clock = await serverClock()
  unwatch = await watchRoom(roomCode, onRoom, () => { error.value = t('pvp.errors.offline') })
  ticker = setInterval(() => { now.value = clock() }, 500)
})

// ── 房間過期：太久沒有動靜（或已經被清掉）就回大廳，並說明原因 ──
let expiredNotice = false
function backToLobby() {
  expiredNotice = true
  router.replace({ name: 'pvp', params: { locale: locale.value } })
}
// 舊版伺服器建立的房間沒有 expiresAt，就不自動離開
watch(() => seat.value >= 0 && pub.value?.expiresAt != null && now.value >= pub.value.expiresAt, (expired) => {
  if (expired) backToLobby()
})

watch(code, (c) => {
  leaveRoom()
  error.value = expiredNotice ? t('pvp.errors.room-expired') : ''
  expiredNotice = false
  if (!c) return
  if (!CODE_RE.test(c)) {
    error.value = t('pvp.errors.room-not-found')
    return
  }
  // 從朋友給的連結第一次進來：先問暱稱再加入
  if (name.value) enterRoom()
  else needName.value = true
}, { immediate: true })
onBeforeUnmount(leaveRoom)

const foe = computed(() => 1 - seat.value)
const seatName = (i) => pub.value?.seats[i]?.name || t('pvp.guest')
const foeName = computed(() => seatName(foe.value))
const status = computed(() => (seat.value >= 0 && pub.value ? pub.value.status : null))
const ready = computed(() => !!pub.value?.seats[seat.value]?.ready)
const foeReady = computed(() => !!pub.value?.seats[foe.value]?.ready)

const shareUrl = computed(() => `${location.origin}${router.resolve({ name: 'pvp-room', params: { locale: locale.value, code: code.value } }).href}`)
const copied = ref('')
const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
async function share() {
  try {
    await navigator.share({ title: t('pvp.title'), text: t('pvp.shareText', { code: code.value }), url: shareUrl.value })
  } catch {
    // 使用者關掉分享面板不算錯誤
  }
}
async function copy(what, value) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = what
    setTimeout(() => { if (copied.value === what) copied.value = '' }, 1800)
  } catch {
    error.value = t('pvp.copyFailed')
  }
}

// ── 等朋友加入時，可以直接從好友名單邀請（登入後才有） ──
const invited = computed(() => new Set(invitedTo(code.value)))
const inviteToRoom = (f) => run(() => inviteFriend(f.uid, code.value))

const remaining = computed(() => (pub.value?.deadline ? Math.max(0, Math.ceil((pub.value.deadline - now.value) / 1000)) : null))
// 顯示用的秒數扣掉一點誤差：兩邊時鐘差幾十毫秒時，1:30 的時限不會一開始閃一下 1:31
const timeText = computed(() => {
  const secs = pub.value?.deadline ? Math.max(0, Math.ceil((pub.value.deadline - now.value - 300) / 1000)) : 0
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
})

const op = (name, payload = {}) => run(() => callRoom(name, { code: code.value, ...payload }))

// ── 賽制與比數：三戰兩勝開場交三隊，每一局從還沒用過的隊伍裡選一隊 ──
/** 舊版伺服器建立的房間沒有 match，當作一局決勝 */
const match = computed(() => (seat.value >= 0 ? pub.value?.match ?? null : null))
const isSeries = computed(() => (match.value?.bestOf ?? 1) > 1)

/** 這次配置階段已經配好的隊伍（還沒送出） */
const teams = ref([])
/** 已經送給伺服器的三隊（選隊畫面用） */
const myTeams = ref([])
const setupKey = ref(0)
const sameTeam = (a, b) => JSON.stringify(a) === JSON.stringify(b)
async function sendTeams(list) {
  await op('submitSetup', { setups: list })
  if (error.value) return false
  myTeams.value = list
  storeTeams(code.value, list)
  return true
}
async function submitSetup(config) {
  if (!isSeries.value) return op('submitSetup', { setup: config.player })
  error.value = ''
  if (teams.value.some((x) => sameTeam(x, config.player))) {
    error.value = t('pvp.errors.duplicate-team')
    return null
  }
  teams.value = [...teams.value, config.player]
  if (teams.value.length < TEAM_COUNT) {
    // 換下一隊：配置畫面重新開始（會帶著剛才的配置，改掉不一樣的地方就好）
    setupKey.value += 1
    window.scrollTo({ top: 0 })
    return null
  }
  // 伺服器不收：最後一隊拿掉，讓人改完再送
  if (!(await sendTeams(teams.value))) teams.value = teams.value.slice(0, -1)
  return null
}
function resetTeams() {
  teams.value = []
  setupKey.value += 1
}
/** 時間到：還沒配的隊伍隨機補滿 */
function fillTeams() {
  const list = [...teams.value]
  for (let tries = 0; list.length < TEAM_COUNT && tries < 200; tries++) {
    const extra = randomSetup()
    if (!list.some((x) => sameTeam(x, extra))) list.push(extra)
  }
  return list
}
const teamInfo = (i) => {
  const team = myTeams.value[i]
  return team ? { image: text.pokemonImage(team.pokemonId), name: text.pokemonLabel(team.pokemonId), moves: team.moves.map(text.moveLabel).join(t('plakoro.listSep')) } : null
}

// ── 配置階段限時 1 分 30 秒：時間到自動送出當下的配置；還沒配完就隨機配一組 ──
const setupEl = ref(null)
const timeUp = computed(() => remaining.value === 0)
let autoSubmitted = null // 已經替哪一次時限自動送出過（失敗也不重送，避免一直重試）
watch(() => [status.value, timeUp.value, ready.value, busy.value], () => {
  if (status.value !== 'setup' || !timeUp.value || ready.value || busy.value) return
  if (autoSubmitted === pub.value.deadline) return
  autoSubmitted = pub.value.deadline
  if (isSeries.value) {
    const list = fillTeams()
    teams.value = list
    sendTeams(list)
  } else if (!setupEl.value?.submit()) op('submitSetup', { setup: randomSetup() })
})
// 離開配置階段（開打、再來一場）之後，下次配置從第一隊重新開始
watch(status, (now, before) => { if (before === 'setup' || now === 'setup') teams.value = [] })
async function unready() {
  await op('cancelSetup')
  if (!error.value) resetTeams()
}

// ── 三戰兩勝：每一局開始前選隊 ──
const usedTeams = computed(() => match.value?.used?.[seat.value] ?? [])
/** 自己這一局選了第幾隊。伺服器不公開，只記在這裡（重新整理後就只知道「已經選了」） */
const myTeamPick = ref(null)
watch(status, (now) => { if (now !== 'pick') myTeamPick.value = null })
async function pickTeam(index) {
  if (status.value !== 'pick' || ready.value || usedTeams.value.includes(index)) return
  myTeamPick.value = index
  await op('pickTeam', { index })
  if (error.value) myTeamPick.value = null
}
// 時間到了還沒選：自動選第一支還沒用過的隊伍
let autoTeam = null
watch(() => [status.value, timeUp.value, ready.value, busy.value], () => {
  if (status.value !== 'pick' || !timeUp.value || ready.value || busy.value) return
  if (autoTeam === pub.value.deadline) return
  autoTeam = pub.value.deadline
  pickTeam([...Array(TEAM_COUNT).keys()].find((i) => !usedTeams.value.includes(i)))
})
/** 自己選好了、對手超時沒選：可以請伺服器替對手選 */
const canClaimPick = computed(() => status.value === 'pick' && ready.value && !foeReady.value && timeUp.value)

// ── 猜拳決定先後攻：贏的人選先攻或後攻 ──
const rps = computed(() => (status.value === 'rps' ? pub.value.rps : null))
const myPick = computed(() => (rps.value?.picked[seat.value] ? myHand.value ?? 'unknown' : null))
const rpsTie = computed(() => (rps.value?.last ? { mine: rps.value.last[seat.value], theirs: rps.value.last[foe.value] } : null))
async function pickHand(hand) {
  if (!rps.value || rps.value.picked[seat.value]) return
  myHand.value = hand
  await op('pickHand', { hand })
}
// 時間到了還沒出拳：隨機出一拳，不讓對手一直等
let autoPicked = null
watch(() => [status.value, timeUp.value, busy.value], () => {
  if (!rps.value || !timeUp.value || busy.value || rps.value.picked[seat.value]) return
  if (autoPicked === pub.value.deadline) return
  autoPicked = pub.value.deadline
  pickHand(['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)])
})
/** 分出勝負、等贏的人選先後攻：{ mine, theirs, youWon, youFirst: null } */
const rpsResult = computed(() => (rps.value?.winner != null
  ? { mine: rps.value.hands[seat.value], theirs: rps.value.hands[foe.value], youWon: rps.value.winner === seat.value, youFirst: null }
  : null))
const chooseOrder = (first) => (rpsResult.value?.youWon ? op('chooseOrder', { first }) : null)
// 猜贏了但時間到還沒選：當作選先攻
let autoOrdered = null
watch(() => [rpsResult.value?.youWon, timeUp.value, busy.value], () => {
  if (!rpsResult.value?.youWon || !timeUp.value || busy.value) return
  if (autoOrdered === pub.value.deadline) return
  autoOrdered = pub.value.deadline
  chooseOrder(true)
})
/** 自己出了、對手超時沒出：可以請伺服器替對手隨機出拳 */
const canClaimHand = computed(() => !!rps.value && !rpsResult.value && rps.value.picked[seat.value] && !rps.value.picked[foe.value] && timeUp.value)
/** 對手猜贏了卻超時沒選先後攻：可以請伺服器當作他選先攻 */
const canClaimOrder = computed(() => !!rpsResult.value && !rpsResult.value.youWon && timeUp.value)

// 對戰中只留導覽列
watch(source, (s) => { inBattle.value = !!s }, { immediate: true })
onBeforeUnmount(() => { inBattle.value = false })

// ── 對戰中：時限、認輸、再來一場 ──
const decider = computed(() => (status.value === 'playing' ? deciderOf(pub.value.state) : null))
const canClaim = computed(() => status.value === 'playing' && decider.value === foe.value && remaining.value === 0)
const confirmForfeit = ref(false)
function forfeit() {
  confirmForfeit.value = false
  op('forfeit')
}
// ── 比數：三戰兩勝時，一局打完但還沒分出勝負就接著打下一局 ──
const score = computed(() => ({ you: match.value?.wins[seat.value] ?? 0, foe: match.value?.wins[foe.value] ?? 0 }))
const scoreText = computed(() => `${score.value.you} – ${score.value.foe}`)
const gameText = computed(() => t('pvp.match.game', { n: match.value?.game ?? 1 }))
const midMatch = computed(() => status.value === 'finished' && isSeries.value && match.value.winner == null)
const matchNote = computed(() => {
  if (status.value !== 'finished' || !isSeries.value) return ''
  const params = { n: match.value.game, who: foeName.value, ...score.value }
  if (midMatch.value) return t(pub.value.state.winner === seat.value ? 'pvp.match.gameWin' : 'pvp.match.gameLose', params)
  return t(match.value.winner === seat.value ? 'pvp.match.matchWin' : 'pvp.match.matchLose', params)
})
// 兩局之間的時限到了：自動進下一局（對手不在也不會卡住）
let autoNext = null
watch(() => [midMatch.value, timeUp.value, busy.value], () => {
  if (!midMatch.value || !timeUp.value || busy.value) return
  if (autoNext === pub.value.deadline) return
  autoNext = pub.value.deadline
  op('rematch')
})
const voted = computed(() => !!pub.value?.rematch[seat.value])
const foeVoted = computed(() => !!pub.value?.rematch[foe.value])
const endNote = computed(() => {
  if (status.value !== 'finished' || pub.value.endReason === 'ko') return ''
  const won = pub.value.state.winner === seat.value
  return t(`pvp.end.${pub.value.endReason}${won ? 'Win' : 'Lose'}`, { who: foeName.value })
})
</script>

<template>
  <div class="container pvp" :class="{ 'pvp--battle': !!source }">
    <header :class="{ 'sr-only': !!source }">
      <p class="pvp__eyebrow">{{ t('plakoro.eyebrow') }}</p>
      <h1 class="pvp__title">{{ t('pvp.title') }}</h1>
      <p v-if="!code" class="pvp__desc">{{ t('pvp.desc') }}</p>
    </header>

    <p v-if="error" class="pvp__error" role="alert">{{ error }}</p>

    <!-- 大廳 -->
    <template v-if="!code">
      <!-- 暱稱和兩個入口放在同一張卡裡：先取名字，再選「開房間」或「輸入代碼加入」 -->
      <section class="pvp__lobby">
        <label class="pvp__field">
          <span class="pvp__label">{{ t('pvp.name') }}</span>
          <input v-model="name" class="pvp__input" type="text" :maxlength="NAME_MAX" :placeholder="t('pvp.namePlaceholder')" autocomplete="nickname" />
        </label>
        <div class="pvp__choices">
          <section class="pvp__choice pvp__choice--create">
            <span class="pvp__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </span>
            <h2 class="pvp__h2">{{ t('pvp.createTitle') }}</h2>
            <p class="pvp__hint">{{ t('pvp.createDesc') }}</p>
            <div class="pvp__format">
              <span class="pvp__label">{{ t('pvp.format.label') }}</span>
              <PkSegmented v-model="format" :options="formatOptions" :aria-label="t('pvp.format.label')" />
              <p class="pvp__hint">{{ t(`pvp.format.${format}Desc`) }}</p>
            </div>
            <PkButton class="pvp__cta" variant="primary" :disabled="busy" @click="createRoom">{{ t('pvp.create') }}</PkButton>
          </section>
          <section class="pvp__choice">
            <span class="pvp__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" /></svg>
            </span>
            <h2 class="pvp__h2">{{ t('pvp.joinTitle') }}</h2>
            <p class="pvp__hint">{{ t('pvp.joinDesc') }}</p>
            <form class="pvp__join pvp__cta" @submit.prevent="joinByCode">
              <input
                :value="cleanCode" class="pvp__input pvp__input--code" type="text" inputmode="latin" autocapitalize="characters"
                autocomplete="off" spellcheck="false" maxlength="6" placeholder="ABC234" :aria-label="t('pvp.code')"
                @input="codeInput = $event.target.value"
              />
              <PkButton :variant="cleanCode.length === 6 ? 'primary' : 'secondary'" :disabled="busy || cleanCode.length !== 6" @click="joinByCode">{{ t('pvp.join') }}</PkButton>
            </form>
          </section>
        </div>
      </section>
      <RouterLink :to="{ name: 'friends', params: { locale } }" class="pvp__tofriends">{{ t('friends.lobbyLink') }} →</RouterLink>
      <ul class="pvp__notes">
        <li>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /></svg>
          <span>{{ t('pvp.notes.dice') }}</span>
        </li>
        <li>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9 2h6" /></svg>
          <span>{{ t('pvp.notes.timer') }}</span>
        </li>
        <li>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.500 1.500" /><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.500-1.500" /></svg>
          <span>{{ t('pvp.notes.guest') }}</span>
        </li>
      </ul>
    </template>

    <!-- 從連結進來，還沒取暱稱 -->
    <section v-else-if="needName" class="pvp__panel">
      <h2 class="pvp__h2">{{ t('pvp.joinRoom', { code }) }}</h2>
      <form class="pvp__join" @submit.prevent="enterRoom">
        <input v-model="name" class="pvp__input" type="text" :maxlength="NAME_MAX" :placeholder="t('pvp.namePlaceholder')" :aria-label="t('pvp.name')" autocomplete="nickname" />
        <PkButton variant="primary" :disabled="busy" @click="enterRoom">{{ t('pvp.join') }}</PkButton>
      </form>
    </section>

    <p v-else-if="!status && !error" class="pvp__hint" role="status">{{ t('pvp.connecting') }}</p>

    <template v-else-if="status">
      <!-- 房間列：代碼、雙方、離開 -->
      <!-- 對戰進行中收起來：雙方的名字記分板上有，離開要先認輸；高度留給對戰盤面 -->
      <div v-if="!(source && status === 'playing')" class="pvp__bar">
        <span class="pvp__code">{{ t('pvp.room') }} <strong>{{ code }}</strong></span>
        <span v-if="isSeries" class="pvp__match">{{ t('pvp.format.bo3') }}<template v-if="status !== 'waiting'"> · {{ gameText }} · {{ scoreText }}</template></span>
        <span class="pvp__seat">{{ seatName(seat) }}{{ locale === 'en' ? ` (${t('plakoro.board.you')})` : `（${t('plakoro.board.you')}）` }}</span>
        <span class="pvp__vs">vs</span>
        <span class="pvp__seat">{{ pub.seats[foe] ? foeName : t('pvp.empty') }}</span>
        <RouterLink :to="{ name: 'pvp', params: { locale } }" class="pvp__leave">{{ t('pvp.leave') }}</RouterLink>
      </div>

      <!-- 等朋友加入 -->
      <section v-if="status === 'waiting'" class="pvp__panel pvp__panel--center">
        <h2 class="pvp__h2">{{ t('pvp.waitingTitle') }}</h2>
        <p class="pvp__hint">{{ t('pvp.waitingDesc') }}</p>
        <p v-if="isSeries" class="pvp__hint"><strong>{{ t('pvp.format.bo3') }}</strong>：{{ t('pvp.format.bo3Desc') }}</p>
        <p class="pvp__bigcode" aria-live="off">{{ code }}</p>
        <div class="pvp__row">
          <PkButton v-if="canShare" variant="primary" @click="share">{{ t('pvp.share') }}</PkButton>
          <PkButton :variant="canShare ? 'secondary' : 'primary'" @click="copy('link', shareUrl)">{{ copied === 'link' ? t('pvp.copied') : t('pvp.copyLink') }}</PkButton>
          <PkButton @click="copy('code', code)">{{ copied === 'code' ? t('pvp.copied') : t('pvp.copyCode') }}</PkButton>
        </div>
        <p class="pvp__hint pvp__waiting" role="status"><span class="pvp__pulse" aria-hidden="true" />{{ t('pvp.waitingFriend') }}</p>
        <!-- 從好友名單邀請：對方會收到提示，接受就進這個房間 -->
        <div v-if="account.user && friends.friends.length" class="pvp__friends">
          <h3 class="pvp__h3">{{ t('friends.room.title') }}</h3>
          <ul class="pvp__friendlist">
            <li v-for="f in friends.friends" :key="f.uid">
              <span class="pvp__dot" :class="{ 'pvp__dot--on': friends.online[f.uid] }" aria-hidden="true" />
              <span class="pvp__friend">{{ f.name || t('friends.unnamed') }}<span class="sr-only">（{{ friends.online[f.uid] ? t('friends.online') : t('friends.offline') }}）</span></span>
              <PkButton size="sm" :variant="invited.has(f.uid) ? 'ghost' : 'secondary'" :disabled="busy || invited.has(f.uid)" @click="inviteToRoom(f)">
                {{ invited.has(f.uid) ? t('friends.room.invited') : t('friends.room.invite') }}
              </PkButton>
            </li>
          </ul>
        </div>
      </section>

      <!-- 各自配置 -->
      <template v-else-if="status === 'setup'">
        <p class="pvp__status pvp__status--split" role="status">
          <span>{{ foeReady ? t('pvp.foeReady', { who: foeName }) : t('pvp.foeChoosing', { who: foeName }) }}</span>
          <span v-if="remaining !== null" class="pvp__clock" :class="{ 'pvp__time--low': remaining <= 15 }" role="timer">
            {{ timeUp ? t('pvp.setupTimeUp') : t('pvp.setupTime', { time: timeText }) }}
          </span>
        </p>
        <section v-if="ready" class="pvp__panel pvp__panel--center">
          <h2 class="pvp__h2">{{ t('pvp.readyTitle') }}</h2>
          <p class="pvp__hint">{{ t(isSeries ? 'pvp.teams.readyDesc' : 'pvp.readyDesc') }}</p>
          <PkButton :disabled="busy || timeUp" @click="unready">{{ t('pvp.unready') }}</PkButton>
        </section>
        <template v-else-if="isSeries">
          <p class="pvp__hint">{{ t('pvp.teams.setupDesc') }}</p>
          <div class="pvp__progress">
            <strong>{{ t('pvp.teams.building', { n: Math.min(teams.length + 1, TEAM_COUNT), total: TEAM_COUNT }) }}</strong>
            <span v-for="(team, i) in teams" :key="i" class="pvp__chip">{{ t('pvp.teams.team', { n: i + 1 }) }}：{{ text.pokemonLabel(team.pokemonId) }}</span>
            <PkButton v-if="teams.length" size="sm" variant="ghost" :disabled="busy" @click="resetTeams">{{ t('pvp.teams.reset') }}</PkButton>
          </div>
          <PlakoroSetup
            :key="setupKey" ref="setupEl" online
            :submit-label="teams.length < TEAM_COUNT - 1 ? t('pvp.teams.confirm', { n: teams.length + 1 }) : t('pvp.ready')"
            @start="submitSetup"
          />
        </template>
        <template v-else>
          <p class="pvp__hint">{{ t('pvp.setupDesc') }}</p>
          <PlakoroSetup ref="setupEl" online :submit-label="t('pvp.ready')" @start="submitSetup" />
        </template>
      </template>

      <!-- 三戰兩勝：選這一局要用的隊伍 -->
      <template v-else-if="status === 'pick'">
        <p class="pvp__status pvp__status--split" role="status">
          <span>{{ foeReady ? t('pvp.teams.foePicked', { who: foeName }) : t('pvp.teams.foePicking', { who: foeName }) }}</span>
          <span v-if="remaining !== null" class="pvp__clock" :class="{ 'pvp__time--low': remaining <= 10 }" role="timer">{{ t('pvp.teams.pickTime', { time: timeText }) }}</span>
        </p>
        <section class="pvp__panel">
          <h2 class="pvp__h2">{{ t('pvp.teams.pickTitle', { n: match.game }) }}</h2>
          <p class="pvp__hint">{{ ready ? t('pvp.teams.pickedDesc', { who: foeName }) : t('pvp.teams.pickDesc') }}</p>
          <ul class="pvp__teams">
            <li v-for="(_, i) in TEAM_COUNT" :key="i">
              <button
                type="button" class="pvp__team"
                :class="{ 'pvp__team--used': usedTeams.includes(i), 'pvp__team--chosen': myTeamPick === i }"
                :disabled="busy || ready || usedTeams.includes(i)" :aria-pressed="myTeamPick === i"
                @click="pickTeam(i)"
              >
                <img v-if="teamInfo(i)?.image" :src="teamInfo(i).image" alt="" width="56" height="56" loading="lazy" />
                <span class="pvp__team-body">
                  <span class="pvp__team-name">{{ t('pvp.teams.team', { n: i + 1 }) }}<template v-if="teamInfo(i)">：{{ teamInfo(i).name }}</template></span>
                  <span v-if="teamInfo(i)" class="pvp__team-moves">{{ teamInfo(i).moves }}</span>
                </span>
                <span v-if="usedTeams.includes(i)" class="pvp__team-tag">{{ t('pvp.teams.used') }}</span>
                <span v-else-if="myTeamPick === i" class="pvp__team-tag pvp__team-tag--on">{{ t('pvp.teams.chosen') }}</span>
              </button>
            </li>
          </ul>
          <PkButton v-if="canClaimPick" size="sm" variant="primary" :disabled="busy" @click="op('claimTimeout')">{{ t('pvp.teams.claim') }}</PkButton>
        </section>
      </template>

      <!-- 猜拳決定先後攻 -->
      <RpsDuel
        v-else-if="status === 'rps'"
        :picked="myPick"
        :foe-picked="rps.picked[foe]"
        :foe-name="foeName"
        :round="rps.round"
        :tie="rpsTie"
        :result="rpsResult"
        :time-text="timeText"
        :time-low="remaining <= 10"
        :disabled="busy"
        @pick="pickHand"
        @order="chooseOrder"
      >
        <PkButton v-if="canClaimOrder" size="sm" variant="primary" :disabled="busy" @click="op('claimTimeout')">{{ t('plakoro.rps.claimOrder') }}</PkButton>
        <PkButton v-else-if="canClaimHand" size="sm" variant="primary" :disabled="busy" @click="op('claimTimeout')">{{ t('plakoro.rps.claim') }}</PkButton>
      </RpsDuel>

      <!-- 對戰 -->
      <!-- 猜拳結果與開戰倒數：蓋住整頁 -->
      <div v-if="source && reveal" class="pvp__count">
        <RpsDuel :foe-name="foeName" :result="reveal" class="pvp__reveal" />
      </div>
      <div v-else-if="source && countdown !== null" class="pvp__count" role="status" aria-live="assertive">
        <p class="pvp__count-vs">{{ seatName(seat) }} <span>vs</span> {{ foeName }}</p>
        <p v-if="isSeries" class="pvp__count-game">{{ gameText }} · {{ scoreText }}</p>
        <p :key="countdown" class="pvp__count-n" :class="{ 'pvp__count-n--go': countdown === 0 }">{{ countdown === 0 ? t('pvp.countdownGo') : countdown }}</p>
      </div>
      <template v-else-if="source">
        <div v-if="status === 'playing'" class="pvp__timer" role="timer">
          <span v-if="isSeries" class="pvp__match">{{ gameText }} · {{ scoreText }}</span>
          <span :class="{ 'pvp__time--low': remaining <= 15 }">
            {{ decider === seat ? t('pvp.yourTime', { time: timeText }) : t('pvp.foeTime', { who: foeName, time: timeText }) }}
          </span>
          <PkButton v-if="canClaim" size="sm" variant="primary" :disabled="busy" @click="op('claimTimeout')">{{ t('pvp.claim') }}</PkButton>
          <span class="pvp__spacer" />
          <template v-if="confirmForfeit">
            <span>{{ t(isSeries ? 'pvp.match.forfeitAsk' : 'pvp.forfeitAsk') }}</span>
            <PkButton size="sm" :disabled="busy" @click="forfeit">{{ t('pvp.forfeitYes') }}</PkButton>
            <PkButton size="sm" variant="ghost" @click="confirmForfeit = false">{{ t('pvp.forfeitNo') }}</PkButton>
          </template>
          <PkButton v-else size="sm" variant="ghost" @click="confirmForfeit = true">{{ t('pvp.forfeit') }}</PkButton>
        </div>
        <p v-if="endNote" class="pvp__status" role="status">{{ endNote }}</p>
        <p v-if="matchNote" class="pvp__status pvp__status--row" role="status">
          <span>{{ matchNote }}</span>
          <span v-if="midMatch && remaining !== null" class="pvp__clock" role="timer">{{ t('pvp.match.nextIn', { time: timeText }) }}</span>
        </p>
        <p v-if="status === 'finished' && foeVoted && !voted" class="pvp__status" role="status">{{ t(midMatch ? 'pvp.match.foeWantsNext' : 'pvp.foeWantsRematch', { who: foeName }) }}</p>
        <PlakoroBoard
          :key="battleKey"
          :source="source"
          online
          :opponent-label="foeName"
          :again-label="voted ? t('pvp.rematchWaiting') : t(midMatch ? 'pvp.match.next' : 'pvp.rematch')"
          :again-disabled="voted || busy"
          @again="op('rematch')"
        />
      </template>
    </template>

    <p class="pvp__disclaimer">{{ t('plakoro.disclaimer') }}</p>
  </div>
</template>

<style scoped>
.pvp { display: flex; flex-direction: column; gap: 16px; }
/* 對戰中版面收窄置中、各列排緊，高度留給盤面 */
.pvp--battle { max-width: 892px; gap: 8px; }
.pvp__eyebrow { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.pvp__title { font-size: 1.7rem; }
.pvp__desc { margin-top: 6px; color: var(--text-secondary); line-height: 1.7; }
.pvp__h2 { font-size: 1.1rem; }
.pvp__hint { font-size: 0.88rem; line-height: 1.6; color: var(--text-secondary); }
.pvp__error { padding: 10px 14px; font-weight: 700; color: var(--warning); background: var(--bg-elevated); border: 1px solid var(--warning); border-radius: var(--radius-sm); }
.pvp__status { padding: 10px 14px; font-weight: 700; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }

.pvp__panel { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 18px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pvp__panel--center { align-items: center; text-align: center; }
.pvp__lobby { display: flex; flex-direction: column; gap: 16px; padding: 18px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pvp__choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
.pvp__choice { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pvp__choice--create { border-color: var(--accent); background: var(--accent-soft); }
.pvp__icon { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; color: var(--accent-text); background: var(--bg-card); border: 1px solid var(--border-light); border-radius: 12px; }
/* 按鈕與代碼輸入框貼在卡片底部、佔滿寬度，兩張卡的主要操作在同一條線上 */
.pvp__cta { width: 100%; margin-top: auto; }
.pvp__choice .pvp__hint { margin-bottom: 6px; }
.pvp__field { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 320px; }
.pvp__label { font-size: 0.82rem; font-weight: 700; color: var(--text-secondary); }
.pvp__input {
  min-height: 44px; padding: 0 12px; width: 100%; max-width: 320px;
  /* 16px 以上，iOS 才不會在點輸入框時放大畫面 */
  font-size: 1rem; color: var(--text-primary);
  background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.pvp__input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pvp__input--code { flex: 1; min-width: 0; max-width: none; min-height: 48px; text-align: center; font-size: 1.25rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; }
.pvp__join { display: flex; gap: 8px; width: 100%; }
.pvp__join :deep(.pk-btn) { flex: none; min-height: 48px; }
.pvp__join .pvp__input { min-height: 48px; }
.pvp__choice .pvp__input { background: var(--bg-card); }
.pvp__row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.pvp__notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px 12px; list-style: none; font-size: 0.85rem; line-height: 1.6; color: var(--text-secondary); }
.pvp__notes li { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pvp__notes svg { flex: none; margin-top: 2px; color: var(--accent-text); }
.pvp__waiting { display: inline-flex; align-items: center; gap: 8px; }
.pvp__pulse { width: 10px; height: 10px; background: var(--accent); border-radius: 50%; animation: pvp-pulse 1.2s ease-in-out infinite; }
@keyframes pvp-pulse {
  0%, 100% { transform: scale(0.7); opacity: 0.5; }
  50% { transform: scale(1); opacity: 1; }
}

.pvp__tofriends { align-self: flex-start; font-size: 0.9rem; font-weight: 700; text-decoration: none; }
.pvp__tofriends:hover { text-decoration: underline; }
.pvp__friends { display: flex; flex-direction: column; gap: 8px; width: 100%; max-width: 420px; padding-top: 12px; margin-top: 4px; text-align: left; border-top: 1px solid var(--border); }
.pvp__h3 { font-size: 0.9rem; color: var(--text-secondary); }
.pvp__friendlist { display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; list-style: none; }
.pvp__friendlist li { display: flex; align-items: center; gap: 10px; padding: 6px 8px 6px 12px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pvp__friend { flex: 1; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
.pvp__dot { flex: none; width: 10px; height: 10px; border: 2px solid var(--text-muted); border-radius: 50%; }
.pvp__dot--on { background: var(--success); border-color: var(--success); }

.pvp__bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 14px; font-size: 0.9rem; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pvp__code strong { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.12em; }
.pvp__seat { font-weight: 700; }
.pvp__vs { color: var(--text-muted); }
.pvp__match { padding: 2px 8px; font-size: 0.8rem; font-weight: 800; font-variant-numeric: tabular-nums; color: var(--accent-text); background: var(--accent-soft); border: 1px solid var(--accent); border-radius: 999px; }
.pvp__format { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.pvp__progress { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 10px 14px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pvp__chip { padding: 2px 10px; font-size: 0.82rem; font-weight: 700; background: var(--bg-card); border: 1px solid var(--border-light); border-radius: 999px; }
.pvp__teams { display: flex; flex-direction: column; gap: 8px; width: 100%; list-style: none; }
.pvp__team { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 72px; padding: 8px 12px; font: inherit; text-align: left; color: var(--text-primary); background: var(--bg-elevated); border: 2px solid var(--border); border-radius: var(--radius-sm); cursor: pointer; }
.pvp__team:hover:not(:disabled) { border-color: var(--accent); }
.pvp__team:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pvp__team:disabled { cursor: default; }
.pvp__team img { flex: none; width: 56px; height: 56px; object-fit: contain; }
.pvp__team--used { opacity: 0.5; }
.pvp__team--chosen { border-color: var(--accent); background: var(--accent-soft); }
.pvp__team-body { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.pvp__team-name { font-weight: 800; }
.pvp__team-moves { font-size: 0.82rem; line-height: 1.5; color: var(--text-secondary); }
.pvp__team-tag { flex: none; padding: 2px 8px; font-size: 0.75rem; font-weight: 800; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.pvp__team-tag--on { color: var(--accent-text); border-color: var(--accent); }
.pvp__count-game { font-weight: 800; color: var(--accent-text); font-variant-numeric: tabular-nums; }
.pvp__leave { margin-left: auto; font-weight: 700; color: var(--accent-text); }
.pvp__bigcode { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: clamp(2rem, 9vw, 3rem); font-weight: 800; letter-spacing: 0.2em; }

/* 配置時往下捲，倒數還是看得到（貼在導覽列下面） */
.pvp__status--split { position: sticky; top: 60px; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; }
.pvp__clock { font-variant-numeric: tabular-nums; }
.pvp__status--row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; }
.pvp__reveal { width: 100%; max-width: 460px; }
.pvp__timer { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: 40px; padding: 2px 6px 2px 14px; font-size: 0.9rem; font-weight: 700; font-variant-numeric: tabular-nums; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pvp__time--low { color: var(--warning); }
.pvp__spacer { flex: 1; }
.pvp__count {
  position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
  padding: 24px; text-align: center; background: var(--bg-primary);
}
.pvp__count-vs { font-size: 1.1rem; font-weight: 800; overflow-wrap: anywhere; }
.pvp__count-vs span { margin: 0 8px; font-weight: 600; color: var(--text-muted); }
.pvp__count-n { font-size: clamp(6rem, 34vw, 13rem); font-weight: 800; line-height: 1; color: var(--accent-text); font-variant-numeric: tabular-nums; animation: pvp-count 0.75s ease-out both; }
.pvp__count-n--go { font-size: clamp(3.4rem, 18vw, 7rem); color: var(--success); }
@keyframes pvp-count {
  0% { transform: scale(1.7); opacity: 0; }
  30% { transform: scale(1); opacity: 1; }
  100% { transform: scale(0.92); opacity: 0.85; }
}
@media (prefers-reduced-motion: reduce) { .pvp__count-n, .pvp__pulse { animation: none; } }
.pvp__disclaimer { font-size: 0.78rem; line-height: 1.7; color: var(--text-muted); }
</style>
