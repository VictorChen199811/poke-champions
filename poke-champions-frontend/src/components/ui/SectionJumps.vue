<script setup>
import { useI18n } from 'vue-i18n'

defineProps({ items: { type: Array, required: true } })
const { t } = useI18n()

// Leave the tool's shareable query and browser history untouched.
function jump(id) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}
</script>

<template>
  <nav class="section-jumps" :aria-label="t('common.jumpTo')">
    <button v-for="item in items" :key="item.id" type="button" :aria-controls="item.id" @click="jump(item.id)">
      <span v-if="item.icon" class="material-symbols-rounded" translate="no" aria-hidden="true">{{ item.icon }}</span>
      {{ item.label }}
    </button>
  </nav>
</template>

<style scoped>
.section-jumps { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 16px; }
button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 44px; padding: 6px 12px; border-radius: var(--radius-sm);
  border: 1px solid var(--border-light); color: var(--text-primary);
  background: var(--arena-surface); font-size: var(--fs-sm); font-weight: 700;
}
button:hover { border-color: var(--accent); }
.material-symbols-rounded { font-size: 19px; color: var(--accent-text); }
@media (max-width: 640px) {
  button { flex: 1 1 40%; padding-inline: 6px; }
}
</style>
