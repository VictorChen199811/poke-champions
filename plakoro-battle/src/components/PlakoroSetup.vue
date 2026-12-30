<script setup>
// 對戰準備：選寶可夢 → 選 4 張招式 → 配 3 顆能量骰 → 對手設定。PVE 與之後的 PVP 共用。
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from './ui/PkButton.vue'
import PkSegmented from './ui/PkSegmented.vue'
import EnergyPip from './EnergyPip.vue'
import FaceIcon from './FaceIcon.vue'
import PlakoroMoveCard from './PlakoroMoveCard.vue'
import EnergyFace from './EnergyFace.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { playablePokemon, dieFaces, validateDie, db, isEvolutionMove, isMoveSupported, EVOLVES_TO, ENERGY_TYPES, CONVEX_TYPES, CONCAVE_TYPES, FACES, MOVES_PER_BATTLE } from '../engine/index.js'
import cards from '../data/cards.json'
import { charWeights, weightTotal, resetWeights, adjustWeight } from '../game/settings.js'
import { autoDice } from '../game/ai.js'
import { DOUBLE_CHIPS, doubleChipKey, isRealDoubleChip } from '../game/chips.js'
import { energySuccessRate, moveExpectation } from '../game/probability.js'
import { account } from '../game/account/auth.js'
import { userData, saveBuild } from '../game/account/userData.js'
import { checkSetup, setupFromPlayer, cleanName, BUILD_NAME_MAX, MAX_BUILDS } from '../game/account/builds.js'

const props = defineProps({
  /** 指定一開始選好的寶可夢（從圖鑑帶過來） */
  preset: { type: String, default: '' },
  /** 好友對戰時不需要選電腦對手與模擬設定，按鈕文字也不同 */
  online: { type: Boolean, default: false },
  submitLabel: { type: String, default: '' },
  /** 一開始載入的配置（編輯構築時用）；沒給就接著上次的配置 */
  initial: { type: Object, default: null },
  /** 是否把目前的配置記在瀏覽器裡，下次接著用；編輯構築時不記，以免蓋掉對戰用的配置 */
  persist: { type: Boolean, default: true },
  /** 是否顯示「我的構築」（選用、存成構築）；編輯構築的畫面本身不需要 */
  buildBar: { type: Boolean, default: true },
})
const emit = defineEmits(['start'])
const { t, locale } = useI18n()
const { pokemonLabel, pokemonImage, typeLabel, faceLabel, moveLabel } = usePlakoroText()

const STORAGE_KEY = 'plakoro-setup-v1'
const roster = playablePokemon()
const byId = new Map(roster.map((p) => [p.id, p]))

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    // 規則改過之後，舊的存檔可能已經不合法；不合法就整份不用
    const setup = checkSetup(saved)
    return setup ? { ...saved, ...setup } : null
  } catch {
    return null
  }
}

const saved = props.initial ? checkSetup(props.initial) : loadSaved()
const form = reactive({
  pokemonId: saved?.pokemonId ?? roster[0].id,
  moves: saved?.moves ? [...new Set(saved.moves)].slice(0, MOVES_PER_BATTLE) : [],
  dice: saved?.dice ?? null,
  diceManual: !!saved?.diceManual,
  level: ['easy', 'normal', 'hard'].includes(saved?.level) ? saved.level : 'normal',
  opponentId: byId.has(saved?.opponentId) ? saved.opponentId : 'random',
  first: ['you', 'cpu', 'random'].includes(saved?.first) ? saved.first : 'random',
  /** 進化後各階段選的招式卡：{ 寶可夢 id: [招式 id] } */
  stageMoves: saved?.stageMoves && typeof saved.stageMoves === 'object' ? saved.stageMoves : {},
  /** 每進化一次追加的一顆能量骰 */
  extraDice: Array.isArray(saved?.extraDice) ? saved.extraDice : [],
})
try {
  form.extraDice.forEach(validateDie)
} catch {
  form.extraDice = []
}
if (!form.moves.length) form.moves = byId.get(form.pokemonId).moves.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
if (!form.dice) form.dice = autoDice(form.moves)

const pokemon = computed(() => byId.get(form.pokemonId))

// ── 分步驟：一次只顯示一個步驟，上方的步驟列可以隨時跳，不用一路往下捲 ──
const step = ref(props.preset ? 'moves' : 'pokemon')
const rootEl = ref(null)
function goStep(key) {
  step.value = key
  slot.value = null
  // 換步驟後回到這一區的開頭
  nextTick(() => {
    const top = rootEl.value?.getBoundingClientRect().top ?? 0
    if (top < 0) rootEl.value.scrollIntoView({ block: 'start' })
  })
}

// ── 進化 ──
const hasEvolution = (moveIds) => moveIds.some((id) => isEvolutionMove(db.moves.get(id)))
const stagePool = (pokemonId) => cards.moves.filter((m) => m.pokemon === pokemonId && isMoveSupported(m))
/**
 * 帶了「進化機會！」時需要準備的進化階段。
 * 每個階段有自己的招式卡（招式卡只有卡上寫的那隻寶可夢能用），進化後的型態若也帶了「進化機會！」，就還要再準備下一階段。
 */
const stages = computed(() => {
  const out = []
  let current = form.pokemonId
  let moves = form.moves
  while (hasEvolution(moves) && EVOLVES_TO[current]) {
    const next = EVOLVES_TO[current]
    const pool = stagePool(next)
    const chosen = (form.stageMoves[next] ?? []).filter((id) => pool.some((m) => m.id === id))
    out.push({ pokemonId: next, pool, moves: chosen, missing: MOVES_PER_BATTLE - chosen.length })
    current = next
    moves = chosen
  }
  return out
})
/** 新出現的進化階段先幫忙選好前 4 張，並補上追加的能量骰 */
function ensureStages() {
  for (let guard = 0; guard < 3; guard++) {
    const todo = stages.value.find((s) => !form.stageMoves[s.pokemonId])
    if (!todo) break
    form.stageMoves[todo.pokemonId] = todo.pool.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
  }
  stages.value.forEach((s, i) => {
    if (!form.extraDice[i]) form.extraDice[i] = autoDice(s.moves.length ? s.moves : form.moves)[0]
  })
}
function toggleStageMove(pokemonId, id) {
  const list = form.stageMoves[pokemonId] ?? (form.stageMoves[pokemonId] = [])
  const i = list.indexOf(id)
  if (i >= 0) list.splice(i, 1)
  else if (list.length < MOVES_PER_BATTLE) list.push(id)
  ensureStages()
}
/** 全部要配的能量骰：基本 3 顆，加上每進化一次追加的一顆 */
const allDice = computed(() => [...form.dice, ...form.extraDice.slice(0, stages.value.length)])

/** 在步驟 1 點選寶可夢：選好就直接進到選招式 */
function pickPokemon(id) {
  choosePokemon(id)
  goStep('moves')
}

function choosePokemon(id) {
  if (id === form.pokemonId) return
  form.pokemonId = id
  form.moves = byId.get(id).moves.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
  form.diceManual = false
  form.dice = autoDice(form.moves)
  form.extraDice = []
  slot.value = null
  ensureStages()
}

function toggleMove(id) {
  const i = form.moves.indexOf(id)
  if (i >= 0) form.moves.splice(i, 1)
  else if (form.moves.length < MOVES_PER_BATTLE) form.moves.push(id)
  else return
  // 還沒手動改過骰子時，跟著招式重新自動配置
  if (!form.diceManual && form.moves.length) form.dice = autoDice(form.moves)
  ensureStages()
}

// ── 能量骰編輯 ──
// 固定面跟著半顆骰本體：換固定面等於換一個半顆，凸面只能選草火水雷鋼、凹面只能選惡鬥超空。
// 晶片：單能量任選一種，雙能量只能換成實際出過的那幾種。
/** 目前選中的面：{ die, kind: 'fixed'|'single'|'double', index } */
const slot = ref(null)
const isSlot = (die, kind, index) => !!slot.value && slot.value.die === die && slot.value.kind === kind && slot.value.index === index
const pickSlot = (die, kind, index) => {
  slot.value = isSlot(die, kind, index) ? null : { die, kind, index }
}
const fixedLabel = (index) => t(index === 0 ? 'plakoro.fixedConvex' : 'plakoro.fixedConcave')
const slotLabel = computed(() => {
  if (!slot.value) return ''
  const s = slot.value
  if (s.kind === 'fixed') return `${t('plakoro.die', { n: s.die + 1 })} ${fixedLabel(s.index)}`
  return `${t('plakoro.die', { n: s.die + 1 })} ${t(`plakoro.${s.kind}`)} ${s.index + 1}`
})
const pairLabel = (pair) => pair.map(typeLabel).join(' + ')

/** 選中的晶片目前的內容（在選單上標出來）：單能量是類型，雙能量是組合的代號 */
const slotValue = computed(() => {
  const s = slot.value
  const die = s && allDice.value[s.die]
  if (!die) return null
  if (s.kind === 'double') return doubleChipKey(die.double[s.index])
  return die[s.kind][s.index]
})
/** 單能量晶片可選全部類型；固定面只能選該半顆實際有的類型 */
const paletteTypes = computed(() => {
  const s = slot.value
  if (s?.kind !== 'fixed') return ENERGY_TYPES
  return s.index === 0 ? CONVEX_TYPES : CONCAVE_TYPES
})

function setFace(type) {
  const s = slot.value
  if (s?.kind !== 'single' && s?.kind !== 'fixed') return
  if (!paletteTypes.value.includes(type)) return
  allDice.value[s.die][s.kind][s.index] = type
  form.diceManual = true
}
function setDouble(chip) {
  const s = slot.value
  if (s?.kind !== 'double') return
  allDice.value[s.die].double[s.index] = [...chip.pair]
  form.diceManual = true
}

function resetDice() {
  form.dice = autoDice(form.moves)
  form.extraDice = []
  form.diceManual = false
  slot.value = null
  ensureStages()
}

const tally = computed(() => {
  const counts = {}
  for (const die of allDice.value) for (const face of dieFaces(die)) for (const e of face) counts[e] = (counts[e] || 0) + 1
  return Object.entries(counts).sort((a, b) => b[1] - a[1])
})

const rates = computed(() => {
  const out = {}
  for (const m of pokemon.value.moves) out[m.id] = energySuccessRate(form.dice, m.cost)
  // 進化後多了追加的能量骰，成功率用那個階段實際的顆數算
  stages.value.forEach((s, i) => {
    const dice = allDice.value.slice(0, form.dice.length + i + 1)
    for (const m of s.pool) out[m.id] = energySuccessRate(dice, m.cost)
  })
  return out
})

if (props.preset && byId.has(props.preset)) choosePokemon(props.preset)
ensureStages()

const missing = computed(() => MOVES_PER_BATTLE - form.moves.length)
/** 進化階段裡還沒選滿招式的那一個 */
const stageShort = computed(() => stages.value.find((s) => s.missing > 0) ?? null)

// ── 模擬設定：角色骰權重與期望值 ──
const total = computed(() => weightTotal())
const expectations = computed(() =>
  pokemon.value.moves
    .filter((m) => form.moves.includes(m.id))
    .map((m) => ({ move: m, ...moveExpectation(m, form.dice, charWeights) })))
const pct = (rate) => `${Math.round(rate * 100)}%`

/** 步驟列：每一步顯示目前選了什麼，還沒選完的標成提醒 */
const steps = computed(() => [
  { key: 'pokemon', label: t('plakoro.stepPokemon'), value: pokemonLabel(form.pokemonId) },
  {
    key: 'moves',
    label: t('plakoro.stepMoves'),
    value: `${form.moves.length}／${MOVES_PER_BATTLE}`,
    warn: missing.value > 0 || !!stageShort.value,
  },
  { key: 'dice', label: t('plakoro.stepDice'), value: t('plakoro.diceCount', { n: allDice.value.length }) },
  ...(props.online ? [] : [{
    key: 'opponent',
    label: t('plakoro.stepOpponent'),
    value: form.opponentId === 'random' ? t('plakoro.opponentRandom') : pokemonLabel(form.opponentId),
    warn: total.value !== 100,
  }]),
])
const stepIndex = computed(() => steps.value.findIndex((x) => x.key === step.value))
const nextStep = computed(() => steps.value[stepIndex.value + 1] ?? null)

const levelOptions = computed(() => [
  { value: 'easy', label: t('plakoro.levelEasy') },
  { value: 'normal', label: t('plakoro.levelNormal') },
  { value: 'hard', label: t('plakoro.levelHard') },
])
const levelDesc = computed(() => t(`plakoro.level${form.level[0].toUpperCase()}${form.level.slice(1)}Desc`))
const firstOptions = computed(() => [
  // 值沿用 'random'，之前存下來的設定才接得上
  { value: 'random', label: t('plakoro.firstRps') },
  { value: 'you', label: t('plakoro.firstYou') },
  { value: 'cpu', label: t('plakoro.firstCpu') },
])

watch(form, () => {
  if (!props.persist) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(form))
  } catch {
    // 無痕模式等寫不進去時，只是下次不會記住配置
  }
}, { deep: true })

/** 目前的配置，整理成開戰用的形狀 */
const playerSetup = () => ({
  pokemonId: form.pokemonId,
  moves: [...form.moves],
  dice: JSON.parse(JSON.stringify(form.dice)),
  stages: stages.value.map((s) => ({ pokemonId: s.pokemonId, moves: [...s.moves] })),
  extraDice: JSON.parse(JSON.stringify(form.extraDice.slice(0, stages.value.length))),
})
const incomplete = computed(() => missing.value > 0 || !!stageShort.value)

/** 送出配置；還沒配完（不能開始）時回傳 false */
function start() {
  if (incomplete.value || (!props.online && total.value !== 100)) return false
  emit('start', {
    player: playerSetup(),
    opponentId: form.opponentId === 'random' ? null : form.opponentId,
    level: form.level,
    first: form.first,
  })
  return true
}
// 好友對戰的配置時間到了，由外面直接送出當下的配置
defineExpose({ submit: start })

// ── 我的構築：登入後可以選用存好的構築，或把目前的配置存起來 ──
/** 目前套用的是哪一組構築（之後改過配置也還是指著它，方便覆寫） */
const activeBuild = ref('')
const saving = ref(false)
const buildName = ref('')
const buildNote = ref('')
const buildBusy = ref(false)
function applyBuild(b) {
  const s = JSON.parse(JSON.stringify(b.setup))
  form.pokemonId = s.pokemonId
  form.moves = s.moves.slice(0, MOVES_PER_BATTLE)
  form.dice = s.dice
  form.diceManual = true
  form.stageMoves = s.stageMoves
  form.extraDice = s.extraDice
  slot.value = null
  ensureStages()
  activeBuild.value = b.id
  buildNote.value = ''
  saving.value = false
}
function openSave() {
  buildName.value = userData.builds.find((b) => b.id === activeBuild.value)?.name ?? ''
  buildNote.value = ''
  saving.value = true
}
/** 名稱和既有的構築相同時是覆寫那一組 */
const sameName = computed(() => userData.builds.find((b) => b.name === cleanName(buildName.value)) ?? null)
async function saveCurrent() {
  const name = cleanName(buildName.value)
  if (!name || incomplete.value || buildBusy.value) return
  buildBusy.value = true
  try {
    const id = sameName.value?.id
    await saveBuild({ id, name, setup: setupFromPlayer(playerSetup()) })
    activeBuild.value = id ?? userData.builds.find((b) => b.name === name)?.id ?? ''
    saving.value = false
    buildNote.value = t('account.builds.saved', { name })
  } catch (e) {
    buildNote.value = e?.message === 'limit' ? t('account.builds.limit', { n: MAX_BUILDS }) : t('account.saveFailed')
  } finally {
    buildBusy.value = false
  }
}
</script>

<template>
  <div ref="rootEl" class="pk-setup">
    <section v-if="buildBar && account.ready" class="pk-builds" :aria-label="t('account.builds.title')">
      <template v-if="account.user">
        <div class="pk-builds__row">
          <span class="pk-builds__label">{{ t('account.builds.title') }}</span>
          <span v-if="!userData.loaded" class="pk-builds__hint">{{ t('account.loading') }}</span>
          <span v-else-if="!userData.builds.length" class="pk-builds__hint">{{ t('account.builds.emptyShort') }}</span>
          <button
            v-for="b in userData.builds"
            :key="b.id"
            type="button"
            class="pk-builds__chip"
            :class="{ 'pk-builds__chip--on': b.id === activeBuild }"
            :aria-pressed="b.id === activeBuild"
            @click="applyBuild(b)"
          >
            <img :src="pokemonImage(b.setup.pokemonId)" alt="" width="24" height="24">{{ b.name }}
          </button>
          <PkButton v-if="userData.loaded && !saving" size="sm" class="pk-builds__save" @click="openSave">{{ t('account.builds.saveCurrent') }}</PkButton>
        </div>
        <form v-if="saving" class="pk-builds__form" @submit.prevent="saveCurrent">
          <input v-model="buildName" class="pk-builds__input" type="text" :maxlength="BUILD_NAME_MAX" :placeholder="t('account.builds.namePlaceholder')" :aria-label="t('account.builds.name')" autocomplete="off">
          <PkButton size="sm" variant="primary" :disabled="!cleanName(buildName) || incomplete || buildBusy" @click="saveCurrent">{{ sameName ? t('account.builds.overwrite') : t('account.builds.save') }}</PkButton>
          <PkButton size="sm" variant="ghost" @click="saving = false">{{ t('account.cancel') }}</PkButton>
          <span v-if="incomplete" class="pk-builds__hint">{{ t('account.builds.needComplete') }}</span>
        </form>
        <p v-if="buildNote" class="pk-builds__hint" role="status">{{ buildNote }}</p>
      </template>
      <p v-else class="pk-builds__row pk-builds__hint">
        {{ t('account.builds.signInHint') }}
        <RouterLink :to="{ name: 'me', params: { locale } }">{{ t('account.signIn') }} →</RouterLink>
      </p>
    </section>

    <nav class="pk-steps" :aria-label="t('plakoro.stepsLabel')">
      <button
        v-for="(x, i) in steps"
        :key="x.key"
        type="button"
        class="pk-steps__item"
        :class="{ 'pk-steps__item--on': x.key === step, 'pk-steps__item--warn': x.warn }"
        :aria-current="x.key === step ? 'step' : undefined"
        @click="goStep(x.key)"
      >
        <span class="pk-steps__no">{{ i + 1 }}</span>
        <span class="pk-steps__text">
          <span class="pk-steps__label">{{ x.label }}</span>
          <span class="pk-steps__value">{{ x.value }}</span>
        </span>
      </button>
    </nav>

    <section v-show="step === 'pokemon'" class="pk-step" aria-labelledby="pk-step-pokemon">
      <h2 id="pk-step-pokemon" class="sr-only">{{ t('plakoro.stepPokemon') }}</h2>
      <div class="pk-roster" role="radiogroup" :aria-labelledby="'pk-step-pokemon'">
        <button
          v-for="p in roster"
          :key="p.id"
          type="button"
          role="radio"
          class="pk-mon"
          :class="{ 'pk-mon--on': p.id === form.pokemonId }"
          :aria-checked="p.id === form.pokemonId"
          @click="pickPokemon(p.id)"
        >
          <img class="pk-mon__img" :src="pokemonImage(p.id)" alt="" width="52" height="52">
          <span class="pk-mon__name">{{ pokemonLabel(p.id) }}</span>
          <!-- 可對戰的寶可夢 HP 都一樣，卡片上只留屬性與弱點 -->
          <span class="pk-mon__meta">
            <EnergyPip :type="p.type" size="sm" />
            <span class="pk-mon__weak">{{ t('plakoro.weakness') }}</span>
            <EnergyPip :type="p.weakness" size="sm" />
          </span>
        </button>
      </div>
    </section>

    <section v-show="step === 'moves'" class="pk-step" aria-labelledby="pk-step-moves">
      <h2 id="pk-step-moves" class="sr-only">{{ t('plakoro.stepMoves') }}</h2>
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

      <div v-for="s in stages" :key="s.pokemonId" class="pk-stage">
        <h3 class="pk-stage__title">
          <img :src="pokemonImage(s.pokemonId)" alt="" width="40" height="40">
          {{ t('plakoro.evolveStage', { name: pokemonLabel(s.pokemonId) }) }}
        </h3>
        <p class="pk-step__hint" aria-live="polite">{{ t('plakoro.evolveHint', { n: s.moves.length }) }}</p>
        <div class="pk-moves">
          <PlakoroMoveCard
            v-for="m in s.pool"
            :key="m.id"
            :move="m"
            selectable
            :selected="s.moves.includes(m.id)"
            :disabled="!s.moves.includes(m.id) && s.missing === 0"
            :energy-rate="rates[m.id]"
            @select="(id) => toggleStageMove(s.pokemonId, id)"
          />
        </div>
      </div>
    </section>

    <section v-show="step === 'dice'" class="pk-step" aria-labelledby="pk-step-dice">
      <h2 id="pk-step-dice" class="sr-only">{{ t('plakoro.stepDice') }}</h2>
      <p class="pk-step__hint">{{ t('plakoro.diceHint') }}</p>
      <div class="pk-dice">
        <div v-for="(die, d) in allDice" :key="d" class="pk-die">
          <h3 class="pk-die__title">{{ d < form.dice.length ? t('plakoro.die', { n: d + 1 }) : t('plakoro.extraDie', { n: d + 1 }) }}</h3>
          <div class="pk-die__faces">
            <!-- 固定面：換的是半顆骰本體，凸面只有草火水雷鋼、凹面只有惡鬥超空可選 -->
            <button
              v-for="i in [0, 1]"
              :key="'fixed' + i"
              type="button"
              class="pk-face pk-face--fixed"
              :class="{ 'pk-face--on': isSlot(d, 'fixed', i) }"
              :aria-pressed="isSlot(d, 'fixed', i)"
              :aria-label="`${t('plakoro.die', { n: d + 1 })} ${fixedLabel(i)}${t('site.labelSep')}${typeLabel(die.fixed[i])}`"
              @click="pickSlot(d, 'fixed', i)"
            >
              <EnergyFace :energies="[die.fixed[i]]" size="lg" />
              <span class="pk-face__kind">{{ fixedLabel(i) }}</span>
            </button>
            <button
              v-for="i in [0, 1]"
              :key="'single' + i"
              type="button"
              class="pk-face"
              :class="{ 'pk-face--on': isSlot(d, 'single', i) }"
              :aria-pressed="isSlot(d, 'single', i)"
              :aria-label="`${t('plakoro.die', { n: d + 1 })} ${t('plakoro.single')} ${i + 1}${t('site.labelSep')}${typeLabel(die.single[i])}`"
              @click="pickSlot(d, 'single', i)"
            >
              <EnergyFace :energies="[die.single[i]]" size="lg" />
              <span class="pk-face__kind">{{ t('plakoro.single') }}</span>
            </button>
            <!-- 雙能量晶片是一整片換，不能兩半各自改 -->
            <button
              v-for="i in [0, 1]"
              :key="'double' + i"
              type="button"
              class="pk-face"
              :class="{ 'pk-face--on': isSlot(d, 'double', i) }"
              :aria-pressed="isSlot(d, 'double', i)"
              :aria-label="`${t('plakoro.die', { n: d + 1 })} ${t('plakoro.double')} ${i + 1}${t('site.labelSep')}${pairLabel(die.double[i])}`"
              @click="pickSlot(d, 'double', i)"
            >
              <EnergyFace :energies="die.double[i]" size="lg" />
              <span class="pk-face__kind">{{ t('plakoro.double') }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 選了晶片之後，可以換成的選項整排出現在骰子正下方 -->
      <div v-if="slot" class="pk-palette" role="group" :aria-label="t('plakoro.pickEnergy')">
        <span class="pk-palette__label">
          {{ t('plakoro.selectedSlot', { slot: slotLabel }) }}
          <span v-if="slot.kind === 'double'" class="pk-palette__note">{{ t('plakoro.doubleRealOnly', { n: DOUBLE_CHIPS.length }) }}</span>
          <span v-else-if="slot.kind === 'fixed'" class="pk-palette__note">{{ t(slot.index === 0 ? 'plakoro.fixedConvexOnly' : 'plakoro.fixedConcaveOnly') }}</span>
        </span>
        <template v-if="slot.kind !== 'double'">
          <button
            v-for="type in paletteTypes"
            :key="type"
            type="button"
            class="pk-palette__btn"
            :aria-label="typeLabel(type)"
            :aria-pressed="slotValue === type"
            :class="{ 'pk-palette__btn--on': slotValue === type }"
            @click="setFace(type)"
          >
            <EnergyPip :type="type" size="lg" />
          </button>
        </template>
        <template v-else>
          <button
            v-for="chip in DOUBLE_CHIPS"
            :key="chip.key"
            type="button"
            class="pk-palette__btn"
            :aria-label="pairLabel(chip.pair)"
            :aria-pressed="slotValue === chip.key"
            :class="{ 'pk-palette__btn--on': slotValue === chip.key }"
            @click="setDouble(chip)"
          >
            <EnergyFace :energies="chip.pair" size="lg" />
          </button>
        </template>
      </div>
      <div class="pk-tally">
        <span class="pk-tally__label">{{ t('plakoro.energyTally') }}</span>
        <span v-for="[type, n] in tally" :key="type" class="pk-tally__item"><EnergyPip :type="type" size="sm" />{{ n }}</span>
        <PkButton size="sm" @click="resetDice">{{ t('plakoro.autoDice') }}</PkButton>
      </div>
    </section>

    <section v-if="!online" v-show="step === 'opponent'" class="pk-step" aria-labelledby="pk-step-opponent">
      <h2 id="pk-step-opponent" class="sr-only">{{ t('plakoro.stepOpponent') }}</h2>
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

    <details v-if="!online" v-show="step === 'opponent'" class="pk-step pk-settings">
      <summary class="pk-settings__summary">{{ t('plakoro.settings.title') }}</summary>
      <p class="pk-step__hint">{{ t('plakoro.settings.desc') }}</p>
      <div class="pk-weights">
        <div v-for="face in FACES" :key="face" class="pk-weight">
          <span class="pk-weight__name"><FaceIcon :face="face" size="sm" /> {{ faceLabel(face) }}</span>
          <button type="button" class="pk-weight__btn" :disabled="charWeights[face] <= 0" :aria-label="t('plakoro.settings.minus', { face: faceLabel(face) })" @click="adjustWeight(face, -1)">−</button>
          <span class="pk-weight__value">{{ charWeights[face] }}%</span>
          <button type="button" class="pk-weight__btn" :disabled="charWeights[face] >= 100" :aria-label="t('plakoro.settings.plus', { face: faceLabel(face) })" @click="adjustWeight(face, 1)">＋</button>
        </div>
      </div>
      <p class="pk-settings__total" role="status">
        <span :class="{ 'pk-settings__bad': total !== 100 }">{{ t('plakoro.settings.total', { n: total }) }}</span>
        <PkButton size="sm" @click="resetWeights">{{ t('plakoro.settings.reset') }}</PkButton>
      </p>

      <h3 class="pk-settings__h3">{{ t('plakoro.settings.evTitle') }}</h3>
      <div class="pk-ev__wrap">
        <table class="pk-ev">
          <thead>
            <tr>
              <th scope="col">{{ t('plakoro.settings.evMove') }}</th>
              <th scope="col">{{ t('plakoro.settings.evEnergy') }}</th>
              <th scope="col">{{ t('plakoro.settings.evChar') }}</th>
              <th scope="col">{{ t('plakoro.settings.evDamage') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in expectations" :key="e.move.id">
              <th scope="row">{{ moveLabel(e.move) }}</th>
              <td>{{ pct(e.energy) }}</td>
              <td>{{ pct(e.char) }}</td>
              <td>{{ e.damage.toFixed(1) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="pk-step__hint pk-settings__note">{{ t('plakoro.settings.evNote') }}</p>
    </details>

    <!-- 固定在畫面底部：預設配置已經可以開打，不必捲到頁尾才找得到開始鈕 -->
    <div class="pk-start">
      <div class="pk-start__inner">
        <img class="pk-start__img" :src="pokemonImage(pokemon.id)" alt="" width="44" height="44">
        <p class="pk-start__summary">
          <span class="pk-start__name">{{ pokemonLabel(pokemon.id) }}</span>
          <span v-if="missing > 0" class="pk-start__warn" role="status">{{ t('plakoro.needMoves', { n: missing }) }}</span>
          <span v-else-if="stageShort" class="pk-start__warn" role="status">{{ t('plakoro.needStageMoves', { name: pokemonLabel(stageShort.pokemonId), n: stageShort.missing }) }}</span>
          <span v-else-if="!online && total !== 100" class="pk-start__warn" role="status">{{ t('plakoro.settings.needTotal', { n: total }) }}</span>
          <span v-else class="pk-start__ok" role="status">{{ t('plakoro.readyToStart') }}</span>
        </p>
        <PkButton v-if="nextStep" class="pk-start__next" @click="goStep(nextStep.key)">{{ t('plakoro.next') }}</PkButton>
        <PkButton variant="primary" :disabled="incomplete || (!online && total !== 100)" @click="start">{{ submitLabel || t('plakoro.start') }}</PkButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pk-setup { display: flex; flex-direction: column; gap: 12px; scroll-margin-top: 60px; }

.pk-builds { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-builds__row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.pk-builds__label { font-size: var(--fs-md); font-weight: 800; }
.pk-builds__hint { font-size: var(--fs-sm); line-height: 1.6; color: var(--text-secondary); }
.pk-builds__hint a { margin-left: 6px; font-weight: 700; }
.pk-builds__chip {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 36px; padding: 0 12px 0 6px;
  font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary);
  background: var(--bg-glass); border: 1px solid var(--border); border-radius: 999px; cursor: pointer;
}
.pk-builds__chip img { flex: none; width: 24px; height: 24px; object-fit: contain; background: #fff; border-radius: 50%; }
.pk-builds__chip:hover { color: var(--text-primary); border-color: var(--border-light); }
.pk-builds__chip:focus-visible, .pk-builds__input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-builds__chip--on { color: var(--text-primary); border-color: var(--accent); background: var(--accent-soft); }
.pk-builds__save { margin-left: auto; }
.pk-builds__form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.pk-builds__input {
  flex: 1 1 180px; min-width: 0; max-width: 320px; height: 36px; padding: 0 10px; font: inherit; font-size: 16px;
  color: var(--text-primary); background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}

.pk-steps { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
.pk-steps__item {
  display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 52px; padding: 6px 10px; text-align: left;
  font: inherit; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
}
.pk-steps__item:hover { background: var(--bg-card-hover); }
.pk-steps__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-steps__item--on { color: var(--text-primary); border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent) inset; }
.pk-steps__no {
  flex: none; display: inline-flex; align-items: center; justify-content: center; width: 1.5rem; height: 1.5rem;
  font-size: var(--fs-sm); font-weight: 800; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 50%;
}
.pk-steps__item--on .pk-steps__no { color: var(--on-accent); background: var(--accent-strong); border-color: transparent; }
.pk-steps__item--warn .pk-steps__value { color: var(--warning); }
.pk-steps__text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.pk-steps__label { font-size: var(--fs-md); font-weight: 800; white-space: nowrap; }
.pk-steps__value { font-size: var(--fs-xs); color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 480px) {
  .pk-steps__item { flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px; text-align: center; }
  .pk-steps__text { align-items: center; max-width: 100%; }
  .pk-steps__label { font-size: var(--fs-sm); }
}
.pk-step { padding: 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pk-step__title { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; font-size: var(--fs-lg); }
.pk-step__no {
  display: inline-flex; align-items: center; justify-content: center; width: 1.6rem; height: 1.6rem;
  font-size: var(--fs-md); font-weight: 800; color: var(--on-accent); background: var(--accent-strong); border-radius: 50%;
}
.pk-step__hint { margin-bottom: 12px; font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); }

.pk-roster { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; }
.pk-mon {
  display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 4px;
  font: inherit; color: var(--text-primary); background: var(--bg-glass);
  border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
}
.pk-mon:hover { background: var(--bg-card-hover); }
.pk-mon:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-mon--on { border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent) inset; }
.pk-mon__img { width: 52px; height: 52px; object-fit: contain; background: #fff; border-radius: 12px; }
.pk-mon__name { font-weight: 700; font-size: var(--fs-md); line-height: 1.3; }
.pk-mon__weak { margin-left: 4px; }
.pk-mon__meta { display: flex; align-items: center; gap: 4px; font-size: var(--fs-xs); color: var(--text-secondary); }

.pk-moves { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }

.pk-stage { margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--border-light); }
.pk-stage__title { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: var(--fs-base); }
.pk-stage__title img { width: 40px; height: 40px; object-fit: contain; background: #fff; border-radius: 8px; }

.pk-dice { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.pk-die { min-width: 0; padding: 8px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-die__title { margin-bottom: 8px; font-size: var(--fs-md); color: var(--text-secondary); }
.pk-die__faces { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.pk-face {
  display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0; padding: 6px 2px;
  font: inherit; color: var(--text-muted); background: transparent;
  border: 1px solid var(--border); border-radius: var(--radius-xs);
}
button.pk-face { cursor: pointer; }
button.pk-face:focus-visible, .pk-palette__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-face--on { border-color: var(--accent); background: var(--accent-soft); }
/* 不能換的固定面：虛線框、淡一點，和可以點的晶片分開 */
.pk-face--fixed:not(.pk-face--on) { border-style: dashed; }
.pk-face__kind { font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; }


.pk-palette { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; padding: 10px; background: var(--accent-soft); border: 1px solid var(--accent); border-radius: var(--radius-sm); }
.pk-palette__label { flex-basis: 100%; font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); }
.pk-palette__note { display: block; margin-top: 2px; font-size: var(--fs-xs); font-weight: 500; color: var(--text-muted); }
.pk-palette__btn { padding: 4px; background: transparent; border: 1px solid var(--border); border-radius: var(--radius-xs); cursor: pointer; }
.pk-palette__btn:disabled { opacity: 0.3; cursor: not-allowed; }
.pk-palette__btn--on { border-color: var(--accent); background: var(--accent-soft); }
.pk-palette__btn:hover:not(:disabled) { border-color: var(--border-light); background: var(--bg-card-hover); }

.pk-tally { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; font-size: var(--fs-md); }
.pk-tally__label { font-weight: 600; color: var(--text-secondary); }
.pk-tally__item { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-variant-numeric: tabular-nums; }
.pk-tally > :last-child { margin-left: auto; }

.pk-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
.pk-field { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.pk-field__label { font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.pk-field__desc { font-size: var(--fs-sm); color: var(--text-muted); }
.pk-select {
  width: 100%; max-width: 260px; padding: 8px 10px; font: inherit; font-size: 16px;
  color: var(--text-primary); background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: var(--radius-xs);
}

.pk-settings__summary { cursor: pointer; font-size: var(--fs-lg); font-weight: 800; }
.pk-settings[open] .pk-settings__summary { margin-bottom: 10px; }
.pk-weights { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.pk-weight { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); }
.pk-weight__name { flex: 1; font-size: var(--fs-md); font-weight: 700; }
.pk-weight__value { min-width: 3.2em; text-align: center; font-weight: 800; font-variant-numeric: tabular-nums; }
.pk-weight__btn {
  width: 36px; height: 36px; font: inherit; font-size: var(--fs-lg); font-weight: 800; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-xs); cursor: pointer;
}
.pk-weight__btn:disabled { opacity: 0.4; cursor: not-allowed; }
.pk-weight__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-settings__total { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 12px; font-weight: 700; }
.pk-settings__bad { color: var(--warning); }
.pk-settings__h3 { margin: 18px 0 8px; font-size: var(--fs-base); }
.pk-settings__note { margin: 8px 0 0; }
.pk-ev__wrap { overflow-x: auto; }
.pk-ev { width: 100%; border-collapse: collapse; font-size: var(--fs-md); }
.pk-ev th, .pk-ev td { padding: 8px 10px; text-align: right; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pk-ev th:first-child { text-align: left; white-space: normal; }
.pk-ev thead th { font-size: var(--fs-xs); color: var(--text-muted); }

.pk-start {
  position: sticky; bottom: 0; z-index: 4; margin: 0 -16px; padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  background: var(--bg-secondary); border-top: 1px solid var(--border-light);
}
.pk-start__inner { display: flex; align-items: center; gap: 12px; }
.pk-start__img { flex: none; width: 44px; height: 44px; object-fit: contain; background: #fff; border-radius: 10px; }
.pk-start__summary { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; }
.pk-start__name { font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pk-start__warn { font-size: var(--fs-sm); color: var(--warning); }
.pk-start__ok { font-size: var(--fs-sm); color: var(--text-secondary); }
.pk-start :deep(.pk-btn) { flex: none; min-height: 48px; padding: 0 20px; }
@media (max-width: 420px) {
  .pk-start__inner { gap: 8px; }
  .pk-start :deep(.pk-btn) { padding: 0 14px; }
}
@media (min-width: 1132px) {
  .pk-start { margin: 0; border: 1px solid var(--border-light); border-bottom: 0; border-radius: var(--radius) var(--radius) 0 0; }
}
</style>
