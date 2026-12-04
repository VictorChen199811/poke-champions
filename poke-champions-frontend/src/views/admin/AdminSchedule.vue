<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { adminApi } from '../../api/adminApi'
import { rosterAdminApi } from '../../api/rosterAdmin'

const STORAGE_KEY = 'poke_admin_schedule_last_result'

const { t, locale } = useI18n()

const loading = ref(true)
const running = ref(false)
const error = ref('')
const runError = ref('')
const lastResult = ref(null)
const historyLoading = ref(false)
const historyRows = ref([])
const rosterJob = ref(null)
const rosterJobError = ref('')
const rosterJobStarting = ref(false)
let rosterJobPoll = null

const opggConfig = ref({
  jobName: '',
  syncEnabled: false,
  syncCron: '',
  nextTriggerAt: '',
})
const opggRunning = ref(false)
const opggRunError = ref('')
const opggLastResult = ref(null)

const syncReport = computed(() => lastResult.value?.sync ?? null)
const snapshotInfo = computed(() => lastResult.value?.snapshot ?? null)
const hasSyncErrors = computed(() => {
  const n = syncReport.value?.errors
  return typeof n === 'number' && n > 0
})

/** 手動執行成功後應有資料；略過僅在排程觸發且關閉 sync 時 */
const showSuccessDetail = computed(() => {
  const r = lastResult.value
  if (!r) return false
  if (r.skipped === true) return false
  return !!(r.sync || r.snapshot || r.finishedAt)
})

function formatDt(val) {
  if (val == null || val === '') return '—'
  if (Array.isArray(val)) return '—'
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return String(val)
  const loc =
    locale.value === 'zh-TW' ? 'zh-TW' : locale.value === 'ja' ? 'ja-JP' : 'en-US'
  return d.toLocaleString(loc, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function loadStoredResult() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      lastResult.value = parsed
    }
  } catch {
    sessionStorage.removeItem(STORAGE_KEY)
  }
}

async function loadSchedule() {
  loading.value = true
  error.value = ''
  try {
    const { data } = await adminApi.getSchedule()
    config.value = {
      jobName: data.jobName ?? '',
      syncEnabled: !!data.syncEnabled,
      syncCron: data.syncCron ?? '',
      activeVgcFormat: data.activeVgcFormat ?? '',
      serverTimeZone: data.serverTimeZone ?? '',
    }
    const opgg = data.opgg && typeof data.opgg === 'object' ? data.opgg : {}
    opggConfig.value = {
      jobName: opgg.jobName ?? 'opggRankedDaily',
      syncEnabled: !!opgg.syncEnabled,
      syncCron: opgg.syncCron ?? '',
      nextTriggerAt: opgg.nextTriggerAt ?? '',
    }
  } catch (e) {
    console.error(e)
    error.value = t('admin.schedule.loadError')
  } finally {
    loading.value = false
  }
}

async function loadHistory() {
  historyLoading.value = true
  try {
    const { data } = await adminApi.getScheduleHistory(20)
    historyRows.value = Array.isArray(data) ? data : []
  } catch (e) {
    console.error(e)
  } finally {
    historyLoading.value = false
  }
}

function statusLabel(status) {
  if (status === 'SUCCESS') return t('admin.schedule.historyStatusSuccess')
  if (status === 'FAILED') return t('admin.schedule.historyStatusFailed')
  if (status === 'SKIPPED') return t('admin.schedule.historyStatusSkipped')
  return status || '—'
}

function triggerLabel(triggerType) {
  if (triggerType === 'MANUAL') return t('admin.schedule.historyTriggerManual')
  if (triggerType === 'SCHEDULED') return t('admin.schedule.historyTriggerScheduled')
  return triggerType || '—'
}

async function runOpggNow() {
  opggRunning.value = true
  opggRunError.value = ''
  try {
    const { data } = await adminApi.runOpggSchedule()
    opggLastResult.value = data
  } catch (e) {
    console.error(e)
    const d = e.response?.data
    let msg = e.message
    if (typeof d === 'string') {
      msg = d
    } else if (d && typeof d === 'object') {
      msg = d.error ?? d.message ?? JSON.stringify(d)
    }
    opggRunError.value = msg ? `${t('admin.schedule.runError')}: ${msg}` : t('admin.schedule.runError')
  } finally {
    opggRunning.value = false
    loadHistory()
  }
}

async function runNow() {
  running.value = true
  runError.value = ''
  try {
    const { data } = await adminApi.runSchedule()
    lastResult.value = data
  } catch (e) {
    console.error(e)
    const d = e.response?.data
    let msg = e.message
    if (typeof d === 'string') {
      msg = d
    } else if (d && typeof d === 'object') {
      msg = d.error ?? d.message ?? JSON.stringify(d)
    }
    runError.value = msg ? `${t('admin.schedule.runError')}: ${msg}` : t('admin.schedule.runError')
  } finally {
    running.value = false
    loadHistory()
  }
}

watch(lastResult, (v) => {
  if (v && typeof v === 'object') {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(v))
    } catch {
      /* ignore quota */
    }
  }
})

const rawResultJson = computed(() =>
  lastResult.value ? JSON.stringify(lastResult.value, null, 2) : '',
)

function stopRosterJobPolling() {
  if (rosterJobPoll) {
    window.clearInterval(rosterJobPoll)
    rosterJobPoll = null
  }
}

async function refreshRosterJob() {
  if (!rosterJob.value?.id) return
  try {
    const { data } = await rosterAdminApi.getPokemonMoveSyncJob(rosterJob.value.id)
    rosterJob.value = data
    if (['SUCCEEDED', 'FAILED'].includes(data.status)) stopRosterJobPolling()
  } catch (e) {
    rosterJobError.value = e.response?.data?.error || e.message
    stopRosterJobPolling()
  }
}

async function startMissingMoveSync() {
  rosterJobStarting.value = true
  rosterJobError.value = ''
  try {
    const { data } = await rosterAdminApi.startPokemonMoveSyncJob('MISSING')
    rosterJob.value = data
    stopRosterJobPolling()
    rosterJobPoll = window.setInterval(refreshRosterJob, 2000)
  } catch (e) {
    rosterJobError.value = e.response?.data?.error || e.message
  } finally {
    rosterJobStarting.value = false
  }
}

onMounted(() => {
  loadStoredResult()
  loadSchedule()
  loadHistory()
})

onUnmounted(stopRosterJobPolling)
</script>

<template>
  <div class="admin-schedule">
    <h1 class="page-title">
      <span class="material-symbols-rounded">schedule</span>
      {{ t('admin.schedule.title') }}
    </h1>
    <p class="page-sub">{{ t('admin.schedule.subtitle') }}</p>

    <div v-if="loading" class="loading-state">
      <span class="material-symbols-rounded spin">progress_activity</span>
    </div>

    <template v-else>
      <p v-if="error" class="msg msg-err">{{ error }}</p>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.settingsSection') }}</h2>
        <dl class="kv">
          <dt>{{ t('admin.schedule.jobName') }}</dt>
          <dd><code>{{ config.jobName }}</code></dd>
          <dt>{{ t('admin.schedule.syncEnabled') }}</dt>
          <dd>{{ config.syncEnabled ? t('admin.schedule.yes') : t('admin.schedule.no') }}</dd>
          <dt>{{ t('admin.schedule.syncCron') }}</dt>
          <dd><code>{{ config.syncCron }}</code></dd>
          <dt>{{ t('admin.schedule.activeFormat') }}</dt>
          <dd><code>{{ config.activeVgcFormat }}</code></dd>
          <dt>{{ t('admin.schedule.serverTimeZone') }}</dt>
          <dd><code>{{ config.serverTimeZone }}</code></dd>
        </dl>
        <p class="hint">{{ t('admin.schedule.cronHint') }}</p>
      </div>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.opggSection') }}</h2>
        <dl class="kv">
          <dt>{{ t('admin.schedule.jobName') }}</dt>
          <dd><code>{{ opggConfig.jobName }}</code></dd>
          <dt>{{ t('admin.schedule.syncEnabled') }}</dt>
          <dd>{{ opggConfig.syncEnabled ? t('admin.schedule.yes') : t('admin.schedule.no') }}</dd>
          <dt>{{ t('admin.schedule.syncCron') }}</dt>
          <dd><code>{{ opggConfig.syncCron || '—' }}</code></dd>
        </dl>
        <p class="hint">{{ t('admin.schedule.opggHint') }}</p>
        <p v-if="opggRunError" class="msg msg-err">{{ opggRunError }}</p>
        <p v-else-if="opggLastResult" class="hint">
          {{ opggLastResult.ok ? t('admin.schedule.resultSuccess') : (opggLastResult.message || t('admin.schedule.runError')) }}
        </p>
        <div class="actions">
          <button
            type="button"
            class="btn-primary"
            :disabled="opggRunning"
            @click="runOpggNow"
          >
            <span v-if="opggRunning" class="material-symbols-rounded spin sm">progress_activity</span>
            {{ opggRunning ? t('admin.schedule.running') : t('admin.schedule.opggRunNow') }}
          </button>
        </div>
      </div>

      <!-- 執行結果固定顯示在按鈕上方，避免以為沒有區塊 -->
      <div class="card card-result-wrap">
        <h2 class="card-title result-heading">
          <span class="material-symbols-rounded section-icon">fact_check</span>
          {{ t('admin.schedule.resultTitle') }}
        </h2>

        <div v-if="running" class="result-state running">
          <span class="material-symbols-rounded spin sm">progress_activity</span>
          <span>{{ t('admin.schedule.resultRunningHint') }}</span>
        </div>

        <p v-else-if="runError" class="msg msg-err result-err">{{ runError }}</p>

        <p v-else-if="!lastResult" class="result-empty">{{ t('admin.schedule.resultEmpty') }}</p>

        <p v-else-if="lastResult.skipped === true" class="result-empty">
          {{ t('admin.schedule.resultSkipped') }}
        </p>

        <template v-else-if="showSuccessDetail">
          <p class="result-success">
            <span class="material-symbols-rounded ok-inline">check_circle</span>
            {{ t('admin.schedule.resultSuccess') }}
          </p>

          <dl class="kv">
            <dt>{{ t('admin.schedule.finishedAt') }}</dt>
            <dd>{{ formatDt(lastResult.finishedAt) }}</dd>
          </dl>

          <template v-if="syncReport">
            <h3 class="sub-title">{{ t('admin.schedule.syncSection') }}</h3>
            <dl class="kv">
              <dt>{{ t('admin.schedule.syncGame') }}</dt>
              <dd><code>{{ syncReport.game }}</code></dd>
              <dt>{{ t('admin.schedule.syncFormat') }}</dt>
              <dd><code>{{ syncReport.format }}</code></dd>
              <dt>{{ t('admin.schedule.pagesFetched') }}</dt>
              <dd>{{ syncReport.pagesFetched }}</dd>
              <dt>{{ t('admin.schedule.tournamentsTouched') }}</dt>
              <dd>{{ syncReport.tournamentsTouched }}</dd>
              <dt>{{ t('admin.schedule.skippedTournaments') }}</dt>
              <dd>{{ syncReport.skipped }}</dd>
              <dt>{{ t('admin.schedule.standingsRows') }}</dt>
              <dd>{{ syncReport.standingsRows }}</dd>
              <dt>{{ t('admin.schedule.syncErrors') }}</dt>
              <dd :class="{ 'val-warn': hasSyncErrors }">{{ syncReport.errors }}</dd>
            </dl>
          </template>

          <template v-if="snapshotInfo">
            <h3 class="sub-title">{{ t('admin.schedule.snapshotSection') }}</h3>
            <dl class="kv">
              <dt>{{ t('admin.schedule.snapshotId') }}</dt>
              <dd>{{ snapshotInfo.id }}</dd>
              <dt>{{ t('admin.schedule.snapshotFormat') }}</dt>
              <dd><code>{{ snapshotInfo.format }}</code></dd>
              <dt>{{ t('admin.schedule.totalTeams') }}</dt>
              <dd>{{ snapshotInfo.totalTeams }}</dd>
              <dt>{{ t('admin.schedule.computedAt') }}</dt>
              <dd>{{ formatDt(snapshotInfo.computedAt) }}</dd>
            </dl>
          </template>

          <details class="raw-wrap">
            <summary>{{ t('admin.schedule.rawJson') }}</summary>
            <pre class="json">{{ rawResultJson }}</pre>
          </details>
        </template>

        <template v-else-if="lastResult">
          <p class="result-warn">{{ t('admin.schedule.resultMalformed') }}</p>
          <details class="raw-wrap" open>
            <summary>{{ t('admin.schedule.rawJson') }}</summary>
            <pre class="json">{{ rawResultJson }}</pre>
          </details>
        </template>
      </div>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.rosterMoveTitle') }}</h2>
        <p class="hint roster-hint">{{ t('admin.schedule.rosterMoveHint') }}</p>
        <p v-if="rosterJobError" class="msg msg-err">{{ rosterJobError }}</p>
        <dl v-if="rosterJob" class="kv roster-job">
          <dt>{{ t('admin.schedule.rosterJobStatus') }}</dt>
          <dd><code>{{ rosterJob.status }}</code></dd>
          <dt>{{ t('admin.schedule.rosterJobStartedAt') }}</dt>
          <dd>{{ formatDt(rosterJob.startedAt) }}</dd>
          <dt v-if="rosterJob.total">{{ t('admin.schedule.rosterJobProgress') }}</dt>
          <dd v-if="rosterJob.total">{{ rosterJob.completed }} / {{ rosterJob.total }}</dd>
          <dt v-if="rosterJob.finishedAt">{{ t('admin.schedule.finishedAt') }}</dt>
          <dd v-if="rosterJob.finishedAt">{{ formatDt(rosterJob.finishedAt) }}</dd>
          <dt v-if="rosterJob.result?.processed != null">{{ t('admin.schedule.rosterJobProcessed') }}</dt>
          <dd v-if="rosterJob.result?.processed != null">{{ rosterJob.result.processed }}</dd>
          <dt v-if="rosterJob.result?.linked != null">{{ t('admin.schedule.rosterJobLinked') }}</dt>
          <dd v-if="rosterJob.result?.linked != null">{{ rosterJob.result.linked }}</dd>
        </dl>
        <button
          type="button"
          class="btn-primary"
          :disabled="rosterJobStarting || rosterJob?.status === 'QUEUED' || rosterJob?.status === 'RUNNING'"
          @click="startMissingMoveSync"
        >
          <span v-if="rosterJobStarting || rosterJob?.status === 'QUEUED' || rosterJob?.status === 'RUNNING'" class="material-symbols-rounded spin sm">progress_activity</span>
          {{ rosterJobStarting || rosterJob?.status === 'QUEUED' || rosterJob?.status === 'RUNNING'
            ? t('admin.schedule.rosterJobRunning')
            : t('admin.schedule.rosterJobStart') }}
        </button>
      </div>

      <div class="actions">
        <button
          type="button"
          class="btn-primary"
          :disabled="running"
          @click="runNow"
        >
          <span v-if="running" class="material-symbols-rounded spin sm">progress_activity</span>
          {{ running ? t('admin.schedule.running') : t('admin.schedule.runNow') }}
        </button>
      </div>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.historyTitle') }}</h2>
        <p class="hint history-hint">{{ t('admin.schedule.historyHint') }}</p>
        <p v-if="historyLoading" class="result-empty">{{ t('common.loading') }}</p>
        <p v-else-if="!historyRows.length" class="result-empty">{{ t('admin.schedule.historyEmpty') }}</p>
        <div v-else class="history-list">
          <article v-for="row in historyRows" :key="row.id" class="history-item">
            <div class="history-head">
              <span class="history-status" :class="(row.status || '').toLowerCase()">{{ statusLabel(row.status) }}</span>
              <span class="history-trigger">{{ triggerLabel(row.triggerType) }}</span>
            </div>
            <dl class="kv history-kv">
              <dt>{{ t('admin.schedule.historyStartedAt') }}</dt>
              <dd>{{ formatDt(row.startedAt) }}</dd>
              <dt>{{ t('admin.schedule.historyFinishedAt') }}</dt>
              <dd>{{ formatDt(row.finishedAt) }}</dd>
              <dt v-if="row.sync?.errors != null">{{ t('admin.schedule.syncErrors') }}</dt>
              <dd v-if="row.sync?.errors != null" :class="{ 'val-warn': Number(row.sync.errors) > 0 }">{{ row.sync.errors }}</dd>
              <dt v-if="row.message">{{ t('admin.schedule.historyMessage') }}</dt>
              <dd v-if="row.message">{{ row.message }}</dd>
            </dl>
          </article>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.admin-schedule {
  padding: 0;
  max-width: 720px;
}

.page-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 1.4rem;
  color: var(--text-primary, #f1f5f9);
  margin: 0 0 8px;
}
.page-title .material-symbols-rounded {
  font-size: 28px;
  color: var(--accent, #f97316);
}

.page-sub {
  color: var(--text-muted, #94a3b8);
  font-size: 0.95rem;
  margin: 0 0 24px;
}

.loading-state {
  display: flex;
  justify-content: center;
  padding: 48px 0;
}
.loading-state .material-symbols-rounded {
  font-size: 32px;
  color: var(--accent, #f97316);
}
.spin {
  animation: spin 0.9s linear infinite;
}
.sm {
  font-size: 18px;
  vertical-align: middle;
  margin-right: 8px;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.card {
  background: var(--bg-card, #1e293b);
  border: 1px solid var(--border, #334155);
  border-radius: 12px;
  padding: 20px;
  margin-bottom: 20px;
}

.card-result-wrap {
  border-color: rgba(148, 163, 184, 0.25);
}

.result-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
.section-icon {
  font-size: 22px;
  color: var(--accent, #f97316);
}

.result-state.running {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--text-secondary, #e2e8f0);
  font-size: 0.95rem;
  line-height: 1.5;
}

.result-empty {
  margin: 0;
  color: var(--text-muted, #94a3b8);
  font-size: 0.95rem;
  line-height: 1.55;
}

.result-success {
  margin: 0 0 16px;
  font-size: 0.95rem;
  color: #86efac;
  display: flex;
  align-items: center;
  gap: 6px;
}
.ok-inline {
  font-size: 20px;
  color: #34d399;
}

.result-warn {
  margin: 0 0 12px;
  color: #fcd34d;
  font-size: 0.9rem;
}

.result-err {
  margin: 0;
}

.sub-title {
  font-size: 0.95rem;
  color: var(--text-secondary, #e2e8f0);
  margin: 20px 0 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border, #334155);
}

.card-title {
  font-size: 1rem;
  color: var(--text-secondary, #e2e8f0);
  margin: 0 0 12px;
}

.history-hint {
  margin-top: -4px;
  margin-bottom: 14px;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.history-item {
  border: 1px solid var(--border, #334155);
  border-radius: 10px;
  padding: 12px;
  background: rgba(15, 23, 42, 0.3);
}

.history-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.history-status {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
}

.history-status.success {
  color: #34d399;
  background: rgba(16, 185, 129, 0.12);
}
.history-status.failed {
  color: #f87171;
  background: rgba(239, 68, 68, 0.12);
}
.history-status.skipped {
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.12);
}

.history-trigger {
  font-size: 0.75rem;
  color: var(--text-muted, #94a3b8);
}

.history-kv {
  grid-template-columns: 100px 1fr;
  font-size: 0.86rem;
}

.kv {
  display: grid;
  grid-template-columns: 160px 1fr;
  gap: 8px 16px;
  margin: 0;
  font-size: 0.95rem;
}
.kv dt {
  color: var(--text-muted, #94a3b8);
  margin: 0;
}
.kv dd {
  margin: 0;
  color: var(--text-primary, #f1f5f9);
}
.kv dd.val-warn {
  color: #fca5a5;
  font-weight: 600;
}
.kv code {
  font-size: 0.9rem;
  background: rgba(0, 0, 0, 0.25);
  padding: 2px 8px;
  border-radius: 6px;
}

.hint {
  margin: 16px 0 0;
  font-size: 0.85rem;
  color: var(--text-muted, #94a3b8);
  line-height: 1.5;
}

.actions {
  margin-bottom: 20px;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border: none;
  border-radius: 10px;
  background: var(--accent, #f97316);
  color: #0f172a;
  font-weight: 600;
  cursor: pointer;
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.msg {
  margin: 0 0 16px;
  padding: 12px 14px;
  border-radius: 8px;
  font-size: 0.9rem;
}
.msg-err {
  background: rgba(239, 68, 68, 0.15);
  color: #fca5a5;
  border: 1px solid rgba(239, 68, 68, 0.35);
}

.raw-wrap {
  margin-top: 20px;
  font-size: 0.85rem;
  color: var(--text-muted, #94a3b8);
}
.raw-wrap summary {
  cursor: pointer;
  user-select: none;
}
.json {
  margin: 10px 0 0;
  padding: 12px;
  background: rgba(0, 0, 0, 0.35);
  border-radius: 8px;
  font-size: 0.75rem;
  overflow-x: auto;
  color: var(--text-secondary, #e2e8f0);
}
</style>
