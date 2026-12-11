<script setup>
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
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

const config = ref({
  jobName: '',
  syncEnabled: false,
  syncCron: '',
  activeVgcFormat: '',
  serverTimeZone: '',
})

const opggConfig = ref({
  jobName: '',
  syncEnabled: false,
  syncCron: '',
  nextTriggerAt: '',
})
const opggRunning = ref(false)
const opggRunError = ref('')
const opggLastResult = ref(null)

const battleDataConfig = ref({ jobName: '', syncEnabled: false, syncCron: '', nextTriggerAt: '' })
const battleDataRunning = ref(false)
const battleDataRunError = ref('')
const battleDataLastResult = ref(null)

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
    const bd = data.battleData && typeof data.battleData === 'object' ? data.battleData : {}
    battleDataConfig.value = {
      jobName: bd.jobName ?? 'battleDataRankedDaily',
      syncEnabled: !!bd.syncEnabled,
      syncCron: bd.syncCron ?? '',
      nextTriggerAt: bd.nextTriggerAt ?? '',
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

async function runBattleDataNow() {
  battleDataRunning.value = true
  battleDataRunError.value = ''
  try {
    const { data } = await adminApi.runBattleDataSchedule()
    battleDataLastResult.value = data
  } catch (e) {
    console.error(e)
    const d = e.response?.data
    const msg = typeof d === 'string' ? d : (d?.error ?? d?.message ?? e.message)
    battleDataRunError.value = msg ? `${t('admin.schedule.runError')}: ${msg}` : t('admin.schedule.runError')
  } finally {
    battleDataRunning.value = false
    loadHistory()
  }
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

// ─── 官方資料同步（官方名單 + PokeAPI + Showdown）───
const OFFICIAL_KINDS = [
  { kind: 'MOVES', labelKey: 'admin.schedule.officialMoves' },
  { kind: 'ITEMS', labelKey: 'admin.schedule.officialItems' },
  { kind: 'LEARNSETS', labelKey: 'admin.schedule.officialLearnsets' },
]
const officialJob = ref(null)
const officialError = ref('')
const officialStarting = ref(false)
const officialPrune = ref(false)
let officialPoll = null

/**
 * 每種資料最近一次成功的「試算」結果。寫入前必須先試算，而且勾選「刪除關聯」與否要和試算時一致，
 * 確認框才能告訴管理者實際會新增／刪除幾筆。
 */
const lastDryRuns = ref({})
const applyConfirm = ref(null)
const applyError = ref('')

function dryRunKey(kind, prune) {
  return `${kind}:${kind === 'LEARNSETS' && prune ? 'prune' : 'keep'}`
}

function dryRunFor(kind) {
  return lastDryRuns.value[dryRunKey(kind, officialPrune.value)] || null
}

watch(officialJob, (job) => {
  if (job?.status === 'SUCCEEDED' && job.dryRun && job.result) {
    const prune = Boolean(job.result.prune ?? job.prune)
    lastDryRuns.value = {
      ...lastDryRuns.value,
      [dryRunKey(job.kind, prune)]: { result: job.result, finishedAt: job.finishedAt },
    }
  }
})

const officialBusy = computed(() =>
  officialStarting.value || ['QUEUED', 'RUNNING'].includes(officialJob.value?.status))

/** 結果摘要：數值直接顯示，清單顯示筆數（完整內容見原始 JSON） */
const officialSummary = computed(() => {
  const result = officialJob.value?.result
  if (!result || typeof result !== 'object') return []
  return Object.entries(result)
    .filter(([key]) => !['dryRun', 'prune'].includes(key))
    .map(([key, value]) => [key, Array.isArray(value) ? value.length : value])
})

const officialRawJson = computed(() =>
  officialJob.value ? JSON.stringify(officialJob.value.result ?? officialJob.value, null, 2) : '')

function officialKindLabel(kind) {
  const entry = OFFICIAL_KINDS.find(k => k.kind === kind)
  return entry ? t(entry.labelKey) : kind
}

function stopOfficialPolling() {
  if (officialPoll) {
    window.clearInterval(officialPoll)
    officialPoll = null
  }
}

async function refreshOfficialJob() {
  if (!officialJob.value?.id) return
  try {
    const { data } = await rosterAdminApi.getOfficialSyncJob(officialJob.value.id)
    officialJob.value = data
    if (['SUCCEEDED', 'FAILED'].includes(data.status)) stopOfficialPolling()
  } catch (e) {
    officialError.value = e.response?.data?.error || e.message
    stopOfficialPolling()
  }
}

function requestOfficialApply(kind) {
  const dry = dryRunFor(kind)
  if (!dry) return
  const prune = kind === 'LEARNSETS' && officialPrune.value
  const r = dry.result || {}
  applyError.value = ''
  applyConfirm.value = {
    kind,
    prune,
    label: officialKindLabel(kind),
    toAdd: r.linksToAdd,
    toRemove: prune ? (r.linksNotInShowdown ?? 0) : 0,
    dryRunAt: dry.finishedAt,
  }
}

async function confirmOfficialApply() {
  const c = applyConfirm.value
  if (!c) return
  const ok = await startOfficialSync(c.kind, false)
  if (ok) applyConfirm.value = null
  else applyError.value = officialError.value || t('admin.schedule.officialApplyFailed')
}

async function startOfficialSync(kind, dryRun) {
  officialStarting.value = true
  officialError.value = ''
  try {
    const prune = kind === 'LEARNSETS' && officialPrune.value
    const { data } = await rosterAdminApi.startOfficialSyncJob(kind, dryRun, prune)
    officialJob.value = data
    stopOfficialPolling()
    officialPoll = window.setInterval(refreshOfficialJob, 3000)
    return true
  } catch (e) {
    officialError.value = e.response?.status === 401
      ? t('admin.schedule.sessionExpired')
      : (e.response?.data?.error || e.message)
    return false
  } finally {
    officialStarting.value = false
  }
}

onUnmounted(stopOfficialPolling)

// ─── 單隻寶可夢：Showdown 可學招式 ─────────────────────
const singleApiName = ref('')
const singlePrune = ref(false)
const singleBusy = ref(false)
const singleError = ref('')
const singleResult = ref(null)
const singleConfirm = ref(false)

const singleKey = computed(() => `${singleApiName.value.trim().toLowerCase()}:${singlePrune.value}`)
const singleDiff = computed(() => singleResult.value?.report?.speciesDiffs?.[0] || null)
// 寫入前必須先以相同 apiName、相同刪除設定試算過
const singleCanApply = computed(() =>
  !!singleResult.value && singleResult.value.dryRun && singleResult.value.key === singleKey.value)
const singleToRemove = computed(() =>
  singlePrune.value ? (singleDiff.value?.notInShowdown?.length ?? 0) : 0)

watch(singleKey, () => { singleError.value = '' })

async function runSingleLearnset(dryRun) {
  const apiName = singleApiName.value.trim().toLowerCase()
  if (!apiName) return
  singleBusy.value = true
  singleError.value = ''
  try {
    const { data } = await rosterAdminApi.syncPokemonLearnset(apiName, dryRun, singlePrune.value)
    singleResult.value = { key: singleKey.value, apiName, dryRun, prune: singlePrune.value, report: data }
    singleConfirm.value = false
  } catch (e) {
    singleError.value = e.response?.status === 401
      ? t('admin.schedule.sessionExpired')
      : e.response?.status === 404
        ? t('admin.schedule.singleNotFound', { name: apiName })
        : (e.response?.data?.error || e.message)
  } finally {
    singleBusy.value = false
  }
}

function requestSingleApply() {
  if (!singleCanApply.value) return
  if (singleToRemove.value) singleConfirm.value = true
  else runSingleLearnset(false)
}
</script>

<template>
  <div class="admin-schedule">
    <h1 class="page-title">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">schedule</span>
      {{ t('admin.schedule.title') }}
    </h1>
    <p class="page-sub">{{ t('admin.schedule.subtitle') }}</p>

    <div v-if="loading" class="loading-state">
      <span translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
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
            <span v-if="opggRunning" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
            {{ opggRunning ? t('admin.schedule.running') : t('admin.schedule.opggRunNow') }}
          </button>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.battleDataSection') }}</h2>
        <dl class="kv">
          <dt>{{ t('admin.schedule.jobName') }}</dt>
          <dd><code>{{ battleDataConfig.jobName }}</code></dd>
          <dt>{{ t('admin.schedule.syncEnabled') }}</dt>
          <dd>{{ battleDataConfig.syncEnabled ? t('admin.schedule.yes') : t('admin.schedule.no') }}</dd>
          <dt>{{ t('admin.schedule.syncCron') }}</dt>
          <dd><code>{{ battleDataConfig.syncCron || '—' }}</code></dd>
          <dt v-if="battleDataConfig.nextTriggerAt">{{ t('admin.schedule.battleDataNextRun') }}</dt>
          <dd v-if="battleDataConfig.nextTriggerAt">{{ formatDt(battleDataConfig.nextTriggerAt) }}</dd>
        </dl>
        <p class="hint">{{ t('admin.schedule.battleDataHint') }}</p>
        <p v-if="battleDataRunError" class="msg msg-err">{{ battleDataRunError }}</p>
        <p v-else-if="battleDataLastResult" class="hint">
          {{ battleDataLastResult.ok
            ? t('admin.schedule.battleDataResult', { n: battleDataLastResult.requestsUsed ?? 0 })
            : (battleDataLastResult.message || t('admin.schedule.runError')) }}
        </p>
        <div class="actions">
          <button type="button" class="btn-primary" :disabled="battleDataRunning" @click="runBattleDataNow">
            <span v-if="battleDataRunning" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
            {{ battleDataRunning ? t('admin.schedule.battleDataRunning') : t('admin.schedule.battleDataRunNow') }}
          </button>
        </div>
      </div>

      <!-- 執行結果固定顯示在按鈕上方，避免以為沒有區塊 -->
      <div class="card card-result-wrap">
        <h2 class="card-title result-heading">
          <span translate="no" class="material-symbols-rounded section-icon" aria-hidden="true">fact_check</span>
          {{ t('admin.schedule.resultTitle') }}
        </h2>

        <div v-if="running" class="result-state running">
          <span translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
          <span>{{ t('admin.schedule.resultRunningHint') }}</span>
        </div>

        <p v-else-if="runError" class="msg msg-err result-err">{{ runError }}</p>

        <p v-else-if="!lastResult" class="result-empty">{{ t('admin.schedule.resultEmpty') }}</p>

        <p v-else-if="lastResult.skipped === true" class="result-empty">
          {{ t('admin.schedule.resultSkipped') }}
        </p>

        <template v-else-if="showSuccessDetail">
          <p class="result-success">
            <span translate="no" class="material-symbols-rounded ok-inline" aria-hidden="true">check_circle</span>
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
          <span v-if="rosterJobStarting || rosterJob?.status === 'QUEUED' || rosterJob?.status === 'RUNNING'" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
          {{ rosterJobStarting || rosterJob?.status === 'QUEUED' || rosterJob?.status === 'RUNNING'
            ? t('admin.schedule.rosterJobRunning')
            : t('admin.schedule.rosterJobStart') }}
        </button>
      </div>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.officialTitle') }}</h2>
        <p class="hint roster-hint">{{ t('admin.schedule.officialHint') }}</p>
        <p v-if="officialError" class="msg msg-err">{{ officialError }}</p>

        <div v-for="entry in OFFICIAL_KINDS" :key="entry.kind" class="official-row">
          <span class="official-label">{{ t(entry.labelKey) }}</span>
          <button type="button" class="btn-secondary" :disabled="officialBusy"
                  @click="startOfficialSync(entry.kind, true)">
            {{ t('admin.schedule.officialDryRun') }}
          </button>
          <button type="button" class="btn-primary" :disabled="officialBusy || !dryRunFor(entry.kind)"
                  :aria-describedby="!dryRunFor(entry.kind) ? `need-dry-${entry.kind}` : undefined"
                  @click="requestOfficialApply(entry.kind)">
            {{ t('admin.schedule.officialApply') }}
          </button>
          <span v-if="!dryRunFor(entry.kind)" :id="`need-dry-${entry.kind}`" class="hint official-need-dry">
            {{ t('admin.schedule.officialNeedDryRun') }}
          </span>
        </div>
        <label class="official-prune">
          <input v-model="officialPrune" type="checkbox" :disabled="officialBusy">
          {{ t('admin.schedule.officialPrune') }}
        </label>
        <p class="hint official-prune-warn">{{ t('admin.schedule.officialPruneWarn') }}</p>

        <ConfirmDialog
          :open="!!applyConfirm"
          :title="t('admin.schedule.officialApplyTitle', { kind: applyConfirm?.label || '' })"
          :confirm-label="applyConfirm?.toRemove ? t('admin.schedule.officialApplyDelete', { n: applyConfirm.toRemove }) : t('admin.schedule.officialApply')"
          :danger="!!applyConfirm?.toRemove"
          :require-text="applyConfirm?.toRemove ? t('admin.schedule.officialDeleteWord') : ''"
          :busy="officialStarting"
          :error="applyError"
          @confirm="confirmOfficialApply"
          @cancel="applyConfirm = null"
        >
          <template v-if="applyConfirm">
            <p>{{ t('admin.schedule.officialApplyBasedOn', { time: formatDt(applyConfirm.dryRunAt) }) }}</p>
            <p v-if="applyConfirm.toAdd != null">{{ t('admin.schedule.officialApplyAdd', { n: applyConfirm.toAdd }) }}</p>
            <p v-if="applyConfirm.toRemove">
              <strong>{{ t('admin.schedule.officialApplyRemove', { n: applyConfirm.toRemove }) }}</strong>
            </p>
            <p v-else-if="applyConfirm.kind === 'LEARNSETS'">{{ t('admin.schedule.officialApplyNoRemove') }}</p>
          </template>
        </ConfirmDialog>

        <template v-if="officialJob">
          <p v-if="officialBusy" class="hint">
            <span translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
            {{ t('admin.schedule.officialRunning') }}
          </p>
          <dl class="kv roster-job">
            <dt>{{ t('admin.schedule.rosterJobStatus') }}</dt>
            <dd><code>{{ officialKindLabel(officialJob.kind) }} · {{ officialJob.status }}</code></dd>
            <dt>{{ t('admin.schedule.officialMode') }}</dt>
            <dd>{{ officialJob.dryRun ? t('admin.schedule.officialModeDryRun') : t('admin.schedule.officialModeApply') }}</dd>
            <dt>{{ t('admin.schedule.rosterJobStartedAt') }}</dt>
            <dd>{{ formatDt(officialJob.startedAt) }}</dd>
            <dt v-if="officialJob.finishedAt">{{ t('admin.schedule.finishedAt') }}</dt>
            <dd v-if="officialJob.finishedAt">{{ formatDt(officialJob.finishedAt) }}</dd>
          </dl>
          <p v-if="officialJob.error" class="msg msg-err">{{ officialJob.error }}</p>
          <template v-if="officialSummary.length">
            <h3 class="sub-title">{{ t('admin.schedule.officialSummary') }}</h3>
            <dl class="kv">
              <template v-for="[key, value] in officialSummary" :key="key">
                <dt><code>{{ key }}</code></dt>
                <dd>{{ value }}</dd>
              </template>
            </dl>
            <details class="raw-wrap">
              <summary>{{ t('admin.schedule.rawJson') }}</summary>
              <pre class="json">{{ officialRawJson }}</pre>
            </details>
          </template>
        </template>
      </div>

      <div class="card">
        <h2 class="card-title">{{ t('admin.schedule.singleTitle') }}</h2>
        <p class="hint roster-hint">{{ t('admin.schedule.singleHint') }}</p>
        <p v-if="singleError" class="msg msg-err">{{ singleError }}</p>

        <div class="official-row">
          <label class="official-label" for="single-api-name">{{ t('admin.schedule.singleApiName') }}</label>
          <input id="single-api-name" v-model="singleApiName" class="single-input" type="text"
                 placeholder="heatran" autocomplete="off" :disabled="singleBusy"
                 @keydown.enter.prevent="runSingleLearnset(true)">
          <button type="button" class="btn-secondary" :disabled="singleBusy || !singleApiName.trim()"
                  @click="runSingleLearnset(true)">
            {{ t('admin.schedule.officialDryRun') }}
          </button>
          <button type="button" class="btn-primary" :disabled="singleBusy || !singleCanApply"
                  :aria-describedby="!singleCanApply ? 'single-need-dry' : undefined"
                  @click="requestSingleApply">
            {{ t('admin.schedule.officialApply') }}
          </button>
          <span v-if="!singleCanApply" id="single-need-dry" class="hint official-need-dry">
            {{ t('admin.schedule.officialNeedDryRun') }}
          </span>
        </div>
        <label class="official-prune">
          <input v-model="singlePrune" type="checkbox" :disabled="singleBusy">
          {{ t('admin.schedule.officialPrune') }}
        </label>
        <p class="hint official-prune-warn">{{ t('admin.schedule.officialPruneWarn') }}</p>

        <ConfirmDialog
          :open="singleConfirm"
          :title="t('admin.schedule.singleApplyTitle', { name: singleResult?.apiName || '' })"
          :confirm-label="t('admin.schedule.officialApplyDelete', { n: singleToRemove })"
          danger
          :require-text="t('admin.schedule.officialDeleteWord')"
          :busy="singleBusy"
          :error="singleError"
          @confirm="runSingleLearnset(false)"
          @cancel="singleConfirm = false"
        >
          <p v-if="singleDiff">{{ t('admin.schedule.officialApplyAdd', { n: singleDiff.missingInDb.length }) }}</p>
          <p v-if="singleDiff">
            <strong>{{ t('admin.schedule.officialApplyRemove', { n: singleToRemove }) }}</strong>
            {{ singleDiff.notInShowdown.join(', ') }}
          </p>
        </ConfirmDialog>

        <template v-if="singleResult">
          <dl class="kv roster-job">
            <dt>{{ t('admin.schedule.singleApiName') }}</dt>
            <dd><code>{{ singleResult.apiName }}</code></dd>
            <dt>{{ t('admin.schedule.officialMode') }}</dt>
            <dd>{{ singleResult.dryRun ? t('admin.schedule.officialModeDryRun') : t('admin.schedule.officialModeApply') }}</dd>
            <template v-if="singleDiff">
              <dt>{{ t('admin.schedule.singleMissing', { n: singleDiff.missingInDb.length }) }}</dt>
              <dd>{{ singleDiff.missingInDb.join(', ') || '—' }}</dd>
              <dt>{{ t('admin.schedule.singleExtra', { n: singleDiff.notInShowdown.length }) }}</dt>
              <dd>{{ singleDiff.notInShowdown.join(', ') || '—' }}</dd>
            </template>
            <template v-else>
              <dt>{{ t('admin.schedule.rosterJobStatus') }}</dt>
              <dd>{{ singleResult.report?.unmatchedPokemon?.length
                ? t('admin.schedule.singleUnmatched')
                : singleResult.report?.megaSkipped
                  ? t('admin.schedule.singleMega')
                  : t('admin.schedule.singleIdentical') }}</dd>
            </template>
            <dt v-if="!singleResult.dryRun">{{ t('admin.schedule.singleRemoved') }}</dt>
            <dd v-if="!singleResult.dryRun">{{ singleResult.report?.linksRemoved ?? 0 }}</dd>
          </dl>
        </template>
      </div>

      <div class="actions">
        <button
          type="button"
          class="btn-primary"
          :disabled="running"
          @click="runNow"
        >
          <span v-if="running" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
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
  font-size: var(--fs-xl);
  color: var(--text-primary);
  margin: 0 0 8px;
}
.page-title .material-symbols-rounded {
  font-size: 28px;
  color: var(--accent);
}

.page-sub {
  color: var(--text-muted);
  font-size: var(--fs-md);
  margin: 0 0 24px;
}

.loading-state {
  display: flex;
  justify-content: center;
  padding: 48px 0;
}
.loading-state .material-symbols-rounded {
  font-size: 32px;
  color: var(--accent);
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
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 20px;
  margin-bottom: 20px;
}

.card-result-wrap {
  border-color: var(--border-light);
}

.result-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
.section-icon {
  font-size: 22px;
  color: var(--accent);
}

.result-state.running {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--text-secondary);
  font-size: var(--fs-md);
  line-height: 1.5;
}

.result-empty {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-md);
  line-height: 1.55;
}

.result-success {
  margin: 0 0 16px;
  font-size: var(--fs-md);
  color: var(--success);
  display: flex;
  align-items: center;
  gap: 6px;
}
.ok-inline {
  font-size: 20px;
  color: var(--success);
}

.result-warn {
  margin: 0 0 12px;
  color: var(--warning);
  font-size: var(--fs-sm);
}

.result-err {
  margin: 0;
}

.sub-title {
  font-size: var(--fs-md);
  color: var(--text-secondary);
  margin: 20px 0 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border);
}

.card-title {
  font-size: var(--fs-md);
  color: var(--text-secondary);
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
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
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
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
  font-weight: 700;
}

.history-status.success {
  color: var(--success);
  background: color-mix(in srgb, var(--success) 12%, transparent);
}
.history-status.failed {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.history-status.skipped {
  color: var(--warning);
  background: color-mix(in srgb, var(--warning) 12%, transparent);
}

.history-trigger {
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.history-kv {
  grid-template-columns: 100px 1fr;
  font-size: var(--fs-sm);
}

.kv {
  display: grid;
  grid-template-columns: 160px 1fr;
  gap: 8px 16px;
  margin: 0;
  font-size: var(--fs-md);
}
.kv dt {
  color: var(--text-muted);
  margin: 0;
}
.kv dd {
  margin: 0;
  color: var(--text-primary);
}
.kv dd.val-warn {
  color: var(--danger);
  font-weight: 600;
}
.kv code {
  font-size: var(--fs-sm);
  background: rgba(0, 0, 0, 0.25);
  padding: 2px 8px;
  border-radius: var(--radius-xs);
}

.hint {
  margin: 16px 0 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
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
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 600;
  cursor: pointer;
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
}
.btn-secondary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.official-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.official-label {
  min-width: 96px;
  font-weight: 600;
}
.official-need-dry { font-size: var(--fs-xs); }
.single-input {
  min-width: 160px;
  padding: 6px 10px;
  border: 1px solid var(--border, #ccc);
  border-radius: 8px;
  font: inherit;
  background: transparent;
  color: inherit;
}
.official-prune-warn { margin-top: 4px; font-size: var(--fs-xs); }
.official-prune {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 12px;
  font-size: 0.9em;
}

.msg {
  margin: 0 0 16px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
}
.msg-err {
  background: color-mix(in srgb, var(--danger) 15%, transparent);
  color: var(--danger);
  border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
}

.raw-wrap {
  margin-top: 20px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.raw-wrap summary {
  cursor: pointer;
  user-select: none;
}
.json {
  margin: 10px 0 0;
  padding: 12px;
  background: rgba(0, 0, 0, 0.35);
  border-radius: var(--radius-sm);
  font-size: var(--fs-xs);
  overflow-x: auto;
  color: var(--text-secondary);
}
</style>
