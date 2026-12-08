<script setup>
// PLAKORO 對戰頁：準備 → 對戰。這裡負責建立「對戰來源」，目前只有本機對電腦的版本。
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import PlakoroSetup from '../components/PlakoroSetup.vue'
import PlakoroBoard from '../components/PlakoroBoard.vue'
import RpsDuel from '../components/RpsDuel.vue'
import { inBattle } from '../game/battleMode.js'
import { createLocalBattleSource } from '../game/battleSource.js'
import { randomSetup, autoDice } from '../game/ai.js'
import { playablePokemon, isEvolutionMove, MOVES_PER_BATTLE } from '../engine/index.js'
import { charWeights } from '../game/settings.js'
import { addRecord } from '../game/account/record.js'

const { t } = useI18n()
// 從圖鑑按「用這隻對戰」過來時，網址會帶 ?pokemon=
const preset = useRoute().query.pokemon

const stage = ref('setup') // setup | rps（猜拳，贏的人選先後攻）| battle
const source = shallowRef(null)
const battleKey = ref(0)
let lastConfig = null
let battleLevel = 'normal'

function opponentSetup(config) {
  if (!config.opponentId) return randomSetup(Math.random, config.player.pokemonId)
  const pokemon = playablePokemon().find((p) => p.id === config.opponentId)
  // 電腦對手不走進化路線
  const moves = pokemon.moves.filter((m) => !isEvolutionMove(m)).map((m) => m.id)
  while (moves.length > MOVES_PER_BATTLE) moves.splice(Math.floor(Math.random() * moves.length), 1)
  return { pokemonId: pokemon.id, moves, dice: autoDice(moves) }
}

// ── 猜拳決定先後攻（先攻選「猜拳」時）：贏的人選先攻或後攻 ──
const HANDS = ['rock', 'paper', 'scissors']
const rps = ref({ round: 1, picked: null, tie: null, result: null })
let rpsTimer = null
function pickHand(hand) {
  if (rps.value.picked) return
  const theirs = HANDS[Math.floor(Math.random() * HANDS.length)]
  rps.value = { ...rps.value, picked: hand }
  // 停一下再揭曉，像是等對手出拳
  rpsTimer = setTimeout(() => {
    if (theirs === hand) {
      rps.value = { round: rps.value.round + 1, picked: null, tie: { mine: hand, theirs }, result: null }
      return
    }
    const youWon = (HANDS.indexOf(hand) - HANDS.indexOf(theirs) + 3) % 3 === 1
    rps.value = { ...rps.value, result: { mine: hand, theirs, youWon, youFirst: null } }
    // 電腦贏了一律選先攻；停一下再公布，像是在考慮
    if (!youWon) rpsTimer = setTimeout(() => chooseOrder(false), 900)
  }, 600)
}
/** 先後攻決定了（youFirst：是不是你先攻），亮一下結果再開戰 */
function chooseOrder(youFirst) {
  const { result } = rps.value
  if (!result || result.youFirst != null) return
  rps.value = { ...rps.value, result: { ...result, youFirst } }
  rpsTimer = setTimeout(() => launch(lastConfig, youFirst ? 0 : 1), 1500)
}

function startBattle(config) {
  lastConfig = config
  clearTimeout(rpsTimer)
  source.value?.dispose()
  source.value = null
  if (config.first === 'you' || config.first === 'cpu') return launch(config, config.first === 'you' ? 0 : 1)
  rps.value = { round: 1, picked: null, tie: null, result: null }
  stage.value = 'rps'
  window.scrollTo({ top: 0 })
}

function launch(config, firstPlayer) {
  battleLevel = config.level
  source.value = createLocalBattleSource({
    setup: { players: [config.player, opponentSetup(config)], firstPlayer },
    you: 0,
    level: config.level,
    // 開戰當下的角色骰權重；對戰中途改設定不影響這一場
    charWeights: { ...charWeights },
  })
  battleKey.value += 1
  stage.value = 'battle'
  window.scrollTo({ top: 0 })
}

function backToSetup() {
  clearTimeout(rpsTimer)
  source.value?.dispose()
  source.value = null
  stage.value = 'setup'
}

// 對戰中只留導覽列
watch(stage, (s) => { inBattle.value = s === 'battle' }, { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(rpsTimer)
  inBattle.value = false
  source.value?.dispose()
})
</script>

<template>
  <div class="container plakoro-page" :class="{ 'plakoro-page--battle': stage === 'battle' }">
    <header class="plakoro-page__head" :class="{ 'sr-only': stage === 'battle' }">
      <p class="plakoro-page__eyebrow">{{ t('plakoro.eyebrow') }}</p>
      <h1 class="plakoro-page__title">{{ t('plakoro.title') }}</h1>
      <p v-if="stage === 'setup'" class="plakoro-page__desc">{{ t('plakoro.desc') }}</p>
    </header>

    <PlakoroSetup v-if="stage === 'setup'" :preset="typeof preset === 'string' ? preset : ''" @start="startBattle" />
    <RpsDuel
      v-else-if="stage === 'rps'"
      :picked="rps.picked"
      :foe-name="t('plakoro.board.cpu')"
      :round="rps.round"
      :tie="rps.tie"
      :result="rps.result"
      @pick="pickHand"
      @order="chooseOrder"
    >
      <button v-if="!rps.picked" type="button" class="plakoro-page__back" @click="backToSetup">{{ t('plakoro.board.edit') }}</button>
    </RpsDuel>
    <PlakoroBoard
      v-else
      :key="battleKey"
      :source="source"
      @again="startBattle(lastConfig)"
      @edit="backToSetup"
      @finished="(r) => addRecord({ ...r, mode: 'cpu', level: battleLevel })"
    />

    <p class="plakoro-page__disclaimer">{{ t('plakoro.disclaimer') }}</p>
  </div>
</template>

<style scoped>
.plakoro-page { display: flex; flex-direction: column; gap: 18px; }
/* 對戰中版面收窄置中，招式卡與舞台不會被拉得太寬 */
.plakoro-page--battle { max-width: 892px; }
.plakoro-page__eyebrow { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.plakoro-page__title { font-size: 1.7rem; }
.plakoro-page__desc { margin-top: 6px; color: var(--text-secondary); }
.plakoro-page__back { font: inherit; font-size: 0.85rem; font-weight: 700; color: var(--accent-text); background: none; border: none; cursor: pointer; text-decoration: underline; }
.plakoro-page__disclaimer { font-size: 0.78rem; line-height: 1.7; color: var(--text-muted); }
</style>
