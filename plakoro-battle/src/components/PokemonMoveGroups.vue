<script setup>
// 一隻寶可夢的全部招式，依取得來源分組。圖鑑的詳情頁與比較模式共用。
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PlakoroMoveCard from './PlakoroMoveCard.vue'
import MoveDetailModal from './MoveDetailModal.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'

defineProps({
  pokemon: { type: Object, required: true },
  /** 比較模式下欄位較窄，卡片排成單欄 */
  narrow: { type: Boolean, default: false },
})
const { t } = useI18n()
const text = usePlakoroText()
const opened = ref(null)
</script>

<template>
  <div class="mg">
    <section v-for="g in pokemon.groups" :key="g.key" class="mg__group">
      <h3 class="mg__title">
        <span>{{ g.products.map(text.productLabel).join(' ／ ') }}</span>
        <span class="mg__count">{{ t('dex.cards', { n: g.moves.length }) }}</span>
      </h3>
      <div class="mg__grid" :class="{ 'mg__grid--narrow': narrow }">
        <PlakoroMoveCard v-for="m in g.moves" :key="m.id" :move="m" selectable @select="opened = m" />
      </div>
    </section>
    <MoveDetailModal :move="opened" @close="opened = null" />
  </div>
</template>

<style scoped>
.mg { display: flex; flex-direction: column; gap: 18px; }
.mg__title { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 8px; font-size: var(--fs-base); }
.mg__count { flex: none; font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
.mg__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.mg__grid--narrow { grid-template-columns: 1fr; }
</style>
