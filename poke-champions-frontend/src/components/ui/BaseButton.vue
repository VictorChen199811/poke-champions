<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

// 全站共用按鈕。給 to 會變成站內連結、給 href 會變成外部連結，否則是 <button>。
const props = defineProps({
  variant: { type: String, default: 'secondary' }, // primary | secondary | ghost | danger
  size: { type: String, default: 'md' }, // md | sm
  icon: { type: String, default: '' },
  to: { type: [String, Object], default: null },
  href: { type: String, default: '' },
  type: { type: String, default: 'button' },
  disabled: { type: Boolean, default: false },
})

const tag = computed(() => (props.to ? RouterLink : props.href ? 'a' : 'button'))
const tagAttrs = computed(() => {
  if (props.to) return { to: props.to }
  if (props.href) return { href: props.href }
  return { type: props.type, disabled: props.disabled }
})
</script>

<template>
  <component
    :is="tag"
    v-bind="tagAttrs"
    class="btn"
    :class="[`btn-${variant}`, `btn-size-${size}`, { 'is-disabled': disabled }]"
    :aria-disabled="disabled && tag !== 'button' ? 'true' : undefined"
  >
    <span v-if="icon" translate="no" class="material-symbols-rounded btn-icon" aria-hidden="true">{{ icon }}</span>
    <slot />
  </component>
</template>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: var(--control-h);
  padding: 0 18px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, filter 0.15s ease;
}

.btn-size-sm {
  min-height: 36px;
  padding: 0 var(--space-3);
  font-size: var(--fs-xs);
}

.btn-icon {
  font-size: 20px;
}

.btn-primary {
  background: var(--accent-strong);
  color: var(--on-accent);
}

.btn-primary:hover {
  filter: brightness(1.12);
}

.btn-secondary {
  background: var(--bg-card);
  border-color: var(--border-light);
  color: var(--text-primary);
}

.btn-secondary:hover {
  background: var(--bg-card-hover);
  border-color: var(--accent);
}

.btn-ghost {
  background: transparent;
  color: var(--text-secondary);
}

.btn-ghost:hover {
  background: var(--bg-glass);
  color: var(--text-primary);
}

.btn-danger {
  background: var(--danger-strong);
  color: var(--on-accent);
}

.btn-danger:hover {
  filter: brightness(1.12);
}

.btn:disabled,
.btn.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
  filter: none;
  pointer-events: none;
}
</style>
