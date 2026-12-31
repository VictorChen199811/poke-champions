<script setup>
/**
 * 共用分段切換（單選）：檢視模式、單打／雙打、範圍切換等。
 * v-model 綁定目前的 value；options 為 [{ value, label, icon? }]。
 */
defineProps({
  modelValue: { type: [String, Number], default: '' },
  options: { type: Array, required: true },
  ariaLabel: { type: String, default: '' },
  size: { type: String, default: 'md' }, // md | sm
  /** 小螢幕時撐滿寬度、各段平均分配 */
  stretch: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'change'])

function select(value, current) {
  if (value === current) return
  emit('update:modelValue', value)
  emit('change', value)
}
</script>

<template>
  <div class="segmented" :class="[`size-${size}`, { stretch }]" role="group" :aria-label="ariaLabel || undefined">
    <button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      class="segment"
      :class="{ active: opt.value === modelValue }"
      :aria-pressed="opt.value === modelValue"
      @click="select(opt.value, modelValue)"
    >
      <span v-if="opt.icon" translate="no" class="material-symbols-rounded" aria-hidden="true">{{ opt.icon }}</span>
      <span>{{ opt.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.segmented {
  display: inline-flex;
  gap: 4px;
  max-width: 100%;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
}

.segment {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 40px;
  padding: 0 16px;
  border: none;
  border-radius: var(--radius-pill);
  background: none;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.size-sm .segment {
  min-height: 32px;
  padding: 0 12px;
}

.segment .material-symbols-rounded { font-size: 18px; }
.segment:hover { color: var(--text-primary); }

.segment.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

@media (max-width: 768px) {
  .segmented.stretch { display: flex; }
  .stretch .segment { flex: 1; padding: 0 8px; }
  .segment, .size-sm .segment { min-height: 44px; min-width: 44px; }
}
</style>
