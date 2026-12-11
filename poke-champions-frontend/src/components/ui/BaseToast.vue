<script setup>
/**
 * 共用提示訊息（畫面底部置中，手機上浮在底部分頁列之上）。
 * 有 actionLabel 時顯示動作按鈕（例如「復原」）；closable 時顯示關閉鈕。
 * 計時由使用端負責；滑鼠移入或鍵盤聚焦時會發出 pause，離開時發出 resume。
 */
import { useI18n } from 'vue-i18n'

defineProps({
  message: { type: String, default: '' },
  actionLabel: { type: String, default: '' },
  closable: { type: Boolean, default: false },
})
const emit = defineEmits(['action', 'close', 'pause', 'resume'])
const { t } = useI18n()
</script>

<template>
  <Teleport to="body">
    <div
      v-if="message"
      class="base-toast"
      role="status"
      aria-live="polite"
      @mouseenter="emit('pause')"
      @mouseleave="emit('resume')"
      @focusin="emit('pause')"
      @focusout="emit('resume')"
    >
      <span class="toast-msg">{{ message }}</span>
      <button v-if="actionLabel" type="button" class="toast-action" @click="emit('action')">{{ actionLabel }}</button>
      <button v-if="closable" type="button" class="toast-close" :aria-label="t('common.close')" @click="emit('close')">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.base-toast {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: calc(var(--tabbar-h) + 24px);
  z-index: 1100;
  width: fit-content;
  max-width: min(560px, calc(100vw - 32px));
  margin-inline: auto;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px 8px 8px 16px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  color: var(--text-primary);
  box-shadow: var(--shadow);
  font-size: var(--fs-sm);
  animation: toast-in 0.2s ease;
}

@keyframes toast-in {
  from { transform: translateY(8px); opacity: 0; }
  to { transform: none; opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .base-toast { animation: none; }
}

.toast-msg {
  flex: 1;
  min-width: 0;
  padding: 6px 8px 6px 0;
  line-height: 1.5;
}

.toast-action,
.toast-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-height: 36px;
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  font: inherit;
  cursor: pointer;
}

.toast-action {
  padding: 0 12px;
  color: var(--accent-text);
  font-weight: 700;
}

.toast-close {
  width: 36px;
  color: var(--text-secondary);
}

.toast-action:hover,
.toast-close:hover {
  background: var(--bg-glass);
}

.toast-action:focus-visible,
.toast-close:focus-visible {
  outline: 2px solid var(--text-primary);
  outline-offset: 1px;
}

@media (max-width: 768px) {
  .toast-action,
  .toast-close { min-height: 44px; min-width: 44px; }
}
</style>
