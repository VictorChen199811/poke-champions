<script setup>
import { ref, watch, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import TypeMatchups from '../components/TypeMatchups.vue'

const { t, locale } = useI18n()
const props = defineProps({ damage: Object })
const damageRoute = props.damage && /\/damage-calc\/?$/.test(location.pathname)
const showDamage = ref(Boolean(damageRoute))
watchEffect(() => {
  document.title = t(showDamage.value ? 'offlineDamage.title' : 'typesPage.title') + ' · Poké Champions'
})
const icon = document.querySelector('link[rel=icon]').href
const view = new URLSearchParams(location.search).get('view')
const mode = ref(['attack', 'chart'].includes(view) ? view : 'defense')
// Match the online type page without replacing an app launch or another tool's URL.
watch(mode, value => {
  if (!/\/types\/?$/.test(location.pathname)) return
  const query = value === 'defense' ? '' : '?view=' + value
  history.replaceState(history.state, '', location.pathname + query)
})
const otherTool = !damageRoute && /^\/(zh-TW|ja|en)\/(?!types\/?$)[^/]+/.test(location.pathname)
const reconnected = ref(false)
// Do not reload an in-progress calculation on a connectivity hint.
window.addEventListener('online', () => { reconnected.value = true })
window.addEventListener('offline', () => { reconnected.value = false })
function retry() {
  if (location.pathname.startsWith('/offline/')) location.replace('/' + locale.value)
  else location.reload()
}
</script>

<template>
  <main class="container arena-page">
    <header>
      <img width="32" height="32" :src="icon" alt="">
      <div>
        <strong>Poké Champions</strong>
        <span>{{ t('offlineApp.savedTypes') }}</span>
      </div>
      <button type="button" class="retry" @click="retry">{{ t('offlineApp.retry') }}</button>
    </header>
    <p role="status">{{ reconnected ? t('offlineApp.reconnected') : otherTool ? t('offlineApp.otherTools') : '' }}</p>
    <div class="tool-heading">
      <h1>{{ t(showDamage ? 'offlineDamage.title' : 'typesPage.title') }}</h1>
      <button v-if="damage" type="button" class="swap" @click="showDamage = !showDamage">
        {{ t(showDamage ? 'offlineDamage.types' : 'offlineDamage.open') }}
      </button>
    </div>
    <div v-show="!showDamage"><TypeMatchups v-model:mode="mode" /></div>
    <component v-if="damage" :is="damage" v-show="showDamage" />
  </main>
</template>

<style scoped>
main {
  max-width: 1040px;
  padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right))
    max(24px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}
header strong { font-size: 16px; }
header span { display: block; font-size: var(--fs-xs); color: #ffc942; font-weight: 700; }
.retry {
  margin-left: auto;
  min-height: 44px;
  padding: 8px 14px;
  border: none;
  border-radius: 9px;
  background: #ffc942;
  color: #11172f;
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 800;
  cursor: pointer;
}
h1 { margin: 16px 0 2px; font-size: clamp(21px, 5.6vw, 30px); line-height: 1.3; }
.tool-heading:has(.swap) { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.tool-heading:has(.swap) h1 { margin: 0; }
.swap {
  flex-shrink: 0; margin-left: auto; min-height: 44px; padding: 0 8px;
  border: 1px solid var(--border-light); border-radius: 8px; font: inherit;
  color: var(--text-primary); background: var(--bg-card); font-size: var(--fs-sm); cursor: pointer;
}
p:not(:empty) { margin-top: 12px; font-size: var(--fs-sm); color: var(--text-secondary); }
main :deep(.material-symbols-rounded) { display: none; }
</style>
