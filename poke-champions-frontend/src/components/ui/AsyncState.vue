<script setup>
/**
 * 共用的載入中／錯誤／空白狀態。
 * - loading：轉圈加文字（預設「載入中」），role="status"
 * - error：錯誤圖示加訊息，role="alert"；重試按鈕放 default slot
 * - empty：圖示加訊息；補充說明或按鈕放 default slot
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  state: { type: String, default: 'loading' }, // loading | error | empty
  message: { type: String, default: '' },
  icon: { type: String, default: '' },
  /** 用在卡片或彈窗內，縮小上下留白 */
  compact: { type: Boolean, default: false },
})

const { t } = useI18n()

const resolvedIcon = computed(() => {
  if (props.icon) return props.icon
  if (props.state === 'loading') return 'progress_activity'
  if (props.state === 'error') return 'error'
  return 'inbox'
})
const text = computed(() => props.message || (props.state === 'loading' ? t('common.loading') : ''))
const role = computed(() => (props.state === 'error' ? 'alert' : props.state === 'loading' ? 'status' : undefined))
</script>

<template>
  <div class="async-state" :class="[`is-${state}`, { compact }]" :role="role">
    <span
      translate="no"
      class="material-symbols-rounded async-icon"
      :class="{ spin: state === 'loading' }"
      aria-hidden="true"
    >{{ resolvedIcon }}</span>
    <p v-if="text" class="async-text">{{ text }}</p>
    <slot />
  </div>
</template>

<style scoped>
.async-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-8) var(--space-4);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  text-align: center;
}

.async-state.compact {
  padding: var(--space-6) var(--space-4);
}

.async-state.is-loading {
  flex-direction: row;
  gap: var(--space-2);
}

.async-icon {
  font-size: 40px;
  color: var(--text-muted);
}

.is-loading .async-icon {
  font-size: 22px;
}

.is-error .async-icon {
  color: var(--danger);
}

.async-text {
  margin: 0;
  max-width: 48ch;
  line-height: 1.6;
}

.is-error .async-text {
  color: var(--danger);
}

.spin {
  animation: async-spin 1s linear infinite;
}

@keyframes async-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .spin { animation-duration: 3s; }
}
</style>
