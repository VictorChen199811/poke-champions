<script setup>
/**
 * 預覽、長按儲存、下載與系統分享共用同一份 PNG。
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import SegmentedControl from './ui/SegmentedControl.vue'
import { buildCardMembers, teamWeaknesses, shareCardFileName } from '../utils/teamShareCard'
import { loadCardArt, renderCardBlob, downloadImageBlob, imageShareData } from '../utils/shareCardImage'
import { trackEvent } from '../utils/analytics'
import { nativeShare, withShareSource } from '../utils/share'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** 隊伍成員：{ pokemon, displayPokemon?, types, ability, nature, statPoints, moves, heldItem } */
  members: { type: Array, default: () => [] },
  /** 預填的隊伍名稱（已分享的隊伍有；本機隊伍沒有） */
  initialTitle: { type: String, default: '' },
  /** 預填的チームID（租借代碼）；使用者可以清掉 */
  initialTeamId: { type: String, default: '' },
  /** 'singles' | 'doubles' | ''（不知道就不顯示） */
  battleFormat: { type: String, default: '' },
  /** 只有公開且未過期的隊伍可選擇附加連結。 */
  shareUrl: { type: String, default: '' },
})
const emit = defineEmits(['close'])

const { t, locale } = useI18n()
const layout = ref('arena')
const layouts = computed(() => [
  { value: 'arena', label: t('teamShareCard.arena') },
  { value: 'poster', label: t('teamShareCard.poster') },
])

const TITLE_MAX = 30
const TEAM_ID_MAX = 20

const title = ref('')
const teamId = ref('')
const status = ref('idle') // idle | working | ready | error
const previewUrl = ref('')
const saving = ref(false)
let artwork = null
const blob = shallowRef(null)
const includeLink = ref(false)
const feedback = ref('')
const imageOnly = computed(() => imageShareData(blob.value, shareCardFileName()))
const withLink = computed(() => props.shareUrl && imageShareData(blob.value, shareCardFileName(),
  withShareSource(props.shareUrl, 'native', 'team')))
watch(() => props.shareUrl, () => { includeLink.value = false })
watch(withLink, data => { if (!data) includeLink.value = false })
let runId = 0
let debounceTimer = null

const cardMembers = computed(() => buildCardMembers(props.members))
const memberCount = computed(() => cardMembers.value.filter(Boolean).length)
const weaknesses = computed(() => teamWeaknesses(cardMembers.value))
const cardTitle = computed(() => title.value.trim() || t('teamShareCard.defaultTitle'))
const formatLabel = computed(() => {
  if (props.battleFormat === 'doubles') return t('teamShare.listPage.tagDoubles')
  if (props.battleFormat === 'singles') return t('teamShare.listPage.tagSingles')
  return ''
})

function setPreview(nextBlob) {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  blob.value = nextBlob
  previewUrl.value = nextBlob ? URL.createObjectURL(nextBlob) : ''
}

async function generate() {
  clearTimeout(debounceTimer)
  feedback.value = ''
  const run = ++runId
  status.value = 'working'
  try {
    // 同一隊伍修改文字或切版時，共用尚在載入或已解碼的圖片。
    artwork ??= loadCardArt(cardMembers.value)
    const images = await artwork
    if (run !== runId) return
    const nextBlob = await renderCardBlob({
      layout: layout.value, members: cardMembers.value, ...images,
      title: cardTitle.value, teamId: teamId.value.trim(), formatLabel: formatLabel.value,
      weaknesses: weaknesses.value, locale: locale.value, t,
    })
    if (run !== runId) return
    setPreview(nextBlob)
    status.value = 'ready'
  } catch (err) {
    if (run !== runId) return
    artwork = null
    console.error('share card render failed', err)
    status.value = 'error'
  }
}

watch([() => props.open, () => props.open && cardMembers.value], ([open], [wasOpen]) => {
  artwork = null
  clearTimeout(debounceTimer)
  setPreview(null)
  if (!open) {
    runId++
    status.value = 'idle'
    return
  }
  if (!wasOpen) {
    includeLink.value = false
    layout.value = 'arena'
    title.value = props.initialTitle.slice(0, TITLE_MAX)
    teamId.value = props.initialTeamId.slice(0, TEAM_ID_MAX)
  }
  generate()
}, { immediate: true })

// 輸入時立即停用儲存，等停手再產圖，避免存到上一版。
function scheduleEdit() {
  feedback.value = ''
  runId++
  status.value = 'working'
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(generate, 350)
}

async function save(useNative) {
  if (!blob.value || status.value !== 'ready' || saving.value) return
  const run = runId
  const count = memberCount.value
  const delivery = useNative ? (includeLink.value ? 'native_link' : 'native_file') : 'download'
  saving.value = true
  feedback.value = ''
  try {
    const result = useNative
      ? await nativeShare(includeLink.value ? withLink.value : imageOnly.value)
      : downloadImageBlob(blob.value, shareCardFileName())
    if (result === 'cancelled') return
    if (result === 'unsupported') {
      if (run === runId) feedback.value = 'shareFailed'
      return
    }
    trackEvent('team_share', { method: 'share_card', delivery, member_count: count })
    if (run === runId && result === 'downloaded') feedback.value = 'downloadRequested'
  } catch {
    if (run === runId) feedback.value = 'downloadFailed'
  } finally {
    saving.value = false
  }
}

function close() {
  emit('close')
}

onBeforeUnmount(() => {
  clearTimeout(debounceTimer)
  runId++
  setPreview(null)
})
</script>

<template>
  <BaseModal :open="open" :title="t('teamShareCard.modalTitle')" max-width="720px" @close="close">
    <div class="scm">
      <SegmentedControl
        v-model="layout" :options="layouts" :aria-label="t('teamShareCard.layout')"
        class="scm-layout" stretch @change="generate"
      />
      <div class="scm-preview" :class="{ 'is-working': status === 'working' }" aria-live="polite">
        <img v-if="previewUrl" :src="previewUrl" class="scm-preview-img" :alt="t('teamShareCard.previewAlt', { title: cardTitle })" />
        <div v-if="status === 'working'" class="scm-overlay">
          <span translate="no" class="material-symbols-rounded scm-spin" aria-hidden="true">progress_activity</span>
          {{ t('teamShareCard.generating') }}
        </div>
        <div v-else-if="status === 'error'" class="scm-overlay scm-overlay-error" role="alert">
          <span>{{ t('teamShareCard.error') }}</span>
          <BaseButton size="sm" icon="refresh" @click="generate">{{ t('teamShareCard.retry') }}</BaseButton>
        </div>
      </div>

      <div class="scm-fields" @input="scheduleEdit">
        <label class="scm-field">
          <span class="scm-label">{{ t('teamShareCard.titleLabel') }}</span>
          <input v-model="title" class="scm-input" type="text" :maxlength="TITLE_MAX" :placeholder="t('teamShareCard.defaultTitle')" />
        </label>
        <label class="scm-field scm-field-id">
          <span class="scm-label">{{ t('teamShareCard.teamIdLabel') }}</span>
          <input v-model="teamId" class="scm-input" type="text" :maxlength="TEAM_ID_MAX" autocapitalize="characters" autocomplete="off" spellcheck="false" />
        </label>
      </div>

      <label v-if="imageOnly && withLink" class="scm-option">
        <input type="checkbox" v-model="includeLink" :disabled="saving" />
        {{ t('teamShareCard.includeLink') }}
      </label>
      <p class="scm-hint">{{ t('teamShareCard.hint') }}</p>
      <p v-if="feedback" role="status" class="scm-hint">{{ t('teamShareCard.' + feedback) }}</p>
    </div>

    <template #footer>
      <BaseButton variant="ghost" @click="close">{{ t('common.close') }}</BaseButton>
      <BaseButton v-if="imageOnly" icon="ios_share" :disabled="status !== 'ready' || saving" @click="save(true)">
        {{ t('teamShareCard.shareImage') }}
      </BaseButton>
      <BaseButton variant="primary" icon="download" :disabled="status !== 'ready' || saving" @click="save(false)">
        {{ t('teamShareCard.save') }}
      </BaseButton>
    </template>
  </BaseModal>
</template>

<style scoped>
.scm { display: flex; flex-direction: column; gap: 14px; padding: 16px 20px 20px; }
.scm-layout { align-self: center; }
@media (max-width: 768px) {
  .scm-layout { align-self: stretch; }
  .scm-layout :deep(.segment) { white-space: normal; }
}

.scm-preview {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-md, 10px);
  background: #14162e;
  overflow: hidden;
}
.scm-preview-img { display: block; width: 100%; height: 100%; }
.scm-preview.is-working .scm-preview-img { opacity: 0.45; }
.scm-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
  color: #f1f2fb;
  font-size: 0.9rem;
  text-align: center;
}
.scm-overlay-error { background: rgba(20, 22, 46, 0.88); }
.scm-spin { font-size: 28px; animation: scm-spin 1s linear infinite; }
@keyframes scm-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .scm-spin { animation: none; } }

.scm-fields { display: flex; gap: 12px; flex-wrap: wrap; }
.scm-field { flex: 2 1 220px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.scm-field-id { flex: 1 1 160px; }
.scm-label { font-size: 0.8rem; font-weight: 600; color: var(--text-secondary); }
.scm-input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm, 8px);
  background: var(--bg-input, var(--bg-card));
  color: var(--text-primary);
  /* 16px 以上，避免 iOS 聚焦時自動放大 */
  font-size: 16px;
  font-family: inherit;
}
.scm-input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.scm-option { display: flex; gap: 8px; align-items: center; font-size: var(--fs-sm); }
.scm-hint { margin: 0; font-size: 0.8rem; color: var(--text-muted); }
</style>
