<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import { readTeamScreens, releaseOcr } from '../utils/teamScreenImport'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { useSavedSets } from '../composables/useSavedSets'

/**
 * 從遊戲「隊伍」畫面截圖（能力、能力值兩個分頁）讀出 6 隻的配置。圖片只在瀏覽器裡處理。
 * 讀完先讓使用者確認（沒把握的格子可以從候補改選），確定後交給組隊建構器填入。
 */
const props = defineProps({
  open: Boolean,
  allPokemon: { type: Array, default: () => [] },
  allItems: { type: Array, default: () => [] },
  busy: Boolean,
})
const emit = defineEmits(['close', 'confirm'])

const LANG_KEY = 'poke-champions-screenshot-lang'
const GAME_LANGS = ['ja', 'zh-TW', 'en']

const { t, locale } = useI18n()
const { latestFor } = useSavedSets()
const fileInput = ref(null)
const reading = ref(false)
const progress = ref(0)
const error = ref('')
/** [{ pokemon, confident, candidates, ability, item, moves, nature, statPoints, apiName }] */
const slots = ref([])
const screens = ref([])
const useSets = ref(true)
const gameLang = ref(initialLang())

function initialLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (GAME_LANGS.includes(saved)) return saved
  } catch { /* 無痕模式等情況讀不到就用網站語言 */ }
  return GAME_LANGS.includes(locale.value) ? locale.value : 'ja'
}

watch(gameLang, (lang) => {
  try { localStorage.setItem(LANG_KEY, lang) } catch { /* 存不了就算了 */ }
})

watch(() => props.open, (open) => {
  if (open) {
    slots.value = []
    screens.value = []
    error.value = ''
    useSets.value = true
  } else if (!reading.value) {
    void releaseOcr()
  }
})
onBeforeUnmount(() => { void releaseOcr() })

async function listOf(fn, apiName) {
  const res = await fn(apiName)
  return Array.isArray(res?.data) ? res.data : []
}

async function onFiles(event) {
  const files = [...(event.target.files || [])].slice(0, 2)
  event.target.value = ''
  if (!files.length || reading.value) return
  reading.value = true
  progress.value = 0
  error.value = ''
  slots.value = []
  screens.value = []
  try {
    const result = await readTeamScreens(files, {
      allPokemon: props.allPokemon,
      allItems: props.allItems,
      gameLang: gameLang.value,
      getMoves: (apiName) => listOf(pokemonRosterApi.getPokemonMoves, apiName),
      getAbilities: (apiName) => listOf(pokemonRosterApi.getPokemonAbilities, apiName),
      onProgress: (step, total) => { progress.value = Math.round((step / total) * 100) },
    })
    if (!result) {
      error.value = t('screenshotTeam.notFound')
      return
    }
    screens.value = result.screens
    slots.value = result.slots.map((s) => ({ ...s, apiName: s.pokemon?.apiName || '' }))
  } catch (e) {
    console.error('讀取截圖失敗', e)
    error.value = t('screenshotTeam.failed')
  } finally {
    reading.value = false
    if (!props.open) void releaseOcr()
  }
}

function pokemonFor(slot) {
  return slot.candidates.find((p) => p.apiName === slot.apiName) || null
}

/** 使用者改選了別隻：招式、特性、能力點都是照原本那隻對出來的，不能沿用 */
function keepsDetails(slot) {
  return Boolean(slot.pokemon) && slot.apiName === slot.pokemon.apiName
}

function detailsFor(slot) {
  const p = pokemonFor(slot)
  if (!p || !keepsDetails(slot)) return null
  const moves = slot.moves.filter(Boolean)
  if (!moves.length && !slot.item && !slot.ability && !slot.statPoints) return null
  return { ability: slot.ability, item: slot.item, moves: slot.moves, nature: slot.nature, statPoints: slot.statPoints }
}

function summary(slot) {
  const d = detailsFor(slot)
  if (!d) return ''
  const parts = []
  if (d.ability) parts.push(localizedName(d.ability))
  if (d.item) parts.push(localizedName(d.item))
  if (d.nature) parts.push(t('pokemon.natures.' + d.nature))
  const moves = d.moves.filter(Boolean).map(localizedName)
  if (moves.length) parts.push(moves.join('／'))
  return parts.join(' · ')
}

const picked = computed(() => slots.value.map(pokemonFor))
const foundCount = computed(() => picked.value.filter(Boolean).length)
/** 截圖沒讀到配置、但有育成論可套用的 */
const setCount = computed(() =>
  slots.value.filter((s) => {
    const p = pokemonFor(s)
    return p && !detailsFor(s) && latestFor(p)
  }).length,
)
const hasAbilityScreen = computed(() => screens.value.includes('ability'))
const hasStatusScreen = computed(() => screens.value.includes('status'))

function confirm() {
  emit('confirm', {
    slots: slots.value.map((s) => {
      const pokemon = pokemonFor(s)
      return pokemon ? { pokemon, details: detailsFor(s) } : null
    }),
    useSets: useSets.value,
  })
}
</script>

<template>
  <BaseModal :open="open" :title="t('screenshotTeam.title')" max-width="560px" :persistent="busy || reading" @close="emit('close')">
    <div class="shot-import">
      <p class="shot-hint">{{ t('screenshotTeam.hint') }}</p>
      <label class="shot-lang">
        <span>{{ t('screenshotTeam.gameLang') }}</span>
        <select v-model="gameLang" :disabled="reading">
          <option value="ja">日本語</option>
          <option value="zh-TW">中文（繁體）</option>
          <option value="en">English</option>
        </select>
      </label>
      <BaseButton icon="add_photo_alternate" :disabled="reading || busy" @click="fileInput?.click()">
        {{ reading ? t('screenshotTeam.reading', { n: progress }) : slots.length ? t('screenshotTeam.pickAnother') : t('screenshotTeam.pick') }}
      </BaseButton>
      <input ref="fileInput" type="file" accept="image/*" multiple hidden @change="onFiles" />
      <p class="shot-privacy">{{ t('screenshotTeam.privacy') }}</p>
      <p v-if="error" class="shot-error" role="alert">{{ error }}</p>

      <template v-if="slots.length">
        <p class="shot-result" role="status">{{ t('screenshotTeam.found', { n: foundCount }) }}</p>
        <p v-if="!hasAbilityScreen" class="shot-note">{{ t('screenshotTeam.missingAbility') }}</p>
        <p v-else-if="!hasStatusScreen" class="shot-note">{{ t('screenshotTeam.missingStatus') }}</p>
        <ol class="shot-list">
          <li v-for="(slot, i) in slots" :key="i" class="shot-row" :class="{ unsure: !slot.confident }">
            <div class="shot-main">
              <span class="shot-num">{{ i + 1 }}</span>
              <img v-if="pokemonFor(slot)" :src="getPokemonImageUrl(pokemonFor(slot))" alt="" />
              <span v-else class="shot-blank" aria-hidden="true">?</span>
              <select v-model="slot.apiName" :aria-label="t('screenshotTeam.slotLabel', { n: i + 1 })">
                <option value="">{{ t('screenshotTeam.none') }}</option>
                <option v-for="p in slot.candidates" :key="p.apiName" :value="p.apiName">{{ localizedName(p) }}</option>
              </select>
              <span v-if="!slot.confident" class="shot-flag">{{ t('screenshotTeam.unsure') }}</span>
            </div>
            <p v-if="summary(slot)" class="shot-detail">{{ summary(slot) }}</p>
            <p v-else-if="pokemonFor(slot) && slot.pokemon && !keepsDetails(slot)" class="shot-detail muted">
              {{ t('screenshotTeam.changedPokemon') }}
            </p>
          </li>
        </ol>
        <label v-if="setCount" class="shot-check">
          <input v-model="useSets" type="checkbox" />
          <span>{{ t('screenshotTeam.useSets', { n: setCount }) }}</span>
        </label>
        <p class="shot-note">{{ t('screenshotTeam.note') }}</p>
      </template>

      <div class="modal-actions">
        <BaseButton variant="ghost" :disabled="busy || reading" @click="emit('close')">{{ t('common.cancel') }}</BaseButton>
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
.shot-lang { display: flex; align-items: center; gap: 8px; font-size: var(--fs-sm); color: var(--text-secondary); }
.shot-lang select, .shot-main select { min-height: 40px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-glass); color: var(--text-primary); font: inherit; font-size: var(--fs-sm); }
.shot-result { margin: 4px 0 0; font-weight: 600; color: var(--text-primary); }
.shot-list { display: flex; flex-direction: column; gap: 6px; width: 100%; margin: 0; padding: 0; list-style: none; }
.shot-row { display: flex; flex-direction: column; gap: 4px; padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-card); }
.shot-row.unsure { border-color: var(--warning); }
.shot-main { display: flex; align-items: center; gap: 8px; }
.shot-num { width: 18px; font-weight: 700; color: var(--text-muted); text-align: center; }
.shot-main img, .shot-blank { width: 40px; height: 40px; object-fit: contain; flex-shrink: 0; }
.shot-blank { display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
.shot-main select { flex: 1; min-width: 0; }
.shot-flag { font-size: var(--fs-xs); font-weight: 600; color: var(--warning); white-space: nowrap; }
.shot-detail { margin: 0 0 2px 26px; font-size: var(--fs-xs); color: var(--text-secondary); line-height: 1.5; }
.shot-detail.muted { color: var(--text-muted); }
.shot-check { display: flex; align-items: center; gap: 8px; font-size: var(--fs-sm); color: var(--text-secondary); cursor: pointer; }
.shot-check input { width: 18px; height: 18px; accent-color: var(--accent); }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; width: 100%; margin-top: 6px; }
</style>
