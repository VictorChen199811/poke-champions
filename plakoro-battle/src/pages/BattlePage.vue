<script setup>
// PLAKORO 對戰頁：準備 → 對戰。這裡負責建立「對戰來源」，目前只有本機對電腦的版本。
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import PlakoroSetup from '../components/PlakoroSetup.vue'
import PlakoroBoard from '../components/PlakoroBoard.vue'
import { createLocalBattleSource } from '../game/battleSource.js'
import { randomSetup, autoDice } from '../game/ai.js'
import { playablePokemon, isEvolutionMove, MOVES_PER_BATTLE } from '../engine/index.js'
import { charWeights } from '../game/settings.js'

const { t } = useI18n()
// 從圖鑑按「用這隻對戰」過來時，網址會帶 ?pokemon=
const preset = useRoute().query.pokemon

const stage = ref('setup') // setup | battle
const source = shallowRef(null)
const battleKey = ref(0)
let lastConfig = null

function opponentSetup(config) {
  if (!config.opponentId) return randomSetup(Math.random, config.player.pokemonId)
  const pokemon = playablePokemon().find((p) => p.id === config.opponentId)
  // 電腦對手不走進化路線
  const moves = pokemon.moves.filter((m) => !isEvolutionMove(m)).map((m) => m.id)
  while (moves.length > MOVES_PER_BATTLE) moves.splice(Math.floor(Math.random() * moves.length), 1)
  return { pokemonId: pokemon.id, moves, dice: autoDice(moves) }
}

function startBattle(config) {
  lastConfig = config
  source.value?.dispose()
  const firstPlayer = config.first === 'you' ? 0 : config.first === 'cpu' ? 1 : Math.random() < 0.5 ? 0 : 1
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
  source.value?.dispose()
  source.value = null
  stage.value = 'setup'
}

onBeforeUnmount(() => source.value?.dispose())
</script>

<template>
  <div class="container plakoro-page">
    <header class="plakoro-page__head" :class="{ 'sr-only': stage === 'battle' }">
      <p class="plakoro-page__eyebrow">{{ t('plakoro.eyebrow') }}</p>
      <h1 class="plakoro-page__title">{{ t('plakoro.title') }}</h1>
      <p v-if="stage === 'setup'" class="plakoro-page__desc">{{ t('plakoro.desc') }}</p>
    </header>

    <PlakoroSetup v-if="stage === 'setup'" :preset="typeof preset === 'string' ? preset : ''" @start="startBattle" />
    <PlakoroBoard
      v-else
      :key="battleKey"
      :source="source"
      @again="startBattle(lastConfig)"
      @edit="backToSetup"
    />

    <p class="plakoro-page__disclaimer">{{ t('plakoro.disclaimer') }}</p>
  </div>
</template>

<style scoped>
.plakoro-page { display: flex; flex-direction: column; gap: 18px; }
.plakoro-page__eyebrow { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.plakoro-page__title { font-size: 1.7rem; }
.plakoro-page__desc { margin-top: 6px; color: var(--text-secondary); }
.plakoro-page__disclaimer { font-size: 0.78rem; line-height: 1.7; color: var(--text-muted); }
</style>
