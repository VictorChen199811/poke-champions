<script setup>
// 招式詳情彈窗：圖鑑頁點招式卡時打開。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import PkModal from './ui/PkModal.vue'
import PkButton from './ui/PkButton.vue'
import EnergyPip from './EnergyPip.vue'
import FaceIcon from './FaceIcon.vue'
import RichText from './RichText.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { faceGroupRate } from '../game/probability.js'
import { charWeights } from '../game/settings.js'

const props = defineProps({
  /** 要顯示的招式；null 表示關閉 */
  move: { type: Object, default: null },
})
defineEmits(['close'])

const { t, locale } = useI18n()
const text = usePlakoroText()
const percent = (faces) => Math.round(faceGroupRate(faces, charWeights) * 100)
const title = computed(() => (props.move ? text.moveLabel(props.move) : ''))
</script>

<template>
  <PkModal :open="!!move" :title="title" @close="$emit('close')">
    <template v-if="move">
      <dl class="md">
        <div v-if="locale !== 'ja'" class="md__row">
          <dt>{{ t('dex.detail.original') }}</dt>
          <dd lang="ja">{{ move.nameJa }}</dd>
        </div>
        <div v-if="move.type" class="md__row">
          <dt>{{ t('dex.detail.type') }}</dt>
          <dd><EnergyPip :type="move.type" size="sm" /> {{ text.typeLabel(move.type) }}</dd>
        </div>
        <div v-if="move.cost.length" class="md__row">
          <dt>{{ t('dex.detail.cost') }}</dt>
          <dd><EnergyPip v-for="(c, i) in move.cost" :key="i" :type="c" size="sm" /> {{ t('dex.detail.costCount', { n: move.cost.length }) }}</dd>
        </div>
        <div class="md__row">
          <dt>{{ t('dex.detail.damage') }}</dt>
          <dd class="md__damage">{{ move.damage ?? t('plakoro.noDamage') }}</dd>
        </div>
        <div class="md__row">
          <dt>{{ t('dex.detail.usableBy') }}</dt>
          <dd>{{ text.pokemonLabel(move.pokemon) }}</dd>
        </div>
        <div class="md__row">
          <dt>{{ t('dex.detail.source') }}</dt>
          <dd>
            <span v-for="p in move.products" :key="p" class="md__source">{{ text.productLabel(p) }}</span>
          </dd>
        </div>
        <div v-if="move.baseEffects.length" class="md__row md__row--block">
          <dt>{{ t('plakoro.baseEffect') }}</dt>
          <dd><RichText :text="text.effectsText(move.baseEffects)" /></dd>
        </div>
        <div class="md__row md__row--block">
          <dt>{{ t('plakoro.diceEffect') }}</dt>
          <dd>
            <p v-for="(g, i) in move.dice" :key="i" class="md__group">
              <span class="md__faces"><FaceIcon v-for="(face, j) in g.faces" :key="j" :face="face" /><span class="md__pct">{{ percent(g.faces) }}%</span></span>
              <RichText :text="text.effectsText(g.effects)" />
            </p>
          </dd>
        </div>
      </dl>
      <div class="md__actions">
        <PkButton @click="$emit('close')">{{ t('site.close') }}</PkButton>
      </div>
    </template>
  </PkModal>
</template>

<style scoped>
.md { display: flex; flex-direction: column; gap: 10px; }
.md__row { display: grid; grid-template-columns: 7.5em 1fr; gap: 10px; align-items: center; font-size: var(--fs-base); }
.md__row--block { grid-template-columns: 1fr; gap: 4px; padding-top: 10px; border-top: 1px solid var(--border); }
.md__row dt { font-size: var(--fs-sm); font-weight: 700; color: var(--text-muted); }
.md__row dd { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; }
.md__row--block dd { display: block; }
.md__damage { font-size: var(--fs-xl); font-weight: 800; color: var(--accent-text); }
.md__source { display: block; width: 100%; }
.md__group { margin-top: 6px; line-height: 1.55; color: var(--text-secondary); }
.md__faces { display: block; }
.md__pct { font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); }
.md__actions { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
