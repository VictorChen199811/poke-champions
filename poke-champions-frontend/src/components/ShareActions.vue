<script setup>
/**
 * 共用分享按鈕（Phase 7B）：X 投稿、複製連結、系統分享（觸控裝置）。
 * 分享出去的網址會加上來源參數（見 utils/share.js），並送出分享事件：
 * 隊伍用 team_share，其餘內容用 content_share。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseButton from './ui/BaseButton.vue'
import { copyText } from '../utils/clipboard'
import { trackEvent } from '../utils/analytics'
import { withShareSource, xIntentUrl, shareHashtags, canNativeShare, nativeShare } from '../utils/share'

const props = defineProps({
  /** 要分享的網址（不含來源參數）。給字串，或給函式在按下時才計算（例如把目前的計算設定編碼進網址） */
  url: { type: [String, Function], required: true },
  /** 投稿的預設文字；字串或函式 */
  text: { type: [String, Function], default: '' },
  /** team | damage_calc | speed_compare | pokemon_search */
  contentType: { type: String, required: true },
  /** contentType 為 team 時的成員數（事件參數） */
  memberCount: { type: Number, default: 0 },
  // Unlisted teams are readable by anyone holding the link. Fail closed.
  listed: { type: Boolean, default: false },
  size: { type: String, default: 'md' },
  disabled: { type: Boolean, default: false },
})

const { t, locale } = useI18n()

const copyState = ref('')
const unlisted = computed(() => props.contentType === 'team' && !props.listed)
const confirmed = ref(false)
const blocked = computed(() => props.disabled || (unlisted.value && !confirmed.value))
const manualUrl = computed(() => copyState.value === 'failed' && withShareSource(resolve(props.url), 'copy_link', props.contentType))
watch([() => resolve(props.url), unlisted], () => {
  confirmed.value = false
  copyState.value = ''
})
const showNative = computed(() => canNativeShare())
let copyTimer = null

function resolve(value) {
  return (typeof value === 'function' ? value() : value) || ''
}

function track(method) {
  if (props.contentType === 'team') trackEvent('team_share', { method, member_count: props.memberCount })
  else trackEvent('content_share', { content_type: props.contentType, method })
}

function shareOnX() {
  if (blocked.value) return
  const url = resolve(props.url)
  if (!url) return
  const intent = xIntentUrl({
    text: unlisted.value ? '' : resolve(props.text),
    url: withShareSource(url, 'x', props.contentType),
    hashtags: shareHashtags(locale.value),
  })
  window.open(intent, '_blank', 'noopener,noreferrer')
  track('x')
}

async function copyLink() {
  const url = resolve(props.url)
  if (!url) return
  const link = withShareSource(url, 'copy_link', props.contentType)
  const ok = await copyText(link)
  if (url !== resolve(props.url)) return
  copyState.value = ok ? 'copied' : 'failed'
  if (ok) track('copy_link')
  clearTimeout(copyTimer)
  if (ok) copyTimer = setTimeout(() => { copyState.value = '' }, 2500)
}

async function shareNative() {
  if (blocked.value) return
  const url = resolve(props.url)
  if (!url) return
  const result = await nativeShare({
    text: unlisted.value ? '' : resolve(props.text),
    url: withShareSource(url, 'native', props.contentType),
  })
  if (result === 'shared') track('native')
  // 瀏覽器不支援或被擋下時，退回複製連結
  else if (result === 'unsupported' && url === resolve(props.url) && !blocked.value) await copyLink()
}

onBeforeUnmount(() => clearTimeout(copyTimer))
</script>

<template>
  <div class="share-actions" role="group" :aria-label="t('share.groupLabel')">
    <label v-if="unlisted" class="share-warning">
      <input type="checkbox" v-model="confirmed" />
      {{ t('share.unlisted') }}
    </label>
    <BaseButton :size="size" icon="send" :disabled="blocked" @click="shareOnX">
      {{ t('share.x') }}
    </BaseButton>
    <BaseButton :size="size" :icon="copyState === 'copied' ? 'check' : 'link'" :disabled="disabled" @click="copyLink">
      {{ copyState === 'copied' ? t('share.copied') : t('share.copyLink') }}
    </BaseButton>
    <BaseButton v-if="showNative" :size="size" icon="ios_share" :disabled="blocked" @click="shareNative">
      {{ t('share.native') }}
    </BaseButton>
    <span class="sr-only" role="status" aria-live="polite">
      {{ copyState === 'copied' ? t('share.copied') : copyState === 'failed' ? t('share.copyFailed') : '' }}
    </span>
    <label v-if="manualUrl && !disabled" class="share-actions-error">
      {{ t('share.copyFailed') }}
      <input type="text" readonly :value="manualUrl" @focus="$event.target.select()" />
    </label>
  </div>
</template>

<style scoped>
.share-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.share-warning, .share-actions-error {
  flex-basis: 100%;
  min-width: 0;
  font-size: var(--fs-sm);
}
.share-actions-error input { display: block; width: 100%; font-size: 16px; }
.share-actions-error {
  font-size: var(--fs-xs);
  color: var(--danger);
}
</style>
