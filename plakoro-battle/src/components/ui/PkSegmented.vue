<script setup>
// 單選分段切換。v-model 綁定目前的 value；options 為 [{ value, label }]。
defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, required: true },
  ariaLabel: { type: String, default: '' },
})
defineEmits(['update:modelValue'])
</script>

<template>
  <div class="pk-seg" role="radiogroup" :aria-label="ariaLabel">
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="radio"
      class="pk-seg__btn"
      :class="{ 'pk-seg__btn--on': o.value === modelValue }"
      :aria-checked="o.value === modelValue"
      @click="$emit('update:modelValue', o.value)"
    >
      {{ o.label }}
    </button>
  </div>
</template>

<style scoped>
.pk-seg { display: inline-flex; padding: 3px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pk-seg__btn {
  min-height: 36px; padding: 0 14px; font: inherit; font-size: var(--fs-md); font-weight: 700;
  color: var(--text-secondary); background: transparent; border: 0; border-radius: 7px; cursor: pointer;
}
.pk-seg__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.pk-seg__btn--on { color: var(--on-accent); background: var(--accent-strong); }
</style>
