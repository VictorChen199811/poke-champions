<script setup>
/**
 * 工具互通捷徑：把指定寶可夢帶到組隊、傷害計算、速度比較。
 * compact 只顯示圖示（搜尋結果列用），預設顯示圖示加文字。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { HANDOFF_ACTIONS } from '../utils/pokemonHandoff'

const props = defineProps({
  apiName: { type: String, required: true },
  battleMode: { type: String, default: '' },
  compact: { type: Boolean, default: false },
})
const emit = defineEmits(['navigate'])

const { t } = useI18n()
const { localePath } = useLocalePath()

const actions = computed(() =>
  HANDOFF_ACTIONS.map((a) => ({
    id: a.id,
    icon: a.icon,
    label: t(`quickActions.${a.id}`),
    to: {
      path: localePath(a.path),
      query: {
        [a.param]: props.apiName,
        ...(a.path === '/damage-calc' && props.battleMode ? { format: props.battleMode + 's' } : {}),
      },
    },
  })),
)
</script>

<template>
  <div class="quick-actions" :class="{ compact }" role="group" :aria-label="t('quickActions.label')">
    <router-link
      v-for="a in actions"
      :key="a.id"
      :to="a.to"
      class="quick-action"
      :title="compact ? a.label : undefined"
      :aria-label="compact ? a.label : undefined"
      @click="emit('navigate')"
    >
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ a.icon }}</span>
      <span v-if="!compact">{{ a.label }}</span>
    </router-link>
  </div>
</template>

<style scoped>
.quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.quick-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.quick-action:hover {
  background: var(--bg-card-hover);
  border-color: var(--accent);
}

.quick-action .material-symbols-rounded {
  font-size: 18px;
  color: var(--accent-text);
}

.quick-actions.compact {
  flex-wrap: nowrap;
  gap: 2px;
}

.compact .quick-action {
  justify-content: center;
  width: 36px;
  padding: 0;
  border-color: transparent;
  background: none;
}

.compact .quick-action:hover {
  background: var(--bg-card-hover);
  border-color: var(--border-light);
}

@media (max-width: 768px) {
  .quick-action { min-height: 44px; }
  .compact .quick-action { width: 40px; }
}
</style>
