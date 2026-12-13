<script setup>
/**
 * 隊伍分享卡片的預覽與儲存（Phase 7A）。
 * 卡片在畫面外以 1200×675 渲染，截成 PNG 後把成品顯示在彈窗裡——
 * 使用者看到的預覽就是會存下來的那張圖，手機上也能直接長按儲存。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import TeamShareCard from './TeamShareCard.vue'
import { buildCardMembers, teamWeaknesses, shareCardFileName } from '../utils/teamShareCard'
import { loadCardArt, renderCardBlob, saveImageBlob } from '../utils/shareCardImage'
import { trackEvent } from '../utils/analytics'
import { withShareSource } from '../utils/share'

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
  /** 已分享隊伍的網址與投稿文字：手機的系統分享面板會連同圖片一起帶出去（本機隊伍沒有網址，留空） */
  shareUrl: { type: String, default: '' },
  shareText: { type: String, default: '' },
})
const emit = defineEmits(['close'])

const { t } = useI18n()

const TITLE_MAX = 30
const TEAM_ID_MAX = 16

const title = ref('')
const teamId = ref('')
const status = ref('idle') // idle | working | ready | error
const previewUrl = ref('')
const saving = ref(false)
const cardEl = ref(null)
const art = ref([])
const itemArt = ref([])

let blob = null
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
  blob = nextBlob
  previewUrl.value = nextBlob ? URL.createObjectURL(nextBlob) : ''
}

async function generate({ reloadArt = false } = {}) {
  const run = ++runId
  status.value = 'working'
  try {
    if (reloadArt || !art.value.length) {
      const loaded = await loadCardArt(cardMembers.value)
      if (run !== runId) return
      art.value = loaded.art
      itemArt.value = loaded.itemArt
    }
    await nextTick()
    if (!cardEl.value) throw new Error('share card element missing')
    const nextBlob = await renderCardBlob(cardEl.value)
    if (run !== runId) return
    setPreview(nextBlob)
    status.value = 'ready'
  } catch (err) {
    if (run !== runId) return
    console.error('share card render failed', err)
    status.value = 'error'
  }
}

watch(
  () => props.open,
  (open) => {
    clearTimeout(debounceTimer)
    if (open) {
      title.value = props.initialTitle.slice(0, TITLE_MAX)
      teamId.value = props.initialTeamId.slice(0, TEAM_ID_MAX)
      art.value = []
      itemArt.value = []
      setPreview(null)
      // 等卡片（v-if）掛上再產圖
      nextTick(() => generate({ reloadArt: true }))
    } else {
      runId++
      status.value = 'idle'
      setPreview(null)
    }
  },
)

// 改名稱或チームID後，停手一下再重產，避免逐字重畫
watch([title, teamId], () => {
  if (!props.open) return
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => generate(), 500)
})

async function save() {
  if (!blob || saving.value) return
  saving.value = true
  try {
    const result = await saveImageBlob(blob, shareCardFileName(), {
      text: props.shareText,
      url: props.shareUrl ? withShareSource(props.shareUrl, 'native', 'team') : '',
    })
    if (result !== 'cancelled') trackEvent('team_share', { method: 'share_card', member_count: memberCount.value })
  } catch (err) {
    console.error('share card save failed', err)
    status.value = 'error'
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
      <div class="scm-preview" :class="{ 'is-working': status === 'working' }" aria-live="polite">
        <img v-if="previewUrl" :src="previewUrl" class="scm-preview-img" :alt="t('teamShareCard.previewAlt', { title: cardTitle })" />
        <div v-if="status === 'working'" class="scm-overlay">
          <span translate="no" class="material-symbols-rounded scm-spin" aria-hidden="true">progress_activity</span>
          {{ t('teamShareCard.generating') }}
        </div>
        <div v-else-if="status === 'error'" class="scm-overlay scm-overlay-error" role="alert">
          <span>{{ t('teamShareCard.error') }}</span>
          <BaseButton size="sm" icon="refresh" @click="generate({ reloadArt: true })">{{ t('teamShareCard.retry') }}</BaseButton>
        </div>
      </div>

      <div class="scm-fields">
        <label class="scm-field">
          <span class="scm-label">{{ t('teamShareCard.titleLabel') }}</span>
          <input v-model="title" class="scm-input" type="text" :maxlength="TITLE_MAX" :placeholder="t('teamShareCard.defaultTitle')" />
        </label>
        <label class="scm-field scm-field-id">
          <span class="scm-label">{{ t('teamShareCard.teamIdLabel') }}</span>
          <input v-model="teamId" class="scm-input" type="text" :maxlength="TEAM_ID_MAX" autocapitalize="characters" autocomplete="off" spellcheck="false" />
        </label>
      </div>

      <p class="scm-hint">{{ t('teamShareCard.hint') }}</p>
    </div>

    <template #footer>
      <BaseButton variant="ghost" @click="close">{{ t('common.close') }}</BaseButton>
      <BaseButton variant="primary" icon="download" :disabled="status !== 'ready' || saving" @click="save">
        {{ t('teamShareCard.save') }}
      </BaseButton>
    </template>
  </BaseModal>

  <!-- 畫面外的實際卡片：html2canvas 的截圖來源 -->
  <Teleport to="body">
    <div v-if="open" class="scm-stage" aria-hidden="true">
      <div ref="cardEl">
        <TeamShareCard
          :members="cardMembers"
          :title="cardTitle"
          :format-label="formatLabel"
          :team-id="teamId.trim()"
          :weaknesses="weaknesses"
          :art="art"
          :item-art="itemArt"
        />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.scm { display: flex; flex-direction: column; gap: 14px; padding: 16px 20px 20px; }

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
.scm-hint { margin: 0; font-size: 0.8rem; color: var(--text-muted); }

.scm-stage {
  position: fixed;
  top: 0;
  left: -20000px;
  width: 1200px;
  height: 675px;
  pointer-events: none;
}
</style>
