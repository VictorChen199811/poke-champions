<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { connectOffline } from '../offline/registration'

const enabled = import.meta.env.VITE_OFFLINE === 'on'
const { t } = useI18n()
const router = useRouter()
const update = ref(false)
const disconnected = ref(false)
const failed = ref('')
const controller = new AbortController()
let stopError, stopNavigation

onMounted(() => {
  const { signal } = controller
  // Storage policy, quota and a failed update must not prevent normal use.
  connectOffline(window, enabled, () => { update.value = true }, signal).catch(() => {})
  if (!enabled) return
  const sync = () => { disconnected.value = !navigator.onLine }
  sync()
  window.addEventListener('online', sync, { signal })
  window.addEventListener('offline', sync, { signal })
  // SPA navigations can fail to load a lazy route before a document request
  // reaches the worker. Keep the current editor mounted until explicit retry.
  stopError = router.onError((error, to) => {
    if (disconnected.value || /dynamically imported module|module script|preload CSS/i.test(error.message)) {
      if (to.params.locale) failed.value = router.resolve(to).href
    }
  })
  stopNavigation = router.afterEach((_to, _from, failure) => {
    if (!failure) failed.value = ''
  })
})
onUnmounted(() => {
  controller.abort()
  stopError?.()
  stopNavigation?.()
})
</script>

<template>
  <aside v-if="disconnected || failed || update" class="offline-notice">
    <div class="container">
      <p role="status">{{ t(failed ? 'offlineApp.detail' : disconnected ? 'offlineApp.disconnected' : 'offlineApp.update') }}</p>
      <a v-if="failed" :href="failed">{{ t('offlineApp.retry') }}</a>
      <button v-else-if="!disconnected" type="button" @click="update = false">{{ t('common.close') }}</button>
    </div>
  </aside>
</template>

<style scoped>
.offline-notice { background: var(--bg-secondary); border-bottom: 1px solid var(--border-light); }
.container { display: flex; align-items: center; gap: 12px; padding-block: 6px; font-size: var(--fs-sm); }
p { flex: 1; border-inline-start: 3px solid var(--arena-track); padding-inline-start: 12px; }
a, button {
  display: inline-grid; place-items: center; min-width: 44px; min-height: 44px;
  font: inherit; font-weight: 700; color: var(--accent-text); background: transparent; cursor: pointer;
}
</style>
