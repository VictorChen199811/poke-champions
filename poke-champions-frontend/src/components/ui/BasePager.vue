<script setup>
/** 共用分頁器：page 從 0 開始；只有一頁時不顯示。 */
import { useI18n } from 'vue-i18n'

const props = defineProps({
  page: { type: Number, required: true },
  totalPages: { type: Number, required: true },
})
const emit = defineEmits(['change'])
const { t } = useI18n()

function go(next) {
  if (next < 0 || next >= props.totalPages || next === props.page) return
  emit('change', next)
}
</script>

<template>
  <nav v-if="totalPages > 1" class="pager" :aria-label="t('common.pagination')">
    <button type="button" class="pager-btn" :disabled="page <= 0" :aria-label="t('common.prevPage')" @click="go(page - 1)">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">chevron_left</span>
    </button>
    <span class="pager-info" aria-live="polite">{{ page + 1 }} / {{ totalPages }}</span>
    <button type="button" class="pager-btn" :disabled="page >= totalPages - 1" :aria-label="t('common.nextPage')" @click="go(page + 1)">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">chevron_right</span>
    </button>
  </nav>
</template>

<style scoped>
.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  margin-top: var(--space-6);
}

.pager-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.pager-btn:hover:not(:disabled) {
  background: var(--bg-card-hover);
  border-color: var(--border-light);
}

.pager-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.pager-info {
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
}
</style>
