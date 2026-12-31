<script setup>
import { useI18n } from 'vue-i18n'
import { useAppInstall } from '../composables/useAppInstall'
import { vInstallView } from '../utils/installView'

defineProps({ entry: { type: String, required: true } })
const { t } = useI18n()
const { installed, prompting, install } = useAppInstall()
</script>

<template>
  <div class="site-actions">
    <button v-if="!installed" v-install-view="entry" type="button" aria-haspopup="dialog" :disabled="prompting" @click="install(entry)">
      <span class="material-symbols-rounded" translate="no" aria-hidden="true">download</span>
      {{ t('install.action') }}
    </button>
    <a href="https://ko-fi.com/skyi989" target="_blank" rel="noopener noreferrer" :aria-label="t('support.newTab')">
      <span class="material-symbols-rounded heart" translate="no" aria-hidden="true">favorite</span>
      {{ t('support.action') }}
      <span class="material-symbols-rounded external" translate="no" aria-hidden="true">open_in_new</span>
    </a>
  </div>
</template>

<style scoped>
.site-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
.site-actions > * {
  flex: 1 0 auto;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 6px 10px;
  background: var(--bg-glass);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}
.site-actions > :hover { background: var(--bg-card-hover); border-color: var(--accent-text); }
.material-symbols-rounded { font-size: 20px; }
.heart { color: var(--accent-text); font-variation-settings: 'FILL' 1; }
.external { color: var(--text-secondary); font-size: 16px; }
</style>
