<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAppInstall } from '../composables/useAppInstall'
import { vInstallView } from '../utils/installView'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import SegmentedControl from './ui/SegmentedControl.vue'

const { t } = useI18n()
const { platform, guideOpen, canPrompt, install } = useAppInstall()
const selected = ref(platform)
watch(guideOpen, open => { if (open) selected.value = platform })
const options = computed(() => [
  { value: 'ios', label: 'iOS' },
  { value: 'android', label: 'Android' },
  { value: 'desktop', label: t('install.computer') },
])
const icons = {
  ios: ['ios_share', 'add_box', 'check'],
  android: ['more_vert', 'add_to_home_screen', 'check'],
  desktop: ['install_desktop', 'ios_share'],
}
</script>

<template>
  <BaseModal v-model:open="guideOpen" :title="t('install.title')" max-width="440px">
    <div class="install-guide">
      <div class="app-preview">
        <img src="/icon-192.png?v=2" width="54" height="54" alt="" />
        <div>
          <strong translate="no">Poké Champions</strong>
          <p>{{ t('install.summary') }}</p>
        </div>
      </div>
      <SegmentedControl v-model="selected" :options="options" :aria-label="t('install.device')" stretch />
      <component :is="selected === 'desktop' ? 'ul' : 'ol'" class="steps" aria-live="polite">
        <li v-for="(icon, index) in icons[selected]" :key="icon">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ icon }}</span>
          <span>{{ t(`install.${selected}.${index}`) }}</span>
        </li>
      </component>
      <p class="storage-note">{{ t('install.storageNote') }}</p>
      <BaseButton v-if="canPrompt && selected === platform" v-install-view="'guide'" variant="primary" icon="download" @click="install('guide')">
        {{ t('install.action') }}
      </BaseButton>
    </div>
  </BaseModal>
</template>

<style scoped>
.install-guide {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-4);
  padding-bottom: max(var(--space-4), env(safe-area-inset-bottom));
  font-size: var(--fs-sm);
}
.app-preview, .steps li {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.app-preview img { border-radius: var(--radius-md); }
.app-preview strong { font-size: var(--fs-md); }
.app-preview p { color: var(--text-secondary); text-wrap: pretty; }
.storage-note { color: var(--text-secondary); line-height: 1.55; text-wrap: pretty; }
.install-guide :deep(.segment) { flex: 1; min-height: 44px; padding-inline: 6px; }
.steps li { padding-block: 12px; }
.steps li + li { border-top: 1px solid var(--border); }
.steps .material-symbols-rounded { flex: none; color: var(--accent-text); }
</style>
