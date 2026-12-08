<script setup>
defineProps({
  variant: { type: String, default: 'secondary' }, // primary | secondary | ghost
  size: { type: String, default: 'md' }, // md | sm
  disabled: { type: Boolean, default: false },
})
</script>

<template>
  <button type="button" class="pk-btn" :class="[`pk-btn--${variant}`, `pk-btn--${size}`]" :disabled="disabled">
    <slot />
  </button>
</template>

<style scoped>
.pk-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 44px; padding: 0 18px;
  font: inherit; font-weight: 700; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
  cursor: pointer; transition: background 0.15s, border-color 0.15s;
}
.pk-btn:hover:not(:disabled) { background: var(--bg-card-hover); }
.pk-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.pk-btn--sm { min-height: 36px; padding: 0 12px; font-size: var(--fs-md); }
.pk-btn--primary { color: var(--on-accent); background: var(--accent-strong); border-color: transparent; }
.pk-btn--primary:hover:not(:disabled) { background: var(--accent-strong); filter: brightness(1.12); }
.pk-btn--ghost { background: transparent; border-color: transparent; color: var(--text-secondary); }
</style>
