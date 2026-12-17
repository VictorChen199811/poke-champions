<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import { recognizeOwnScreenshot } from '../utils/screenshotImport'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { useSavedSets } from '../composables/useSavedSets'

/**
 * 從遊戲「選出畫面」截圖讀出自己的 6 隻寶可夢。圖片只在瀏覽器裡處理。
 * 讀完先讓使用者確認（沒把握的格子可以從候補改選），確定後交給組隊建構器填入。
 */
const props = defineProps({
  open: Boolean,
  allPokemon: { type: Array, default: () => [] },
  busy: Boolean,
})
const emit = defineEmits(['close', 'confirm'])

const { t } = useI18n()
const { latestFor } = useSavedSets()
const fileInput = ref(null)
const reading = ref(false)
const error = ref('')
/** [{ pokemon, confident, candidates }] */
const slots = ref([])
const useSets = ref(true)

watch(() => props.open, (open) => {
  if (!open) return
  slots.value = []
  error.value = ''
  useSets.value = true
})

async function onFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || reading.value) return
  reading.value = true
  error.value = ''
  slots.value = []
  try {
    const result = await recognizeOwnScreenshot(file, props.allPokemon)
    if (!result) {
      error.value = t('screenshotTeam.notFound')
      return
    }
    slots.value = result.slots.map((s) => ({ ...s, apiName: s.pokemon?.apiName || '' }))
  } catch (e) {
    console.error('讀取截圖失敗', e)
    error.value = t('screenshotTeam.failed')
  } finally {
    reading.value = false
  }
}

function pokemonFor(slot) {
  return slot.candidates.find((p) => p.apiName === slot.apiName) || null
}

const picked = computed(() => slots.value.map(pokemonFor))
const foundCount = computed(() => picked.value.filter(Boolean).length)
const setCount = computed(() => picked.value.filter((p) => p && latestFor(p)).length)

function confirm() {
  emit('confirm', { pokemon: picked.value, useSets: useSets.value })
}
</script>

<template>
  <BaseModal :open="open" :title="t('screenshotTeam.title')" max-width="520px" :persistent="busy" @close="emit('close')">
    <div class="shot-import">
      <p class="shot-hint">{{ t('screenshotTeam.hint') }}</p>
      <BaseButton icon="add_photo_alternate" :disabled="reading || busy" @click="fileInput?.click()">
        {{ reading ? t('screenshotTeam.reading') : slots.length ? t('screenshotTeam.pickAnother') : t('screenshotTeam.pick') }}
      </BaseButton>
      <input ref="fileInput" type="file" accept="image/*" hidden @change="onFile" />
      <p class="shot-privacy">{{ t('screenshotTeam.privacy') }}</p>
      <p v-if="error" class="shot-error" role="alert">{{ error }}</p>

      <template v-if="slots.length">
        <p class="shot-result" role="status">{{ t('screenshotTeam.found', { n: foundCount }) }}</p>
        <ol class="shot-list">
          <li v-for="(slot, i) in slots" :key="i" class="shot-row" :class="{ unsure: !slot.confident }">
            <span class="shot-num">{{ i + 1 }}</span>
            <img v-if="pokemonFor(slot)" :src="getPokemonImageUrl(pokemonFor(slot))" alt="" />
            <span v-else class="shot-blank" aria-hidden="true">?</span>
            <select v-model="slot.apiName" :aria-label="t('screenshotTeam.slotLabel', { n: i + 1 })">
              <option value="">{{ t('screenshotTeam.none') }}</option>
              <option v-for="p in slot.candidates" :key="p.apiName" :value="p.apiName">{{ localizedName(p) }}</option>
            </select>
            <span v-if="!slot.confident" class="shot-flag">{{ t('screenshotTeam.unsure') }}</span>
          </li>
        </ol>
        <label v-if="setCount" class="shot-check">
          <input v-model="useSets" type="checkbox" />
          <span>{{ t('screenshotTeam.useSets', { n: setCount }) }}</span>
        </label>
        <p class="shot-note">{{ t('screenshotTeam.note') }}</p>
      </template>

      <div class="modal-actions">
        <BaseButton variant="ghost" :disabled="busy" @click="emit('close')">{{ t('common.cancel') }}</BaseButton>
        <BaseButton variant="primary" :disabled="!foundCount || busy || reading" @click="confirm">
          {{ busy ? t('common.loading') : t('screenshotTeam.confirm', { n: foundCount }) }}
        </BaseButton>
      </div>
    </div>
  </BaseModal>
</template>

<style scoped>
.shot-import { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 20px 20px; }
.shot-hint, .shot-privacy, .shot-note { margin: 0; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.5; }
.shot-privacy, .shot-note { font-size: var(--fs-xs); color: var(--text-muted); }
.shot-error { margin: 0; font-size: var(--fs-sm); color: var(--danger); }
.shot-result { margin: 4px 0 0; font-weight: 600; color: var(--text-primary); }
.shot-list { display: flex; flex-direction: column; gap: 6px; width: 100%; margin: 0; padding: 0; list-style: none; }
.shot-row { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-card); }
.shot-row.unsure { border-color: var(--warning); }
.shot-num { width: 18px; font-weight: 700; color: var(--text-muted); text-align: center; }
.shot-row img, .shot-blank { width: 40px; height: 40px; object-fit: contain; flex-shrink: 0; }
.shot-blank { display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
.shot-row select { flex: 1; min-width: 0; min-height: 40px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-glass); color: var(--text-primary); font: inherit; font-size: var(--fs-sm); }
.shot-flag { font-size: var(--fs-xs); font-weight: 600; color: var(--warning); white-space: nowrap; }
.shot-check { display: flex; align-items: center; gap: 8px; font-size: var(--fs-sm); color: var(--text-secondary); cursor: pointer; }
.shot-check input { width: 18px; height: 18px; accent-color: var(--accent); }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; width: 100%; margin-top: 6px; }
</style>
