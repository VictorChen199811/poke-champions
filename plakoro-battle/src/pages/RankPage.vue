<script setup>
// 天梯（Rank）：和電腦訓練家打三戰兩勝，贏了加分、輸了扣分，升段到冠軍級。規則見 PLAN.md 與 src/game/rank/ladder.js。
// 流程：首頁（段位、排行榜）→ 配三隊 → 對手預覽 → 每局選隊 → 猜拳 → 對戰 → …… → 結算。
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave } from 'vue-router'
import PlakoroSetup from '../components/PlakoroSetup.vue'
import PlakoroBoard from '../components/PlakoroBoard.vue'
import RpsDuel from '../components/RpsDuel.vue'
import PkButton from '../components/ui/PkButton.vue'
import PkModal from '../components/ui/PkModal.vue'
import PkSegmented from '../components/ui/PkSegmented.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { inBattle } from '../game/battleMode.js'
import { createLocalBattleSource } from '../game/battleSource.js'
import { account } from '../game/account/auth.js'
import { WIN_RATES } from '../game/winRates.js'
import { pickMember, TEAM_SIZE } from '../game/rank/trainers.js'
import {
  applyResult, settlePending, npcStandings, leaderboard, pickOpponent, seasonOf,
  POINTS_PER_SUB, WIN_POINTS, STREAK_BONUS, WIN_MAX, LOSS_POINTS, CHAMPION_START,
} from '../game/rank/ladder.js'
import { rankProgress, rankReady, saveProgress } from '../game/rank/progress.js'
import trainers from '../data/trainers.json'

const { t, locale } = useI18n()
const text = usePlakoroText()

// ── 顯示用 ──
const ROMAN = { 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ' }
const tierName = (tier) => t(`rankLadder.tiers.${tier}`)
const rankLabel = (p) => (p.tier === 'champion' ? tierName('champion') : `${tierName(p.tier)} ${ROMAN[p.sub]}`)
const trainerLabel = (tr) => t('rankLadder.trainerName', { cls: t(`rankLadder.classes.${tr.trainerClass}`), name: tr.name?.[locale.value] ?? tr.name?.['zh-TW'] ?? tr.id })

const progress = computed(() => rankProgress.value)
const season = computed(() => seasonOf())
const pointsPct = computed(() => (progress.value.tier === 'champion' ? 100 : Math.round((progress.value.points / POINTS_PER_SUB) * 100)))

// 電腦訓練家今天的段位；每分鐘重算一次就夠（跨日時排行會變）
const now = ref(Date.now())
let clock = null
const standings = computed(() => npcStandings(trainers, now.value))
const board = computed(() => leaderboard(standings.value, progress.value.wins + progress.value.losses > 0 ? progress.value : null))
const view = ref('ladder')
const views = computed(() => [{ value: 'ladder', label: t('rankPage.myRank') }, { value: 'board', label: t('rankPage.leaderboard') }])

const stage = ref('home') // home | build | preview | pick | rps | battle | result

// 上一場打到一半就離開（重新整理、關分頁）：算輸
const settledNotice = ref(false)
watch(() => [rankReady.value, progress.value.pending], async ([ready, pending]) => {
  if (!ready || !pending || stage.value !== 'home') return
  const foe = standings.value.find((s) => s.trainer.id === pending)
  await saveProgress(settlePending(progress.value, foe?.rating ?? CHAMPION_START))
  settledNotice.value = true
}, { immediate: true })

// ── 流程 ──
const TEAMS_KEY = 'plakoro-rank-teams'
const savedTeams = (() => {
  try {
    const list = JSON.parse(localStorage.getItem(TEAMS_KEY) || 'null')
    return Array.isArray(list) && list.length === TEAM_SIZE ? list : null
  } catch {
    return null
  }
})()
const lastTeams = ref(savedTeams)
const teams = ref([])
const setupKey = ref(0)
const buildError = ref('')
const sameTeam = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function startBuild() {
  teams.value = []
  buildError.value = ''
  setupKey.value += 1
  stage.value = 'build'
  window.scrollTo({ top: 0 })
}
function addTeam(config) {
  buildError.value = ''
  if (teams.value.some((x) => sameTeam(x, config.player))) {
    buildError.value = t('pvp.errors.duplicate-team')
    return
  }
  teams.value = [...teams.value, config.player]
  if (teams.value.length < TEAM_SIZE) {
    setupKey.value += 1
    window.scrollTo({ top: 0 })
    return
  }
  try {
    localStorage.setItem(TEAMS_KEY, JSON.stringify(teams.value))
  } catch {
    // 記不住就下次重配
  }
  lastTeams.value = teams.value
  findOpponent()
}
function useLastTeams() {
  teams.value = lastTeams.value
  findOpponent()
}

/** 這一場的狀態 */
const match = ref(null) // { foe: standing, wins: [我, 對手], game, myPicks, foePicks, myTeam, foeTeam, results }
let lastFoeId = null
function findOpponent() {
  const foe = pickOpponent(progress.value, standings.value, Math.random, lastFoeId)
  lastFoeId = foe.trainer.id
  match.value = { foe, wins: [0, 0], game: 1, myPicks: [], foePicks: [], current: null }
  stage.value = 'preview'
  window.scrollTo({ top: 0 })
}

async function beginMatch() {
  // 開打就記下來：中途離開或重新整理都算輸
  await saveProgress({ ...progress.value, pending: match.value.foe.trainer.id })
  live.value = true
  toPick()
}

function toPick() {
  stage.value = 'pick'
  window.scrollTo({ top: 0 })
}
const foeTrainer = computed(() => match.value?.foe.trainer)
const myIds = computed(() => teams.value.map((s) => s.pokemonId))
const usedCount = (list, i) => list.filter((x) => x === i).length

function pickTeam(i) {
  const m = match.value
  const foeHistory = m.myPicks.map((k) => teams.value[k].pokemonId)
  const j = pickMember(foeTrainer.value, { foeTeam: myIds.value, foeHistory }, WIN_RATES)
  m.current = { mine: i, theirs: j }
  rps.value = { round: 1, picked: null, tie: null, result: null }
  stage.value = 'rps'
}

// ── 猜拳決定先後攻（和對戰模擬相同） ──
const HANDS = ['rock', 'paper', 'scissors']
const rps = ref({ round: 1, picked: null, tie: null, result: null })
let rpsTimer = null
function pickHand(hand) {
  if (rps.value.picked) return
  const theirs = HANDS[Math.floor(Math.random() * HANDS.length)]
  rps.value = { ...rps.value, picked: hand }
  rpsTimer = setTimeout(() => {
    if (theirs === hand) {
      rps.value = { round: rps.value.round + 1, picked: null, tie: { mine: hand, theirs }, result: null }
      return
    }
    const youWon = (HANDS.indexOf(hand) - HANDS.indexOf(theirs) + 3) % 3 === 1
    rps.value = { ...rps.value, result: { mine: hand, theirs, youWon, youFirst: null } }
    if (!youWon) rpsTimer = setTimeout(() => chooseOrder(false), 900)
  }, 600)
}
function chooseOrder(youFirst) {
  const { result } = rps.value
  if (!result || result.youFirst != null) return
  rps.value = { ...rps.value, result: { ...result, youFirst } }
  rpsTimer = setTimeout(() => launch(youFirst ? 0 : 1), 1500)
}

// ── 對戰 ──
const source = shallowRef(null)
const battleKey = ref(0)
const gameOver = ref(false)
function launch(firstPlayer) {
  const m = match.value
  source.value?.dispose()
  source.value = createLocalBattleSource({
    // 畫面上的隊伍是 Vue 的響應式物件，引擎要的是一般物件
    setup: { players: JSON.parse(JSON.stringify([teams.value[m.current.mine], foeTrainer.value.team[m.current.theirs]])), firstPlayer },
    you: 0,
    level: foeTrainer.value.level,
  })
  gameOver.value = false
  battleKey.value += 1
  stage.value = 'battle'
  window.scrollTo({ top: 0 })
}
function gameFinished(r) {
  const m = match.value
  m.wins[r.win ? 0 : 1] += 1
  m.myPicks.push(m.current.mine)
  m.foePicks.push(m.current.theirs)
  gameOver.value = true
}
const matchOver = computed(() => !!match.value && Math.max(...match.value.wins) >= 2)
function afterGame() {
  if (matchOver.value) return finishMatch(match.value.wins[0] >= 2)
  match.value.game += 1
  toPick()
}

const outcome = ref(null) // { won, delta, change, before, after }
async function finishMatch(won) {
  source.value?.dispose()
  source.value = null
  live.value = false
  const before = { ...progress.value, pending: null }
  const { progress: after, delta, change } = applyResult(before, won, { foeRating: match.value.foe.rating ?? CHAMPION_START })
  outcome.value = { won, delta, change, before, after, score: [...match.value.wins] }
  stage.value = 'result'
  window.scrollTo({ top: 0 })
  await saveProgress({ ...after, pending: null })
}
function backHome() {
  match.value = null
  outcome.value = null
  stage.value = 'home'
}

// ── 打到一半要離開：離開就算輸 ──
const live = ref(false)
const leaveAsk = ref(null)
function askLeave() {
  leaveAsk.value?.(false)
  return new Promise((resolve) => { leaveAsk.value = resolve })
}
function answerLeave(ok) {
  leaveAsk.value?.(ok)
  leaveAsk.value = null
}
async function forfeit() {
  if (!(await askLeave())) return
  clearTimeout(rpsTimer)
  await finishMatch(false)
}
onBeforeRouteLeave(async () => {
  if (!live.value) return true
  if (!(await askLeave())) return false
  await finishMatch(false)
  return true
})
const warnUnload = (e) => { if (live.value) e.preventDefault() }
onMounted(() => {
  window.addEventListener('beforeunload', warnUnload)
  clock = setInterval(() => { now.value = Date.now() }, 60_000)
})
watch(stage, (s) => { inBattle.value = s === 'battle' }, { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(rpsTimer)
  clearInterval(clock)
  window.removeEventListener('beforeunload', warnUnload)
  leaveAsk.value?.(false)
  inBattle.value = false
  source.value?.dispose()
})

const lossOf = (tier) => LOSS_POINTS[tier] ?? 0
const changeText = computed(() => {
  const o = outcome.value
  if (!o?.change) return ''
  return t(`rankPage.change.${o.change}`, { rank: rankLabel(o.after) })
})
</script>

<template>
  <div class="container rk" :class="{ 'rk--battle': stage === 'battle' }">
    <header class="rk__head" :class="{ 'sr-only': stage === 'battle' }">
      <p class="rk__eyebrow">{{ t('rankPage.season', { season }) }}</p>
      <h1 class="rk__title">{{ t('rankPage.title') }}</h1>
      <p v-if="stage === 'home'" class="rk__desc">{{ t('rankPage.desc') }}</p>
    </header>

    <!-- 首頁：我的段位與排行榜 -->
    <template v-if="stage === 'home'">
      <p v-if="settledNotice" class="rk__notice" role="status">{{ t('rankPage.settled') }}</p>
      <PkSegmented v-model="view" :options="views" :aria-label="t('rankPage.viewLabel')" />

      <section v-if="view === 'ladder'" class="rk__card">
        <div class="rk__me">
          <span class="rk__badge" :data-tier="progress.tier">{{ progress.tier === 'champion' ? '★' : ROMAN[progress.sub] }}</span>
          <div class="rk__me-body">
            <p class="rk__me-rank">{{ rankLabel(progress) }}</p>
            <p v-if="progress.tier === 'champion'" class="rk__me-pts">{{ t('rankPage.rating', { n: progress.rating }) }}</p>
            <template v-else>
              <p class="rk__me-pts">{{ t('rankPage.points', { n: progress.points, max: POINTS_PER_SUB }) }}</p>
              <span class="rk__bar" aria-hidden="true"><span :style="{ width: `${pointsPct}%` }" /></span>
            </template>
          </div>
        </div>
        <ul class="rk__stats">
          <li><span>{{ t('rankPage.record') }}</span><strong>{{ t('rankPage.wl', { w: progress.wins, l: progress.losses }) }}</strong></li>
          <li><span>{{ t('rankPage.streak') }}</span><strong>{{ progress.streak }}</strong></li>
        </ul>
        <div class="rk__actions">
          <PkButton variant="primary" :disabled="!rankReady" @click="startBuild">{{ t('rankPage.start') }}</PkButton>
          <PkButton v-if="lastTeams" :disabled="!rankReady" @click="useLastTeams">{{ t('rankPage.useLast') }}</PkButton>
        </div>
        <p class="rk__hint">{{ account.user ? t('rankPage.savedAccount') : t('rankPage.savedLocal') }}</p>
        <details class="rk__rules">
          <summary>{{ t('rankPage.rulesTitle') }}</summary>
          <ul>
            <li>{{ t('rankPage.rules.format') }}</li>
            <li>{{ t('rankPage.rules.points', { win: WIN_POINTS, bonus: STREAK_BONUS, max: WIN_MAX, max2: POINTS_PER_SUB }) }}</li>
            <li>{{ t('rankPage.rules.loss', { poke: lossOf('poke'), great: lossOf('great'), ultra: lossOf('ultra'), master: lossOf('master') }) }}</li>
            <li>{{ t('rankPage.rules.drop') }}</li>
            <li>{{ t('rankPage.rules.champion') }}</li>
            <li>{{ t('rankPage.rules.season') }}</li>
            <li>{{ t('rankPage.rules.leave') }}</li>
          </ul>
        </details>
      </section>

      <section v-else class="rk__card">
        <p class="rk__hint">{{ t('rankPage.boardHint') }}</p>
        <ol class="rk__board">
          <li v-for="r in board.slice(0, 50)" :key="r.me ? 'me' : r.trainer.id" :class="{ 'rk__brow--me': r.me }" class="rk__brow">
            <span class="rk__bpos">{{ r.rank }}</span>
            <span class="rk__badge rk__badge--sm" :data-tier="r.tier">{{ r.tier === 'champion' ? '★' : ROMAN[r.sub] }}</span>
            <span class="rk__bname">{{ r.me ? t('rankPage.you') : trainerLabel(r.trainer) }}</span>
            <span class="rk__bteam">
              <img v-for="s in (r.me ? [] : r.trainer.team)" :key="s.pokemonId" :src="text.pokemonImage(s.pokemonId)" :alt="text.pokemonLabel(s.pokemonId)" width="24" height="24" loading="lazy">
            </span>
            <span class="rk__bscore">{{ r.tier === 'champion' ? r.rating : `${rankLabel(r)} · ${r.points}` }}</span>
          </li>
        </ol>
      </section>
    </template>

    <!-- 配三隊 -->
    <template v-else-if="stage === 'build'">
      <p class="rk__hint">{{ t('rankPage.buildDesc') }}</p>
      <div class="rk__progress">
        <strong>{{ t('pvp.teams.building', { n: Math.min(teams.length + 1, TEAM_SIZE), total: TEAM_SIZE }) }}</strong>
        <span v-for="(team, i) in teams" :key="i" class="rk__chip">{{ t('pvp.teams.team', { n: i + 1 }) }}{{ t('site.labelSep') }}{{ text.pokemonLabel(team.pokemonId) }}</span>
        <PkButton size="sm" variant="ghost" @click="backHome">{{ t('rankPage.cancel') }}</PkButton>
      </div>
      <p v-if="buildError" class="rk__error" role="alert">{{ buildError }}</p>
      <PlakoroSetup
        :key="setupKey" online
        :submit-label="teams.length < TEAM_SIZE - 1 ? t('pvp.teams.confirm', { n: teams.length + 1 }) : t('rankPage.findOpponent')"
        @start="addTeam"
      />
    </template>

    <!-- 對手預覽：雙方的三隻寶可夢 -->
    <section v-else-if="stage === 'preview'" class="rk__card rk__preview">
      <p class="rk__eyebrow">{{ rankLabel(progress) }}</p>
      <h2 class="rk__h2">{{ t('rankPage.challenger', { who: trainerLabel(foeTrainer) }) }}</h2>
      <div class="rk__vs">
        <div>
          <p class="rk__side">{{ t('rankPage.you') }}</p>
          <ul class="rk__mons"><li v-for="s in teams" :key="s.pokemonId + s.moves.join()"><img :src="text.pokemonImage(s.pokemonId)" alt="" width="56" height="56"><span>{{ text.pokemonLabel(s.pokemonId) }}</span></li></ul>
        </div>
        <span class="rk__vsmark">VS</span>
        <div>
          <p class="rk__side">{{ trainerLabel(foeTrainer) }}</p>
          <ul class="rk__mons"><li v-for="s in foeTrainer.team" :key="s.pokemonId"><img :src="text.pokemonImage(s.pokemonId)" alt="" width="56" height="56"><span>{{ text.pokemonLabel(s.pokemonId) }}</span></li></ul>
        </div>
      </div>
      <p class="rk__hint">{{ t('rankPage.previewHint') }}</p>
      <div class="rk__actions">
        <PkButton variant="primary" @click="beginMatch">{{ t('rankPage.begin') }}</PkButton>
        <PkButton @click="backHome">{{ t('rankPage.cancel') }}</PkButton>
      </div>
    </section>

    <!-- 每局選隊 -->
    <section v-else-if="stage === 'pick'" class="rk__card">
      <p class="rk__score">{{ t('rankPage.score', { a: match.wins[0], b: match.wins[1] }) }}</p>
      <h2 class="rk__h2">{{ t('pvp.teams.pickTitle', { n: match.game }) }}</h2>
      <p class="rk__hint">{{ t('rankPage.pickHint', { who: trainerLabel(foeTrainer) }) }}</p>
      <ul class="rk__teams">
        <li v-for="(s, i) in teams" :key="i">
          <button type="button" class="rk__team" @click="pickTeam(i)">
            <img :src="text.pokemonImage(s.pokemonId)" alt="" width="56" height="56">
            <span class="rk__team-body">
              <strong>{{ text.pokemonLabel(s.pokemonId) }}</strong>
              <span>{{ s.moves.map(text.moveLabel).join(t('plakoro.listSep')) }}</span>
            </span>
            <span v-if="usedCount(match.myPicks, i)" class="rk__tag">{{ t('pvp.teams.used', { n: usedCount(match.myPicks, i) }) }}</span>
          </button>
        </li>
      </ul>
      <button type="button" class="rk__link" @click="forfeit">{{ t('rankPage.forfeit') }}</button>
    </section>

    <RpsDuel
      v-else-if="stage === 'rps'"
      :picked="rps.picked"
      :foe-name="trainerLabel(foeTrainer)"
      :round="rps.round"
      :tie="rps.tie"
      :result="rps.result"
      @pick="pickHand"
      @order="chooseOrder"
    />

    <template v-else-if="stage === 'battle'">
      <PlakoroBoard
        :key="battleKey"
        :source="source"
        :opponent-label="trainerLabel(foeTrainer)"
        online
        :again-label="matchOver ? t('rankPage.seeResult') : t('rankPage.nextGame', { n: match.game + 1 })"
        :again-disabled="!gameOver"
        @again="afterGame"
        @finished="gameFinished"
      />
      <p class="rk__score rk__score--battle">{{ t('rankPage.score', { a: match.wins[0], b: match.wins[1] }) }} · <button type="button" class="rk__link" @click="forfeit">{{ t('rankPage.forfeit') }}</button></p>
    </template>

    <!-- 結算 -->
    <section v-else-if="stage === 'result'" class="rk__card rk__result">
      <p class="rk__big" :class="outcome.won ? 'rk__big--win' : 'rk__big--lose'">{{ outcome.won ? t('rankPage.won') : t('rankPage.lost') }}</p>
      <p class="rk__score">{{ t('rankPage.score', { a: outcome.score[0], b: outcome.score[1] }) }}</p>
      <p class="rk__delta">
        {{ t(outcome.before.tier === 'champion' ? 'rankPage.ratingDelta' : 'rankPage.pointsDelta', { d: (outcome.delta > 0 ? '+' : '') + outcome.delta }) }}
      </p>
      <p v-if="changeText" class="rk__change">{{ changeText }}</p>
      <div class="rk__me">
        <span class="rk__badge" :data-tier="outcome.after.tier">{{ outcome.after.tier === 'champion' ? '★' : ROMAN[outcome.after.sub] }}</span>
        <div class="rk__me-body">
          <p class="rk__me-rank">{{ rankLabel(outcome.after) }}</p>
          <p class="rk__me-pts">{{ outcome.after.tier === 'champion' ? t('rankPage.rating', { n: outcome.after.rating }) : t('rankPage.points', { n: outcome.after.points, max: POINTS_PER_SUB }) }}</p>
        </div>
      </div>
      <div class="rk__actions">
        <PkButton variant="primary" @click="useLastTeams">{{ t('rankPage.again') }}</PkButton>
        <PkButton @click="backHome">{{ t('rankPage.home') }}</PkButton>
      </div>
    </section>

    <PkModal :open="!!leaveAsk" :title="t('rankPage.leaveTitle')" @close="answerLeave(false)">
      <p class="rk__hint">{{ t('rankPage.leaveBody') }}</p>
      <div class="rk__actions rk__actions--end">
        <PkButton @click="answerLeave(true)">{{ t('rankPage.leaveYes') }}</PkButton>
        <PkButton variant="primary" @click="answerLeave(false)">{{ t('plakoro.board.quitNo') }}</PkButton>
      </div>
    </PkModal>
  </div>
</template>

<style scoped>
.rk { display: flex; flex-direction: column; gap: 16px; }
.rk--battle { max-width: 892px; }
.rk__eyebrow { font-size: var(--fs-xs); font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.rk__title { font-size: var(--fs-title); }
.rk__desc, .rk__hint { color: var(--text-secondary); line-height: 1.7; }
.rk__hint { font-size: var(--fs-sm); }
.rk__notice { padding: 10px 14px; font-size: var(--fs-sm); color: var(--warning); background: var(--bg-card); border: 1px solid currentColor; border-radius: var(--radius-sm); }
.rk__error { color: var(--danger); font-weight: 700; }
.rk__card { display: flex; flex-direction: column; gap: 14px; padding: 18px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.rk__h2 { font-size: var(--fs-xl); }

.rk__me { display: flex; align-items: center; gap: 16px; }
.rk__me-body { display: flex; flex: 1; flex-direction: column; gap: 4px; min-width: 0; }
.rk__me-rank { font-size: var(--fs-2xl); font-weight: 900; }
.rk__me-pts { color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.rk__bar { display: block; height: 10px; overflow: hidden; background: var(--bg-secondary); border-radius: 999px; }
.rk__bar span { display: block; height: 100%; background: var(--accent); }

.rk__badge {
  flex: none; display: inline-grid; place-items: center; width: 64px; height: 64px;
  font-size: 1.6rem; font-weight: 900; color: #fff; border-radius: 50%;
  background: linear-gradient(180deg, #e53935 0 48%, #222 48% 54%, #f5f5f5 54%); text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
  border: 3px solid #222;
}
.rk__badge[data-tier='great'] { background: linear-gradient(180deg, #1e6fd9 0 48%, #222 48% 54%, #f5f5f5 54%); }
.rk__badge[data-tier='ultra'] { background: linear-gradient(180deg, #222 0 48%, #f2c230 48% 54%, #f5f5f5 54%); }
.rk__badge[data-tier='master'] { background: linear-gradient(180deg, #7b3fbf 0 48%, #222 48% 54%, #f5f5f5 54%); }
.rk__badge[data-tier='champion'] { color: #5a3b00; background: radial-gradient(circle, #ffe27a, #d4a017); text-shadow: none; }
.rk__badge--sm { width: 30px; height: 30px; font-size: var(--fs-sm); border-width: 2px; }

.rk__stats { display: flex; gap: 8px; list-style: none; }
.rk__stats li { display: flex; flex-direction: column; gap: 2px; min-width: 110px; padding: 8px 12px; background: var(--bg-secondary); border-radius: var(--radius-sm); }
.rk__stats span { font-size: var(--fs-xs); color: var(--text-muted); }
.rk__stats strong { font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
.rk__actions { display: flex; flex-wrap: wrap; gap: 8px; }
.rk__actions--end { justify-content: flex-end; margin-top: 16px; }
.rk__rules summary { font-weight: 700; cursor: pointer; }
.rk__rules ul { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; padding-left: 1.2em; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.6; }

.rk__board { display: flex; flex-direction: column; gap: 4px; list-style: none; }
.rk__brow { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 10px; border-radius: var(--radius-sm); }
.rk__brow:nth-child(odd) { background: var(--bg-secondary); }
.rk__brow--me { outline: 2px solid var(--accent); background: var(--accent-soft) !important; }
.rk__bpos { width: 2rem; font-weight: 800; color: var(--text-muted); text-align: right; font-variant-numeric: tabular-nums; }
.rk__bname { flex: 1; min-width: 0; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk__bteam { display: flex; gap: 2px; }
.rk__bteam img { width: 24px; height: 24px; object-fit: contain; background: #fff; border-radius: 5px; }
.rk__bscore { min-width: 7.5em; font-size: var(--fs-sm); color: var(--text-secondary); text-align: right; font-variant-numeric: tabular-nums; }
@media (max-width: 520px) {
  .rk__brow { gap: 8px; padding: 4px 8px; }
  .rk__bname { white-space: normal; font-size: var(--fs-sm); line-height: 1.3; }
  .rk__bscore { min-width: 0; font-size: var(--fs-xs); white-space: nowrap; }
}

.rk__progress { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.rk__chip { padding: 2px 10px; font-size: var(--fs-sm); background: var(--accent-soft); border-radius: 999px; }

.rk__vs { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; }
.rk__vsmark { font-size: var(--fs-2xl); font-weight: 900; color: var(--accent-text); }
.rk__side { margin-bottom: 6px; font-weight: 800; }
.rk__mons { display: flex; flex-direction: column; gap: 6px; list-style: none; }
.rk__mons li { display: flex; align-items: center; gap: 8px; }
.rk__mons img, .rk__team img { width: 56px; height: 56px; object-fit: contain; background: #fff; border-radius: 10px; }

.rk__score { font-weight: 800; font-variant-numeric: tabular-nums; }
.rk__score--battle { text-align: center; color: var(--text-secondary); }
.rk__teams { display: flex; flex-direction: column; gap: 8px; list-style: none; }
.rk__team {
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; font: inherit; color: var(--text-primary); text-align: left;
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
}
.rk__team:hover { border-color: var(--accent); }
.rk__team:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.rk__team-body { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.rk__team-body span { font-size: var(--fs-sm); color: var(--text-secondary); }
.rk__tag { padding: 1px 8px; font-size: var(--fs-xs); color: var(--text-muted); border: 1px solid var(--border); border-radius: 999px; }
.rk__link { align-self: flex-start; font: inherit; font-size: var(--fs-sm); color: var(--text-secondary); background: none; border: 0; text-decoration: underline; cursor: pointer; }

.rk__result { align-items: center; text-align: center; }
.rk__big { font-size: 2.4rem; font-weight: 900; }
.rk__big--win { color: var(--success); }
.rk__big--lose { color: var(--danger); }
.rk__delta { font-size: var(--fs-xl); font-weight: 800; font-variant-numeric: tabular-nums; }
.rk__change { font-weight: 800; color: var(--accent-text); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 640px) {
  .rk__vs { grid-template-columns: 1fr; }
  .rk__vsmark { text-align: center; }
  .rk__bteam { display: none; }
}
</style>
