<script setup>
// 把一組構築匯出成分享圖：開啟時產生圖片，可以下載，手機上可以直接分享。
import { ref, watch, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import PkModal from './ui/PkModal.vue'
import PkButton from './ui/PkButton.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { db, dieFaces, WEAKNESS_BONUS, isEvolutionMove } from '../engine/index.js'
import { energySuccessRate } from '../game/probability.js'
import { diceImage, pokemonDicePhotoFile, pokemonDiceImage } from '../game/dice.js'
import { renderBuildImage, imageFontStack } from '../game/buildImage.js'
import { SITE_URL } from '../links.js'

const props = defineProps({
  /** 要匯出的構築 { id, name, setup }；null 表示關閉 */
  build: { type: Object, default: null },
})
const emit = defineEmits(['close'])

const { t, locale } = useI18n()
const { pokemonLabel, moveLabel, typeLabel, effectsText } = usePlakoroText()

const url = ref('')
const blob = ref(null)
const failed = ref(false)
const canShare = ref(false)

const tb = (key, params) => t(`account.builds.image.${key}`, params)

function imageData(build) {
  const { setup } = build
  const p = db.pokemon.get(setup.pokemonId)
  const photo = pokemonDicePhotoFile(p.id)
  const moves = setup.moves.map((id) => db.moves.get(id)).filter(Boolean).map((m) => {
    const rolls = m.cost.length > 0 && !isEvolutionMove(m)
    const rate = rolls ? energySuccessRate(setup.dice, m.cost) : null
    return {
      name: moveLabel(m),
      type: m.type ?? null,
      cost: m.cost,
      damage: String(m.damage ?? t('plakoro.noDamage')),
      baseText: m.baseEffects.length ? effectsText(m.baseEffects) : '',
      groups: m.dice.map((g) => ({ faces: g.faces, text: effectsText(g.effects) })),
      rate,
      rateText: rate === null ? '' : `${(rate * 100).toFixed(1)}%`,
    }
  })
  const dice = [
    ...setup.dice.map((die, i) => ({ label: tb('die', { n: i + 1 }), faces: dieFaces(die) })),
    ...(setup.extraDice ?? []).map((die, i) => ({ label: tb('extraDie', { n: i + 1 }), faces: dieFaces(die) })),
  ]
  const host = new URL(SITE_URL).host
  return {
    title: 'Poké PLAKORO',
    subtitle: build.name,
    logo: `${import.meta.env.BASE_URL}icon-512.png`,
    qrUrl: `${SITE_URL}${import.meta.env.BASE_URL}${locale.value}/`,
    pokemon: {
      name: pokemonLabel(p.id),
      hp: p.hp,
      image: photo ? diceImage(photo) : pokemonDiceImage(p.id),
      type: p.type,
      typeText: tb('typeText', { type: typeLabel(p.type) }),
      weakness: p.weakness,
      weaknessTitle: tb('weaknessTitle', { type: typeLabel(p.weakness), n: WEAKNESS_BONUS }),
      weaknessDesc: tb('weaknessDesc', { type: typeLabel(p.weakness), n: WEAKNESS_BONUS }),
    },
    moves,
    dice,
    label: tb('label'),
    sectionMoves: tb('sectionMoves'),
    sectionDice: tb('sectionDice'),
    rows: [tb('rowFixed'), tb('rowSingle'), tb('rowDouble')],
    rateLabel: tb('rateLabel'),
    scan: tb('scan'),
    url: host,
    footer: tb('footer'),
  }
}

function clear() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
  blob.value = null
  failed.value = false
}

let token = 0
async function render(build) {
  clear()
  if (!build) return
  const mine = ++token
  try {
    await document.fonts?.ready
    const lang = locale.value
    const fontFamily = imageFontStack(lang, getComputedStyle(document.body).fontFamily || 'sans-serif')
    const canvas = await renderBuildImage(imageData(build), { fontFamily, lang })
    const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (mine !== token) return
    if (!out) throw new Error('toBlob')
    blob.value = out
    url.value = URL.createObjectURL(out)
    canShare.value = !!navigator.canShare?.({ files: [file()] })
  } catch {
    if (mine === token) failed.value = true
  }
}
watch(() => props.build, render, { immediate: true })
onBeforeUnmount(clear)

const fileName = () => `plakoro-${props.build?.setup.pokemonId ?? 'build'}-${(props.build?.name ?? '').replace(/[\\/:*?"<>|\s]+/g, '_')}.png`
const file = () => new File([blob.value], fileName(), { type: 'image/png' })

async function share() {
  try {
    await navigator.share({ files: [file()], title: props.build.name })
  } catch {
    // 使用者取消分享時什麼都不做
  }
}
</script>

<template>
  <PkModal :open="!!build" :title="tb('title')" @close="emit('close')">
    <div class="bim">
      <p v-if="failed" class="bim__error" role="alert">{{ tb('failed') }}</p>
      <p v-else-if="!url" class="bim__hint" role="status">{{ tb('rendering') }}</p>
      <template v-else>
        <img class="bim__img" :src="url" :alt="build?.name">
        <div class="bim__actions">
          <a class="bim__download" :href="url" :download="fileName()">{{ tb('download') }}</a>
          <PkButton v-if="canShare" @click="share">{{ tb('share') }}</PkButton>
        </div>
        <p class="bim__hint">{{ tb('hint') }}</p>
      </template>
    </div>
  </PkModal>
</template>

<style scoped>
.bim { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.bim__img { display: block; width: 100%; height: auto; border: 1px solid var(--border); border-radius: var(--radius-sm); }
.bim__actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.bim__download {
  display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 18px;
  font-weight: 700; color: #fff; text-decoration: none; background: var(--accent-strong); border-radius: var(--radius-sm);
}
.bim__download:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.bim__hint { font-size: var(--fs-sm); color: var(--text-secondary); text-align: center; }
.bim__error { font-weight: 700; color: var(--warning); }
</style>
