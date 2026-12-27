<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuth } from '../composables/useAuth'
import { useBuildGoals } from '../composables/useBuildGoals'
import ConfirmDialog from './ui/ConfirmDialog.vue'

const { t, locale } = useI18n()
const { user, loading, signInWithGoogle } = useAuth()
const { uid, preview, importLocal, localError, error, busy, ready, syncedAt, refresh } = useBuildGoals()
const account = computed(() => user.value?.email || user.value?.displayName || uid.value)
const time = computed(() => new Date(syncedAt.value).toLocaleTimeString(locale.value, { hour:'2-digit', minute:'2-digit' }))
const confirming = shallowRef(null)
const imported = ref(null)
const signingIn = ref(false)
const loginFailed = ref(false)
const available = computed(() => preview.value?.counts)
watch(uid, () => {
  confirming.value = null
  imported.value = null
  loginFailed.value = false
}, { flush: 'sync' })
watch(preview, () => { confirming.value = null })
async function login() {
  signingIn.value = true
  loginFailed.value = false
  try { await signInWithGoogle() } catch { loginFailed.value = true }
  finally { signingIn.value = false }
}
async function confirm() {
  const plan = confirming.value
  if (await importLocal(plan)) imported.value = plan.counts
}
</script>

<template>
  <div class="planner-sync" :class="{ online:uid && ready, failed:error }">
    <div class="sync-line">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ error ? 'cloud_off' : uid ? 'cloud_done' : 'devices' }}</span>
      <div class="identity">
        <strong>{{ t(loading || busy ? 'log.syncing' : uid ? 'plannerSync.account' : 'plannerSync.device') }}</strong>
        <small v-if="account">{{ account }}</small>
        <small v-if="syncedAt">{{ t('log.lastSync', { time }) }}</small>
      </div>
      <button v-if="uid" type="button" class="refresh" :disabled="busy" @click="refresh()">{{ t('log.sync') }}</button>
      <button v-else-if="!loading" type="button" :disabled="signingIn" @click="login">{{ t('log.login') }}</button>
    </div>
    <p v-if="!uid && !loading">{{ t('plannerSync.hint') }}</p>
    <div v-if="available && (available.rivals || available.goals)" class="transfer sync-line">
      <span>{{ t('plannerSync.available', available) }}</span>
      <button type="button" class="import" :disabled="busy" @click="confirming = preview">{{ t('plannerSync.import') }}</button>
    </div>
    <p v-else-if="imported" role="status">{{ t('plannerSync.done', imported) }}</p>
    <p v-if="localError" role="alert">{{ t('planner.error') }}</p>
    <p v-if="error || loginFailed" role="alert">{{ t(error || 'log.loginError') }}</p>
    <ConfirmDialog :open="!!confirming" :busy="busy" :title="t('plannerSync.import')"
      :message="confirming ? t('plannerSync.confirm', { ...confirming.counts, account }) : ''"
      :confirm-label="t('log.confirmImport')" :error="error ? t(error) : ''"
      @cancel="confirming = null" @confirm="confirm">
      <p>{{ t('plannerSync.preserve') }}</p>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.planner-sync {
  background: var(--arena-base); border-radius: var(--radius-sm); border: 1px solid var(--border);
  padding: 10px 12px; min-width: 0; container-type: inline-size; color: var(--text-primary);
}
.sync-line { display: flex; align-items: center; gap: 9px; flex-wrap: wrap }
.identity, .transfer span { flex: 1 1 110px; min-width: 0; overflow-wrap: anywhere }
.identity strong, .identity small { display: block }
.identity strong { font-size: 14px }
.identity small, .planner-sync p, .transfer { font-size: 13px; line-height: 1.5; color: var(--text-secondary) }
.planner-sync p { margin: 6px 0 0 }
.material-symbols-rounded { font-size: 22px; color: var(--accent-text) }
.online .material-symbols-rounded, .planner-sync p[role=status] { color: var(--success) }
.failed .material-symbols-rounded, .planner-sync p[role=alert] { color: var(--warning) }
.transfer { border-top: 1px solid var(--border); padding-top: 9px; margin-top: 9px }
.planner-sync .sync-line button {
  border-radius: var(--radius-sm); padding: 6px 10px; min-height: 44px; font-weight: 650; font-size: 13px;
  border: 1px solid var(--border); background: var(--arena-surface); color: var(--text-primary);
}
.planner-sync .sync-line button.import { color: white; background: var(--accent-strong) }
.planner-sync .sync-line button:disabled { opacity: .6 }
@container (max-width: 260px) {
  .sync-line button { flex-grow: 1 }
  .sync-line .material-symbols-rounded { display: none }
}
</style>
