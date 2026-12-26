<script setup>
import BaseButton from './BaseButton.vue'
/**
 * 共用確認框（取代 window.confirm 與各頁自製的刪除框）。
 * role="alertdialog"；預設聚焦「取消」，避免誤按 Enter 直接送出；可要求輸入指定文字才能確認；
 * 處理中鎖住按鈕、失敗時在框內顯示錯誤（不會默默關掉）。
 */
import { computed, ref, watch, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './BaseModal.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  message: { type: String, default: '' },
  confirmLabel: { type: String, default: '' },
  cancelLabel: { type: String, default: '' },
  danger: { type: Boolean, default: false },
  /** 要求使用者輸入這段文字才能確認（高風險操作） */
  requireText: { type: String, default: '' },
  busy: { type: Boolean, default: false },
  confirmDisabled: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['confirm', 'cancel', 'update:open'])
const { t } = useI18n()

const uid = useId()
const messageId = `confirm-msg-${uid}`
const typed = ref('')
watch(() => props.open, (open) => { if (open) typed.value = '' })

const canConfirm = computed(() => !props.busy && !props.confirmDisabled && (!props.requireText || typed.value.trim() === props.requireText))

function cancel() {
  if (props.busy) return
  emit('update:open', false)
  emit('cancel')
}
</script>

<template>
  <BaseModal
    :open="open"
    :title="title"
    role="alertdialog"
    :describedby="messageId"
    :persistent="busy"
    initial-focus=".confirm-cancel"
    max-width="440px"
    @close="cancel"
  >
    <div class="confirm-body">
      <div :id="messageId" class="confirm-message">
        <p v-if="message">{{ message }}</p>
        <slot />
      </div>
      <label v-if="requireText" class="confirm-type">
        <span>{{ t('common.typeToConfirm', { text: requireText }) }}</span>
        <input v-model="typed" type="text" autocomplete="off" spellcheck="false" />
      </label>
      <p v-if="error" class="confirm-error" role="alert">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">error</span>
        {{ error }}
      </p>
    </div>
    <template #footer>
      <BaseButton class="confirm-cancel" :disabled="busy" @click="cancel">
        {{ cancelLabel || t('common.cancel') }}
      </BaseButton>
      <BaseButton :variant="danger ? 'danger' : 'primary'" :disabled="!canConfirm" :aria-busy="busy || undefined" @click="emit('confirm')">
        <span v-if="busy" translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
        {{ confirmLabel || t('common.confirm') }}
      </BaseButton>
    </template>
  </BaseModal>
</template>

<style scoped>
.confirm-body { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.confirm-message { color: var(--text-secondary); line-height: 1.6; font-size: var(--fs-sm); }
.confirm-message :deep(p) { margin: 0 0 8px; }
.confirm-message :deep(p:last-child) { margin-bottom: 0; }
.confirm-type { display: flex; flex-direction: column; gap: 6px; font-size: var(--fs-sm); color: var(--text-secondary); }
.confirm-type input {
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-primary);
  color: var(--text-primary);
  font: inherit;
}
.confirm-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--danger);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}
.spin { animation: spin 1s linear infinite; font-size: 18px; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
