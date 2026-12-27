<script setup>
import { useI18n } from 'vue-i18n'

defineProps({
  placeholder: { type: String, required: true },
  submit: Boolean,
  maxlength: Number,
})
const value = defineModel({ type: String, default: '' })
const { t } = useI18n()
</script>

<template>
  <div class="search-field">
    <button v-if="submit" type="submit" :aria-label="placeholder">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">search</span>
    </button>
    <span v-else class="material-symbols-rounded prefix" translate="no" aria-hidden="true">search</span>
    <input v-model="value" :maxlength="maxlength" type="search"
      :placeholder="placeholder" :aria-label="placeholder" />
    <slot>
      <button v-if="value" type="button" :aria-label="t('common.clear')" @click="value = ''">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
      </button>
    </slot>
  </div>
</template>

<style scoped>
.search-field {
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: var(--control-h);
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-muted);
}
.search-field:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
button, .prefix {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 42px;
  border: none;
  background: none;
  color: inherit;
}
button:hover { color: var(--accent-text); }
.material-symbols-rounded { font-size: 20px; }
input {
  flex: 1;
  min-width: 0;
  padding: 0 8px 0 0;
  height: 42px;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font-family: inherit;
  font-weight: 400;
  font-size: var(--fs-sm);
}
input::placeholder { color: var(--text-muted); opacity: 1; }
input::-webkit-search-cancel-button { display: none; }
@media (pointer: coarse) { button, input { height: 44px; } }
</style>
