<script setup>
// 可收合的說明卡片：預設收起，讓工具本體留在第一屏；內容仍在 DOM 裡，搜尋引擎與頁內搜尋都讀得到。
defineProps({
  title: { type: String, required: true },
  icon: { type: String, default: 'info' },
  open: { type: Boolean, default: false },
})
</script>

<template>
  <details class="cc" :open="open">
    <summary class="cc-summary">
      <span translate="no" class="material-symbols-rounded cc-icon" aria-hidden="true">{{ icon }}</span>
      <span class="cc-title">{{ title }}</span>
      <span translate="no" class="material-symbols-rounded cc-chevron" aria-hidden="true">expand_more</span>
    </summary>
    <div class="cc-body">
      <slot />
    </div>
  </details>
</template>

<style scoped>
.cc {
  margin-bottom: var(--space-5);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
}

.cc-summary {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--control-h);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}

.cc-summary::-webkit-details-marker {
  display: none;
}

.cc-summary:hover {
  background: var(--bg-card-hover);
}

.cc-icon {
  font-size: 20px;
  color: var(--accent-text);
}

.cc-title {
  flex: 1;
}

.cc-chevron {
  color: var(--text-muted);
  transition: transform 0.2s ease;
}

.cc[open] .cc-chevron {
  transform: rotate(180deg);
}

.cc-body {
  padding: var(--space-1) var(--space-5) var(--space-5);
}
</style>
