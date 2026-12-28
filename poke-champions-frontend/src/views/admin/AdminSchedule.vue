<script setup>
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { adminApi } from '../../api/adminApi'
import { rosterAdminApi } from '../../api/rosterAdmin'
import { runTournamentTeamRefresh } from '../../utils/tournamentTeamRefresh'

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
const metaRollConfig = ref({ jobName: '', syncEnabled: false, syncCron: '', nextTriggerAt: '', season: '', capturedAt: '' })
const metaRollRunning = ref(false)
const metaRollRunError = ref('')
const metaRollLastResult = ref(null)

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
    const mr = data.metaRoll && typeof data.metaRoll === 'object' ? data.metaRoll : {}
    metaRollConfig.value = {
      jobName: mr.jobName ?? 'metaRollSync',
      syncEnabled: !!mr.syncEnabled,
      syncCron: mr.syncCron ?? '',
      nextTriggerAt: mr.nextTriggerAt ?? '',
      season: mr.season ?? '',
      capturedAt: mr.capturedAt ?? '',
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

// ─── 修正已匯入的賽事隊伍 ─────────────────────────────
const teamRefreshBusy = ref(false)
const teamRefreshError = ref('')
const teamRefreshProgress = ref(null)
/** 最近一次完成的執行：{ dryRun, finishedAt, report } */
const teamRefreshResult = ref(null)
const teamRefreshConfirm = ref(false)

// 寫入前必須先試算，而且要有需要更新的隊伍；寫入後要再寫入得重新試算
const teamRefreshCanApply = computed(() =>
  !!teamRefreshResult.value?.dryRun && teamRefreshResult.value.report.teamsUpdated > 0)

const teamRefreshStats = computed(() => {
  const r = teamRefreshResult.value?.report
  if (!r) return []
  return [
    ['teamRefreshChecked', r.teamsChecked],
    [teamRefreshResult.value.dryRun ? 'teamRefreshToUpdate' : 'teamRefreshUpdated', r.teamsUpdated],
    ['teamRefreshItems', r.teamsWithItemsAdded],
    ['teamRefreshMembers', r.teamsWithMembersAdded],
    ['teamRefreshKept', r.teamsKept],
    ['teamRefreshErrors', r.errors],
  ]
})

async function runTeamRefresh(dryRun) {
  teamRefreshBusy.value = true
  teamRefreshError.value = ''
  teamRefreshProgress.value = null
  // 失敗時不能留著舊的試算結果當成這次的依據
  if (dryRun) teamRefreshResult.value = null
  try {
    const report = await runTournamentTeamRefresh(adminApi.refreshTournamentTeams, {
      dryRun,
      onProgress: (done, total) => { teamRefreshProgress.value = { done, total } },
    })
    teamRefreshResult.value = { dryRun, finishedAt: new Date().toISOString(), report }
    teamRefreshConfirm.value = false
  } catch (e) {
    console.error(e)
    const msg = e.response?.status === 401
      ? t('admin.schedule.sessionExpired')
      : (e.response?.data?.error || e.message)
    teamRefreshError.value = !dryRun && e.partial?.teamsUpdated
      ? `${msg} ${t('admin.schedule.teamRefreshPartial', { n: e.partial.teamsUpdated })}`
      : msg
  } finally {
    teamRefreshBusy.value = false
  }
}

async function runMetaRollNow() {
  metaRollRunning.value = true
  metaRollRunError.value = ''
  try {
    const { data } = await adminApi.runMetaRollSchedule()
    metaRollLastResult.value = data
  } catch (e) {
    console.error(e)
    const d = e.response?.data
    const msg = typeof d === 'string' ? d : (d?.error ?? d?.message ?? e.message)
    metaRollRunError.value = msg ? `${t('admin.schedule.runError')}: ${msg}` : t('admin.schedule.runError')
  } finally {
    metaRollRunning.value = false
    loadSchedule()
    loadHistory()
  }
}

// ─── 顯示用小工具 ─────────────────────────────────────
const JOB_LABELS = {
  limitlessVgcDaily: 'Limitless',
  opggRankedDaily: 'OP.GG',
  battleDataRankedDaily: 'Battle Data',
  metaRollSync: 'MetaRoll',
}

function historyJobLabel(row) {
  const name = row?.result?.jobName
  if (!name) return 'Limitless'
  return JOB_LABELS[name] || name
}

function formatDuration(start, end) {
  const a = new Date(start).getTime()
  const b = new Date(end).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '—'
  const sec = Math.round((b - a) / 1000)
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = String(sec % 60).padStart(2, '0')
  return `${m}m ${s}s`
}

/** 背景工作狀態 → 標籤顏色與文字 */
const JOB_STATUS_TONE = { QUEUED: 'warn', RUNNING: 'run', SUCCEEDED: 'ok', FAILED: 'bad' }
function jobStatusTone(status) {
  return JOB_STATUS_TONE[status] || 'muted'
}
function jobStatusLabel(status) {
  return JOB_STATUS_TONE[status] ? t(`admin.schedule.jobStatus${status}`) : (status || '—')
}

const rosterBusy = computed(() =>
  rosterJobStarting.value || ['QUEUED', 'RUNNING'].includes(rosterJob.value?.status))

const rosterProgressPct = computed(() => {
  const j = rosterJob.value
  if (!j?.total) return null
  return Math.min(100, Math.round((j.completed / j.total) * 100))
})
</script>

<template>
  <div class="admin-schedule">
    <header class="page-head">
      <h1 class="page-title">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">schedule</span>
        {{ t('admin.schedule.title') }}
      </h1>
      <p class="page-sub">{{ t('admin.schedule.subtitle') }}</p>
    </header>

    <div v-if="loading" class="loading-state">
      <span translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
    </div>

    <template v-else>
      <p v-if="error" class="msg msg-err">{{ error }}</p>

      <!-- ─── 定時排程 ─── -->
      <section class="section">
        <div class="section-head">
          <h2>{{ t('admin.schedule.scheduledSection') }}</h2>
          <p class="section-sub">{{ t('admin.schedule.scheduledSectionHint') }}</p>
        </div>

        <div class="job-grid">
          <!-- Limitless -->
          <article class="card job-card">
            <header class="job-head">
              <h3 class="job-title">{{ t('admin.schedule.limitlessSection') }}</h3>
              <span class="badge" :class="config.syncEnabled ? 'ok' : 'muted'">
                {{ config.syncEnabled ? t('admin.schedule.statusEnabled') : t('admin.schedule.statusDisabled') }}
              </span>
            </header>
            <dl class="kv">
              <dt>{{ t('admin.schedule.syncCron') }}</dt>
              <dd><code>{{ config.syncCron || '—' }}</code></dd>
              <dt>{{ t('admin.schedule.activeFormat') }}</dt>
              <dd><code>{{ config.activeVgcFormat || '—' }}</code></dd>
              <dt>{{ t('admin.schedule.serverTimeZone') }}</dt>
              <dd><code>{{ config.serverTimeZone || '—' }}</code></dd>
              <dt>{{ t('admin.schedule.jobName') }}</dt>
              <dd><code class="muted-code">{{ config.jobName }}</code></dd>
            </dl>
            <details class="more">
              <summary>{{ t('admin.schedule.moreInfo') }}</summary>
              <p>{{ t('admin.schedule.cronHint') }}</p>
            </details>
            <p v-if="runError" class="msg msg-err">{{ runError }}</p>
            <div class="job-actions">
              <button type="button" class="btn-primary" :disabled="running" @click="runNow">
                <span v-if="running" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
                {{ running ? t('admin.schedule.running') : t('admin.schedule.runNow') }}
              </button>
            </div>
          </article>

          <!-- Battle Data -->
          <article class="card job-card">
            <header class="job-head">
              <h3 class="job-title">{{ t('admin.schedule.battleDataSection') }}</h3>
              <span class="badge" :class="battleDataConfig.syncEnabled ? 'ok' : 'muted'">
                {{ battleDataConfig.syncEnabled ? t('admin.schedule.statusEnabled') : t('admin.schedule.statusDisabled') }}
              </span>
            </header>
            <dl class="kv">
              <dt>{{ t('admin.schedule.syncCron') }}</dt>
              <dd><code>{{ battleDataConfig.syncCron || '—' }}</code></dd>
              <dt>{{ t('admin.schedule.nextRun') }}</dt>
              <dd>{{ battleDataConfig.nextTriggerAt ? formatDt(battleDataConfig.nextTriggerAt) : '—' }}</dd>
              <dt>{{ t('admin.schedule.jobName') }}</dt>
              <dd><code class="muted-code">{{ battleDataConfig.jobName }}</code></dd>
            </dl>
            <details class="more">
              <summary>{{ t('admin.schedule.moreInfo') }}</summary>
              <p>{{ t('admin.schedule.battleDataHint') }}</p>
            </details>
            <p v-if="battleDataRunError" class="msg msg-err">{{ battleDataRunError }}</p>
            <p v-else-if="battleDataLastResult" class="inline-result" :class="battleDataLastResult.ok ? 'ok' : 'bad'">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ battleDataLastResult.ok ? 'check_circle' : 'error' }}</span>
              {{ battleDataLastResult.ok
                ? t('admin.schedule.battleDataResult', { n: battleDataLastResult.requestsUsed ?? 0 })
                : (battleDataLastResult.message || t('admin.schedule.runError')) }}
            </p>
            <div class="job-actions">
              <button type="button" class="btn-primary" :disabled="battleDataRunning" @click="runBattleDataNow">
                <span v-if="battleDataRunning" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
                {{ battleDataRunning ? t('admin.schedule.battleDataRunning') : t('admin.schedule.battleDataRunNow') }}
              </button>
            </div>
          </article>

          <!-- MetaRoll -->
          <article class="card job-card">
            <header class="job-head">
              <h3 class="job-title">{{ t('admin.schedule.metaRollSection') }}</h3>
              <span class="badge" :class="metaRollConfig.syncEnabled ? 'ok' : 'muted'">
                {{ metaRollConfig.syncEnabled ? t('admin.schedule.statusEnabled') : t('admin.schedule.statusDisabled') }}
              </span>
            </header>
            <dl class="kv">
              <dt>{{ t('admin.schedule.syncCron') }}</dt>
              <dd><code>{{ metaRollConfig.syncCron || '—' }}</code></dd>
              <dt>{{ t('admin.schedule.nextRun') }}</dt>
              <dd>{{ metaRollConfig.nextTriggerAt ? formatDt(metaRollConfig.nextTriggerAt) : '—' }}</dd>
              <dt>{{ t('admin.schedule.metaRollData') }}</dt>
              <dd>{{ metaRollConfig.season ? `${metaRollConfig.season} · ${formatDt(metaRollConfig.capturedAt)}` : '—' }}</dd>
              <dt>{{ t('admin.schedule.jobName') }}</dt>
              <dd><code class="muted-code">{{ metaRollConfig.jobName }}</code></dd>
            </dl>
            <details class="more">
              <summary>{{ t('admin.schedule.moreInfo') }}</summary>
              <p>{{ t('admin.schedule.metaRollHint') }}</p>
            </details>
            <p v-if="metaRollRunError" class="msg msg-err">{{ metaRollRunError }}</p>
            <p v-else-if="metaRollLastResult" class="inline-result" :class="metaRollLastResult.ok ? 'ok' : 'bad'">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ metaRollLastResult.ok ? 'check_circle' : 'error' }}</span>
              {{ metaRollLastResult.message || (metaRollLastResult.ok ? '' : t('admin.schedule.runError')) }}
            </p>
            <div class="job-actions">
              <button type="button" class="btn-primary" :disabled="metaRollRunning" @click="runMetaRollNow">
                <span v-if="metaRollRunning" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
                {{ metaRollRunning ? t('admin.schedule.metaRollRunning') : t('admin.schedule.metaRollRunNow') }}
              </button>
            </div>
          </article>

          <!-- OP.GG -->
          <article class="card job-card">
            <header class="job-head">
              <h3 class="job-title">{{ t('admin.schedule.opggSection') }}</h3>
              <span class="badge" :class="opggConfig.syncEnabled ? 'ok' : 'muted'">
                {{ opggConfig.syncEnabled ? t('admin.schedule.statusEnabled') : t('admin.schedule.statusDisabled') }}
              </span>
            </header>
            <dl class="kv">
              <dt>{{ t('admin.schedule.syncCron') }}</dt>
              <dd><code>{{ opggConfig.syncCron || '—' }}</code></dd>
              <dt>{{ t('admin.schedule.nextRun') }}</dt>
              <dd>{{ opggConfig.syncEnabled && opggConfig.nextTriggerAt ? formatDt(opggConfig.nextTriggerAt) : '—' }}</dd>
              <dt>{{ t('admin.schedule.jobName') }}</dt>
              <dd><code class="muted-code">{{ opggConfig.jobName }}</code></dd>
            </dl>
            <details class="more">
              <summary>{{ t('admin.schedule.moreInfo') }}</summary>
              <p>{{ t('admin.schedule.opggHint') }}</p>
            </details>
            <p v-if="opggRunError" class="msg msg-err">{{ opggRunError }}</p>
            <p v-else-if="opggLastResult" class="inline-result" :class="opggLastResult.ok ? 'ok' : 'bad'">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ opggLastResult.ok ? 'check_circle' : 'error' }}</span>
              {{ opggLastResult.ok ? t('admin.schedule.resultSuccess') : (opggLastResult.message || t('admin.schedule.runError')) }}
            </p>
            <div class="job-actions">
              <button type="button" class="btn-primary" :disabled="opggRunning" @click="runOpggNow">
                <span v-if="opggRunning" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
                {{ opggRunning ? t('admin.schedule.running') : t('admin.schedule.opggRunNow') }}
              </button>
            </div>
          </article>
        </div>

        <!-- Limitless 執行結果 -->
        <div class="card">
          <h3 class="card-title result-heading">
            <span translate="no" class="material-symbols-rounded section-icon" aria-hidden="true">fact_check</span>
            {{ t('admin.schedule.limitlessResultTitle') }}
            <span v-if="showSuccessDetail && !running" class="badge ok head-badge">{{ t('admin.schedule.resultSuccess') }}</span>
            <span v-if="showSuccessDetail && !running" class="head-time">{{ formatDt(lastResult.finishedAt) }}</span>
          </h3>

          <div v-if="running" class="result-state running">
            <span translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
            <span>{{ t('admin.schedule.resultRunningHint') }}</span>
          </div>

          <p v-else-if="runError" class="result-empty">{{ t('admin.schedule.runError') }}</p>

          <p v-else-if="!lastResult" class="result-empty">{{ t('admin.schedule.resultEmpty') }}</p>

          <p v-else-if="lastResult.skipped === true" class="result-empty">
            {{ t('admin.schedule.resultSkipped') }}
          </p>

          <template v-else-if="showSuccessDetail">
            <div class="result-cols">
              <div v-if="syncReport">
                <h4 class="sub-title">{{ t('admin.schedule.syncSection') }}</h4>
                <div class="stat-grid">
                  <div class="stat"><span class="stat-label">{{ t('admin.schedule.tournamentsTouched') }}</span><span class="stat-val">{{ syncReport.tournamentsTouched }}</span></div>
                  <div class="stat"><span class="stat-label">{{ t('admin.schedule.standingsRows') }}</span><span class="stat-val">{{ syncReport.standingsRows }}</span></div>
                  <div class="stat"><span class="stat-label">{{ t('admin.schedule.pagesFetched') }}</span><span class="stat-val">{{ syncReport.pagesFetched }}</span></div>
                  <div class="stat"><span class="stat-label">{{ t('admin.schedule.skippedTournaments') }}</span><span class="stat-val">{{ syncReport.skipped }}</span></div>
                  <div class="stat" :class="{ bad: hasSyncErrors }"><span class="stat-label">{{ t('admin.schedule.syncErrors') }}</span><span class="stat-val">{{ syncReport.errors }}</span></div>
                </div>
                <p class="meta-line"><code>{{ syncReport.game }}</code> · <code>{{ syncReport.format }}</code></p>
              </div>
              <div v-if="snapshotInfo">
                <h4 class="sub-title">{{ t('admin.schedule.snapshotSection') }}</h4>
                <div class="stat-grid">
                  <div class="stat"><span class="stat-label">{{ t('admin.schedule.totalTeams') }}</span><span class="stat-val">{{ snapshotInfo.totalTeams }}</span></div>
                  <div class="stat"><span class="stat-label">{{ t('admin.schedule.snapshotId') }}</span><span class="stat-val">#{{ snapshotInfo.id }}</span></div>
                </div>
                <p class="meta-line"><code>{{ snapshotInfo.format }}</code> · {{ t('admin.schedule.computedAt') }} {{ formatDt(snapshotInfo.computedAt) }}</p>
              </div>
            </div>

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
      </section>

      <!-- ─── 資料維護工具 ─── -->
      <section class="section">
        <div class="section-head">
          <h2>{{ t('admin.schedule.maintenanceSection') }}</h2>
          <p class="section-sub">{{ t('admin.schedule.maintenanceSectionHint') }}</p>
        </div>

        <!-- 官方資料同步 -->
        <div class="card">
          <h3 class="card-title">{{ t('admin.schedule.officialTitle') }}</h3>
          <p class="card-hint">{{ t('admin.schedule.officialHint') }}</p>
          <p v-if="officialError" class="msg msg-err">{{ officialError }}</p>

          <div class="kind-list">
            <div v-for="entry in OFFICIAL_KINDS" :key="entry.kind" class="kind-row">
              <div class="kind-info">
                <span class="kind-label">{{ t(entry.labelKey) }}</span>
                <span v-if="dryRunFor(entry.kind)" class="kind-state ok">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
                  {{ t('admin.schedule.dryRunDoneAt', { time: formatDt(dryRunFor(entry.kind).finishedAt) }) }}
                </span>
                <span v-else :id="`need-dry-${entry.kind}`" class="kind-state">
                  {{ t('admin.schedule.officialNeedDryRun') }}
                </span>
              </div>
              <div class="kind-actions">
                <button type="button" class="btn-secondary" :disabled="officialBusy"
                        @click="startOfficialSync(entry.kind, true)">
                  {{ t('admin.schedule.officialDryRun') }}
                </button>
                <button type="button" class="btn-primary" :disabled="officialBusy || !dryRunFor(entry.kind)"
                        :aria-describedby="!dryRunFor(entry.kind) ? `need-dry-${entry.kind}` : undefined"
                        @click="requestOfficialApply(entry.kind)">
                  {{ t('admin.schedule.officialApply') }}
                </button>
              </div>
            </div>
          </div>

          <div class="prune-box">
            <label class="official-prune">
              <input v-model="officialPrune" type="checkbox" :disabled="officialBusy">
              {{ t('admin.schedule.officialPrune') }}
            </label>
            <p class="prune-warn">{{ t('admin.schedule.officialPruneWarn') }}</p>
          </div>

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

          <div v-if="officialJob" class="job-result">
            <div class="job-result-head">
              <span class="badge" :class="jobStatusTone(officialJob.status)">
                <span v-if="officialBusy" translate="no" class="material-symbols-rounded spin xs" aria-hidden="true">progress_activity</span>
                {{ jobStatusLabel(officialJob.status) }}
              </span>
              <strong>{{ officialKindLabel(officialJob.kind) }}</strong>
              <span class="badge" :class="officialJob.dryRun ? 'muted' : 'warn'">
                {{ officialJob.dryRun ? t('admin.schedule.officialModeDryRun') : t('admin.schedule.officialModeApply') }}
              </span>
              <span class="head-time">
                {{ formatDt(officialJob.startedAt) }}<template v-if="officialJob.finishedAt"> · {{ formatDuration(officialJob.startedAt, officialJob.finishedAt) }}</template>
              </span>
            </div>
            <p v-if="officialBusy" class="card-hint">{{ t('admin.schedule.officialRunning') }}</p>
            <p v-if="officialJob.error" class="msg msg-err">{{ officialJob.error }}</p>
            <template v-if="officialSummary.length">
              <div class="stat-grid">
                <div v-for="[key, value] in officialSummary" :key="key" class="stat">
                  <span class="stat-label"><code>{{ key }}</code></span>
                  <span class="stat-val">{{ value }}</span>
                </div>
              </div>
              <details class="raw-wrap">
                <summary>{{ t('admin.schedule.rawJson') }}</summary>
                <pre class="json">{{ officialRawJson }}</pre>
              </details>
            </template>
          </div>
        </div>

        <!-- 單隻寶可夢 -->
        <div class="card">
          <h3 class="card-title">{{ t('admin.schedule.singleTitle') }}</h3>
          <p class="card-hint">{{ t('admin.schedule.singleHint') }}</p>
          <p v-if="singleError" class="msg msg-err">{{ singleError }}</p>

          <label class="field-label" for="single-api-name">{{ t('admin.schedule.singleApiName') }}</label>
          <div class="single-row">
            <input id="single-api-name" v-model="singleApiName" class="single-input" type="text"
                   placeholder="heatran" autocomplete="off" spellcheck="false" :disabled="singleBusy"
                   @keydown.enter.prevent="runSingleLearnset(true)">
            <div class="kind-actions">
              <button type="button" class="btn-secondary" :disabled="singleBusy || !singleApiName.trim()"
                      @click="runSingleLearnset(true)">
                <span v-if="singleBusy" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
                {{ t('admin.schedule.officialDryRun') }}
              </button>
              <button type="button" class="btn-primary" :disabled="singleBusy || !singleCanApply"
                      :aria-describedby="!singleCanApply ? 'single-need-dry' : undefined"
                      @click="requestSingleApply">
                {{ t('admin.schedule.officialApply') }}
              </button>
            </div>
          </div>
          <p v-if="!singleCanApply" id="single-need-dry" class="kind-state">{{ t('admin.schedule.officialNeedDryRun') }}</p>

          <div class="prune-box">
            <label class="official-prune">
              <input v-model="singlePrune" type="checkbox" :disabled="singleBusy">
              {{ t('admin.schedule.officialPrune') }}
            </label>
            <p class="prune-warn">{{ t('admin.schedule.officialPruneWarn') }}</p>
          </div>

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

          <div v-if="singleResult" class="job-result">
            <div class="job-result-head">
              <strong><code>{{ singleResult.apiName }}</code></strong>
              <span class="badge" :class="singleResult.dryRun ? 'muted' : 'warn'">
                {{ singleResult.dryRun ? t('admin.schedule.officialModeDryRun') : t('admin.schedule.officialModeApply') }}
              </span>
              <span v-if="!singleResult.dryRun" class="head-time">
                {{ t('admin.schedule.singleRemoved') }} {{ singleResult.report?.linksRemoved ?? 0 }}
              </span>
            </div>
            <template v-if="singleDiff">
              <div class="diff-block">
                <p class="diff-title add">{{ t('admin.schedule.singleMissing', { n: singleDiff.missingInDb.length }) }}</p>
                <div v-if="singleDiff.missingInDb.length" class="chips">
                  <code v-for="m in singleDiff.missingInDb" :key="m" class="chip add">{{ m }}</code>
                </div>
                <p v-else class="diff-empty">—</p>
              </div>
              <div class="diff-block">
                <p class="diff-title remove">{{ t('admin.schedule.singleExtra', { n: singleDiff.notInShowdown.length }) }}</p>
                <div v-if="singleDiff.notInShowdown.length" class="chips">
                  <code v-for="m in singleDiff.notInShowdown" :key="m" class="chip remove">{{ m }}</code>
                </div>
                <p v-else class="diff-empty">—</p>
              </div>
            </template>
            <p v-else class="inline-result ok">
              {{ singleResult.report?.unmatchedPokemon?.length
                ? t('admin.schedule.singleUnmatched')
                : singleResult.report?.megaSkipped
                  ? t('admin.schedule.singleMega')
                  : t('admin.schedule.singleIdentical') }}
            </p>
          </div>
        </div>

        <!-- 修正已匯入的賽事隊伍 -->
        <div class="card">
          <h3 class="card-title">{{ t('admin.schedule.teamRefreshTitle') }}</h3>
          <p class="card-hint">{{ t('admin.schedule.teamRefreshHint') }}</p>
          <p v-if="teamRefreshError" class="msg msg-err">{{ teamRefreshError }}</p>
          <div class="job-actions">
            <button type="button" class="btn-secondary" :disabled="teamRefreshBusy" @click="runTeamRefresh(true)">
              <span v-if="teamRefreshBusy" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
              {{ t('admin.schedule.officialDryRun') }}
            </button>
            <button type="button" class="btn-primary" :disabled="teamRefreshBusy || !teamRefreshCanApply"
                    :aria-describedby="!teamRefreshResult ? 'team-refresh-need-dry' : undefined"
                    @click="teamRefreshError = ''; teamRefreshConfirm = true">
              {{ t('admin.schedule.officialApply') }}
            </button>
          </div>
          <p v-if="teamRefreshBusy" class="kind-state" role="status">
            {{ teamRefreshProgress
              ? t('admin.schedule.teamRefreshProgress', teamRefreshProgress)
              : t('admin.schedule.running') }}
          </p>
          <p v-else-if="!teamRefreshResult" id="team-refresh-need-dry" class="kind-state">
            {{ t('admin.schedule.officialNeedDryRun') }}
          </p>

          <ConfirmDialog
            :open="teamRefreshConfirm"
            :title="t('admin.schedule.teamRefreshConfirmTitle', { n: teamRefreshResult?.report.teamsUpdated ?? 0 })"
            :confirm-label="t('admin.schedule.officialApply')"
            :busy="teamRefreshBusy"
            :error="teamRefreshError"
            @confirm="runTeamRefresh(false)"
            @cancel="teamRefreshConfirm = false"
          >
            <p>{{ t('admin.schedule.teamRefreshConfirmBody') }}</p>
            <p><strong>{{ t('admin.schedule.teamRefreshConfirmBackup') }}</strong></p>
            <p v-if="teamRefreshBusy && teamRefreshProgress" role="status">
              {{ t('admin.schedule.teamRefreshProgress', teamRefreshProgress) }}
            </p>
          </ConfirmDialog>

          <div v-if="teamRefreshResult" class="job-result">
            <div class="job-result-head">
              <span class="badge" :class="teamRefreshResult.dryRun ? 'muted' : 'ok'">
                {{ teamRefreshResult.dryRun ? t('admin.schedule.officialModeDryRun') : t('admin.schedule.officialModeApply') }}
              </span>
              <span class="head-time">{{ formatDt(teamRefreshResult.finishedAt) }}</span>
            </div>
            <div class="stat-grid">
              <div v-for="[key, value] in teamRefreshStats" :key="key" class="stat"
                   :class="{ bad: key === 'teamRefreshErrors' && value > 0 }">
                <span class="stat-label">{{ t(`admin.schedule.${key}`) }}</span>
                <span class="stat-val">{{ value }}</span>
              </div>
            </div>
            <p v-if="teamRefreshResult.report.errors" class="card-hint">{{ t('admin.schedule.teamRefreshErrorsHint') }}</p>
          </div>
        </div>

        <!-- 名冊招式增量同步 -->
        <div class="card">
          <h3 class="card-title">{{ t('admin.schedule.rosterMoveTitle') }}</h3>
          <p class="card-hint">{{ t('admin.schedule.rosterMoveHint') }}</p>
          <p v-if="rosterJobError" class="msg msg-err">{{ rosterJobError }}</p>
          <div class="job-actions">
            <button type="button" class="btn-primary" :disabled="rosterBusy" @click="startMissingMoveSync">
              <span v-if="rosterBusy" translate="no" class="material-symbols-rounded spin sm" aria-hidden="true">progress_activity</span>
              {{ rosterBusy ? t('admin.schedule.rosterJobRunning') : t('admin.schedule.rosterJobStart') }}
            </button>
          </div>
          <div v-if="rosterJob" class="job-result">
            <div class="job-result-head">
              <span class="badge" :class="jobStatusTone(rosterJob.status)">{{ jobStatusLabel(rosterJob.status) }}</span>
              <span class="head-time">
                {{ formatDt(rosterJob.startedAt) }}<template v-if="rosterJob.finishedAt"> · {{ formatDuration(rosterJob.startedAt, rosterJob.finishedAt) }}</template>
              </span>
            </div>
            <div v-if="rosterProgressPct != null" class="progress" role="progressbar"
                 :aria-valuenow="rosterProgressPct" aria-valuemin="0" aria-valuemax="100">
              <div class="progress-bar" :style="{ width: rosterProgressPct + '%' }"></div>
              <span class="progress-text">{{ rosterJob.completed }} / {{ rosterJob.total }}</span>
            </div>
            <div v-if="rosterJob.result?.processed != null || rosterJob.result?.linked != null" class="stat-grid">
              <div v-if="rosterJob.result?.processed != null" class="stat">
                <span class="stat-label">{{ t('admin.schedule.rosterJobProcessed') }}</span>
                <span class="stat-val">{{ rosterJob.result.processed }}</span>
              </div>
              <div v-if="rosterJob.result?.linked != null" class="stat">
                <span class="stat-label">{{ t('admin.schedule.rosterJobLinked') }}</span>
                <span class="stat-val">{{ rosterJob.result.linked }}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ─── 執行歷史 ─── -->
      <section class="section">
        <div class="section-head">
          <h2>{{ t('admin.schedule.historyTitle') }}</h2>
          <p class="section-sub">{{ t('admin.schedule.historyHint') }}</p>
        </div>
        <div class="card history-card">
          <p v-if="historyLoading && !historyRows.length" class="result-empty">{{ t('common.loading') }}</p>
          <p v-else-if="!historyRows.length" class="result-empty">{{ t('admin.schedule.historyEmpty') }}</p>
          <ul v-else class="history-list">
            <li class="history-row history-header" aria-hidden="true">
              <span>{{ t('admin.schedule.rosterJobStatus') }}</span>
              <span>{{ t('admin.schedule.historyJob') }}</span>
              <span>{{ t('admin.schedule.historyStartedAt') }}</span>
              <span>{{ t('admin.schedule.historyDuration') }}</span>
              <span>{{ t('admin.schedule.historyMessage') }}</span>
            </li>
            <li v-for="row in historyRows" :key="row.id" class="history-row">
              <span><span class="badge" :class="{ success: 'ok', failed: 'bad', skipped: 'warn' }[(row.status || '').toLowerCase()] || 'muted'">{{ statusLabel(row.status) }}</span></span>
              <span class="h-job">
                <strong>{{ historyJobLabel(row) }}</strong>
                <span class="h-trigger">{{ triggerLabel(row.triggerType) }}</span>
              </span>
              <span class="h-time">{{ formatDt(row.startedAt) }}</span>
              <span class="h-dur">{{ formatDuration(row.startedAt, row.finishedAt) }}</span>
              <span class="h-msg">
                <span v-if="row.sync?.errors != null && Number(row.sync.errors) > 0" class="val-warn">
                  {{ t('admin.schedule.syncErrors') }} {{ row.sync.errors }}
                </span>
                <span v-if="row.message">{{ row.message }}</span>
                <span v-if="!row.message && !(Number(row.sync?.errors) > 0)" class="muted">—</span>
              </span>
            </li>
          </ul>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.admin-schedule {
  max-width: 1120px;
}

/* ── 頁首 ── */
.page-head { margin-bottom: 28px; }
.page-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: var(--fs-xl);
  color: var(--text-primary);
  margin: 0 0 6px;
}
.page-title .material-symbols-rounded { font-size: 28px; color: var(--accent); }
.page-sub {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.6;
  margin: 0;
}

.section { margin-bottom: 36px; }
.section-head { margin-bottom: 14px; }
.section-head h2 {
  margin: 0;
  font-size: var(--fs-lg);
  color: var(--text-primary);
}
.section-sub {
  margin: 4px 0 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}

.loading-state { display: flex; justify-content: center; padding: 48px 0; }
.loading-state .material-symbols-rounded { font-size: 32px; color: var(--accent); }
.spin { animation: spin 0.9s linear infinite; }
.sm { font-size: 18px; }
.xs { font-size: 14px; }
@keyframes spin { to { transform: rotate(360deg); } }

/* ── 卡片 ── */
.card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 20px;
  margin-bottom: 16px;
  min-width: 0;
}
.card-title {
  font-size: var(--fs-md);
  color: var(--text-primary);
  margin: 0 0 6px;
}
.card-hint {
  margin: 0 0 16px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
  line-height: 1.6;
}

/* 定時排程卡片：桌機三欄、平板兩欄、手機一欄 */
.job-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}
.job-card {
  display: flex;
  flex-direction: column;
  margin-bottom: 0;
}
.job-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}
.job-title {
  margin: 0;
  font-size: var(--fs-md);
  color: var(--text-primary);
  line-height: 1.4;
}
.job-actions {
  margin-top: auto;
  padding-top: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.job-card .msg { margin: 12px 0 0; }

.more {
  margin-top: 12px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.more summary { cursor: pointer; user-select: none; width: fit-content; }
.more p { margin: 8px 0 0; line-height: 1.6; }

/* ── 標籤 ── */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  padding: 2px 10px;
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
  font-weight: 700;
  white-space: nowrap;
  line-height: 1.6;
}
.badge.ok { color: var(--success); background: color-mix(in srgb, var(--success) 14%, transparent); }
.badge.bad { color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, transparent); }
.badge.warn { color: var(--warning); background: color-mix(in srgb, var(--warning) 16%, transparent); }
.badge.run { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
.badge.muted { color: var(--text-muted); background: var(--bg-glass); border: 1px solid var(--border); }

/* ── key/value ── */
.kv {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 16px;
  margin: 0;
  font-size: var(--fs-sm);
}
.kv dt { color: var(--text-muted); margin: 0; }
.kv dd { margin: 0; color: var(--text-primary); min-width: 0; overflow-wrap: anywhere; }
code {
  font-size: var(--fs-xs);
  background: var(--bg-glass);
  border: 1px solid var(--border);
  padding: 1px 7px;
  border-radius: var(--radius-xs);
  color: var(--text-primary);
}
.muted-code { color: var(--text-muted); }

.inline-result {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 12px 0 0;
  font-size: var(--fs-sm);
}
.inline-result .material-symbols-rounded { font-size: 18px; }
.inline-result.ok { color: var(--success); }
.inline-result.bad { color: var(--danger); }

/* ── Limitless 結果 ── */
.result-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
}
.section-icon { font-size: 22px; color: var(--accent); }
.head-badge { margin-left: 4px; }
.head-time { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 400; }
.result-state.running {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.5;
}
.result-empty {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.6;
}
.result-warn { margin: 0 0 12px; color: var(--warning); font-size: var(--fs-sm); }
.result-cols {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 20px 28px;
}
.sub-title {
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  margin: 0 0 10px;
}
.meta-line {
  margin: 10px 0 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 8px;
}
.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  min-width: 0;
}
.stat-label {
  font-size: var(--fs-xs);
  color: var(--text-muted);
  overflow-wrap: anywhere;
}
.stat-label code { background: none; border: none; padding: 0; color: inherit; }
.stat-val {
  font-size: var(--fs-lg);
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.stat.bad .stat-val { color: var(--danger); }

/* ── 資料維護：每種資料一列 ── */
.kind-list {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.kind-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
}
.kind-row + .kind-row { border-top: 1px solid var(--border); }
.kind-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.kind-label { font-weight: 700; color: var(--text-primary); }
.kind-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}
.kind-state.ok { color: var(--success); }
.kind-state .material-symbols-rounded { font-size: 14px; }
.kind-actions { display: flex; gap: 8px; flex-shrink: 0; }

.prune-box {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  border: 1px dashed color-mix(in srgb, var(--danger) 40%, var(--border));
}
.official-prune {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: var(--fs-sm);
  color: var(--text-primary);
  cursor: pointer;
}
.official-prune input { margin-top: 3px; }
.prune-warn {
  margin: 6px 0 0 24px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
  line-height: 1.6;
}

.field-label {
  display: block;
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 6px;
}
.single-row {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-bottom: 6px;
}
.single-input {
  flex: 1;
  min-width: 0;
  max-width: 320px;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font: inherit;
  background: transparent;
  color: inherit;
}
.single-input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }

/* 工作結果區塊 */
.job-result {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.job-result .card-hint, .job-result .msg { margin: 0; }
.job-result-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: var(--fs-sm);
  color: var(--text-primary);
}

.diff-block { display: flex; flex-direction: column; gap: 6px; }
.diff-title { margin: 0; font-size: var(--fs-sm); font-weight: 700; }
.diff-title.add { color: var(--success); }
.diff-title.remove { color: var(--danger); }
.diff-empty { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip.add { border-color: color-mix(in srgb, var(--success) 40%, transparent); }
.chip.remove { border-color: color-mix(in srgb, var(--danger) 40%, transparent); }

.progress {
  position: relative;
  height: 22px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  border: 1px solid var(--border);
  overflow: hidden;
}
.progress-bar { height: 100%; background: color-mix(in srgb, var(--accent) 35%, transparent); transition: width 0.3s; }
.progress-text {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-primary);
}

/* ── 按鈕 ── */
.btn-primary,
.btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 9px 18px;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--fs-sm);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.btn-primary { border: 1px solid var(--accent); background: var(--accent); color: var(--on-accent); }
.btn-secondary { border: 1px solid var(--accent); background: transparent; color: var(--accent); }
.btn-primary:disabled,
.btn-secondary:disabled { opacity: 0.45; cursor: not-allowed; }

/* ── 訊息 ── */
.msg {
  margin: 0 0 16px;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
}
.msg-err {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
  border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
}
.val-warn { color: var(--danger); font-weight: 600; }
.muted { color: var(--text-muted); }

.raw-wrap { margin-top: 16px; font-size: var(--fs-sm); color: var(--text-muted); }
.job-result .raw-wrap { margin-top: 0; }
.raw-wrap summary { cursor: pointer; user-select: none; width: fit-content; }
.json {
  margin: 10px 0 0;
  padding: 12px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--fs-xs);
  overflow-x: auto;
  max-height: 360px;
  color: var(--text-secondary);
}

/* ── 執行歷史：桌機為表格列，手機改為堆疊 ── */
.history-card { padding: 4px 0; }
.history-card .result-empty { padding: 16px 20px; }
.history-list { list-style: none; margin: 0; padding: 0; }
.history-row {
  display: grid;
  grid-template-columns: 72px 150px 190px 80px 1fr;
  align-items: center;
  gap: 12px;
  padding: 12px 20px;
  font-size: var(--fs-sm);
  color: var(--text-primary);
}
.history-row + .history-row { border-top: 1px solid var(--border); }
.history-header {
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-muted);
  padding-top: 10px;
  padding-bottom: 10px;
}
.h-job { display: flex; flex-direction: column; gap: 1px; }
.h-trigger { font-size: var(--fs-xs); color: var(--text-muted); }
.h-time, .h-dur { color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.h-msg { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; color: var(--text-secondary); }

@media (max-width: 860px) {
  .history-header { display: none; }
  .history-row {
    grid-template-columns: auto 1fr auto;
    grid-template-areas:
      "status job dur"
      "time time time"
      "msg msg msg";
    gap: 4px 10px;
    padding: 12px 16px;
  }
  .history-row > :nth-child(1) { grid-area: status; }
  .h-job { grid-area: job; flex-direction: row; align-items: baseline; gap: 8px; }
  .h-time { grid-area: time; font-size: var(--fs-xs); color: var(--text-muted); }
  .h-dur { grid-area: dur; font-size: var(--fs-xs); }
  .h-msg { grid-area: msg; font-size: var(--fs-xs); }
}

@media (max-width: 600px) {
  .card { padding: 16px; }
  .kind-row { flex-direction: column; align-items: stretch; }
  .kind-actions > button { flex: 1; }
  .single-row { flex-direction: column; align-items: stretch; }
  .single-input { max-width: none; }
  .job-actions > button { flex: 1; }
  .prune-warn { margin-left: 0; }
}
</style>
