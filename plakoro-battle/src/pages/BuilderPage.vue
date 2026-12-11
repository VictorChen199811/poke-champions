<script setup>
// 模擬組骰：不開打，只把寶可夢、招式卡和能量骰配起來。
// 登入後可以用上方的「我的構築」存起來；不用登入也能直接匯出成分享圖。
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PlakoroSetup from '../components/PlakoroSetup.vue'
import BuildImageModal from '../components/BuildImageModal.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { setupFromPlayer, cleanName, BUILD_NAME_MAX } from '../game/account/builds.js'

const { t } = useI18n()
const { pokemonLabel } = usePlakoroText()

/** 分享圖上的標題；沒填就用寶可夢的名字 */
const imageName = ref('')
/** 要匯出成圖片的配置（和我的構築同樣的形狀，只是沒有存起來） */
const exporting = ref(null)
function exportImage(config) {
  const setup = setupFromPlayer(config.player)
  exporting.value = { id: null, name: cleanName(imageName.value) || pokemonLabel(setup.pokemonId), setup }
}
</script>

<template>
  <div class="container builder">
    <header>
      <p class="builder__eyebrow">{{ t('plakoro.eyebrow') }}</p>
      <h1 class="builder__title">{{ t('builder.title') }}</h1>
      <p class="builder__desc">{{ t('builder.desc') }}</p>
    </header>

    <label class="builder__field">
      <span class="builder__label">{{ t('builder.imageName') }}</span>
      <input v-model="imageName" class="builder__input" type="text" :maxlength="BUILD_NAME_MAX" :placeholder="t('account.builds.namePlaceholder')" autocomplete="off">
    </label>

    <PlakoroSetup online :submit-label="t('builder.export')" @start="exportImage" />

    <p class="builder__disclaimer">{{ t('plakoro.disclaimer') }}</p>
    <BuildImageModal :build="exporting" @close="exporting = null" />
  </div>
</template>

<style scoped>
.builder { display: flex; flex-direction: column; gap: 18px; }
.builder__eyebrow { font-size: var(--fs-xs); font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.builder__title { font-size: var(--fs-title); }
.builder__desc { margin-top: 6px; color: var(--text-secondary); line-height: 1.7; }
.builder__field { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 320px; }
.builder__label { font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.builder__input {
  min-height: 44px; padding: 0 12px; width: 100%; font: inherit; font-size: 16px; color: var(--text-primary);
  background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.builder__input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.builder__disclaimer { font-size: var(--fs-sm); line-height: 1.7; color: var(--text-muted); }
</style>
