<script setup>
import BaseButton from './ui/BaseButton.vue'
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useConsent } from '../composables/useConsent'
import { useLocalePath } from '../composables/useLocalePath'

const { t } = useI18n()
const { localePath } = useLocalePath()
const { bannerOpen, choice, accept, decline } = useConsent()
const acceptBtn = ref(null)

// 使用者從頁尾重新打開時，把焦點移到按鈕上，鍵盤使用者才找得到
watch(bannerOpen, async (open) => {
  if (open && choice.value !== null) {
    await nextTick()
    acceptBtn.value?.$el?.focus()
  }
})
</script>

<template>
  <section
    v-if="bannerOpen"
    class="consent-banner"
    role="region"
    :aria-label="t('consent.title')"
  >
    <div class="consent-inner">
      <div class="consent-text">
        <h2 class="consent-title">{{ t('consent.title') }}</h2>
        <p>
          {{ t('consent.body') }}
          <router-link :to="localePath('/privacy')">{{ t('consent.privacyLink') }}</router-link>
        </p>
      </div>
      <div class="consent-actions">
        <BaseButton @click="decline">{{ t('consent.decline') }}</BaseButton>
        <BaseButton ref="acceptBtn" @click="accept">{{ t('consent.accept') }}</BaseButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.consent-banner {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: calc(var(--tabbar-h) + 16px);
  z-index: 210;
  max-width: 960px;
  margin: 0 auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  color: var(--text-primary);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
}
.consent-inner {
  display: flex;
  gap: 16px;
  align-items: center;
  padding: 16px 20px;
}
.consent-text { flex: 1; min-width: 0; }
.consent-title { margin: 0 0 4px; font-size: var(--fs-md); font-weight: 700; }
.consent-text p { margin: 0; font-size: var(--fs-sm); line-height: 1.6; color: var(--text-secondary); }
.consent-text a { color: var(--text-primary); text-decoration: underline; }
.consent-actions { display: flex; gap: 8px; flex-shrink: 0; }
/* 「接受」和「拒絕」同樣大小、同樣好按，避免誘導 */
.consent-actions > * { min-width: 96px; }
@media (max-width: 640px) {
  .consent-banner { left: 8px; right: 8px; bottom: calc(var(--tabbar-h) + 8px); }
  .consent-inner { flex-direction: column; align-items: stretch; padding: 12px; gap: 10px; }
  .consent-title { font-size: var(--fs-sm); }
  .consent-text p { font-size: var(--fs-xs); line-height: 1.45; }
  .consent-text { max-height: 22dvh; overflow: auto; }
  .consent-actions > * { min-height: 44px; }
  .consent-actions > * { flex: 1; }
}
</style>
