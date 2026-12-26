<script setup>
import BaseButton from '../components/ui/BaseButton.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useLocalePath } from '../composables/useLocalePath'
import { useAuth } from '../composables/useAuth'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { useLocalTeams } from '../composables/useLocalTeams'
import { useSavedSets } from '../composables/useSavedSets'
import { useTeamStore, markTeamSource } from '../composables/useTeamStore'
import { buildBackup, backupFileName, downloadJson, parseBackup } from '../utils/localBackup'
import { trackEvent } from '../utils/analytics'

const { t, locale } = useI18n()
const router = useRouter()
const { localePath } = useLocalePath()
const { user, isLoggedIn, waitForInit, signInWithGoogle } = useAuth()
const authReady = ref(false)
const loginError = ref('')
const statusMsg = ref('')

const teams = ref([])
const loading = ref(true)
const error = ref('')
const deleteTarget = ref(null)
const deleting = ref(false)
const deleteError = ref('')

async function fetchTeams() {
  if (!isLoggedIn.value) {
    teams.value = []
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  try {
    const { data } = await teamShareApi.getMyTeams()
    teams.value = data
  } catch (e) {
    error.value = t('myTeams.loadError')
    console.error('Failed to load teams', e)
  } finally {
    loading.value = false
  }
}

function goToTeam(shareCode) {
  router.push(localePath(`/teams/${shareCode}`))
}

function goToBuilder() {
  router.push(localePath('/team-builder'))
}

function confirmDelete(team) {
  deleteError.value = ''
  deleteTarget.value = team
}

async function doDelete() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    const title = deleteTarget.value.title
    await teamShareApi.delete(deleteTarget.value.shareCode)
    deleteTarget.value = null
    statusMsg.value = t('myTeams.deleted', { title })
    fetchTeams()
  } catch (e) {
    console.error('Failed to delete', e)
    // 失敗時留在確認框裡說明原因，使用者才知道沒刪掉、可以重試
    deleteError.value = t('myTeams.deleteError')
  } finally {
    deleting.value = false
  }
}

function formatDate(dt) {
  if (!dt) return ''
  return new Date(dt).toLocaleDateString(locale.value)
}

async function handleLogin() {
  loginError.value = ''
  try {
    await signInWithGoogle()
  } catch (e) {
    console.error('Login failed', e)
    loginError.value = t('myTeams.loginFailed')
  }
}

// 等 Firebase 判斷完登入狀態再決定顯示什麼；登入／登出後自動重新載入
waitForInit().then(() => { authReady.value = true })
watch([authReady, isLoggedIn], ([ready]) => { if (ready) fetchTeams() }, { immediate: true })

/* ═══ 這台裝置上的隊伍（不用登入） ═══ */
const localStore = useLocalTeams()
const localTeams = computed(() => localStore.sorted())
const { teamMembers: builderMembers, restoreSlot } = useTeamStore()
const builderHasTeam = computed(() => builderMembers.some((m) => m?.pokemon))
const openTarget = ref(null)
const localDeleteTarget = ref(null)
const uploadingIds = ref(new Set())
const uploadError = ref('')
const uploadingAll = ref(false)

function filledOf(team) {
  return (team.members || []).filter((m) => m?.pokemon)
}

function requestOpenLocal(team) {
  const sameTeam = localStore.activeLocalTeamId.value === team.id
  if (builderHasTeam.value && !sameTeam) openTarget.value = team
  else openLocal(team)
}

function openLocal(team) {
  markTeamSource('local_team')
  for (let i = 0; i < builderMembers.length; i++) {
    const m = team.members[i]
    restoreSlot(i, m?.pokemon ? JSON.parse(JSON.stringify(m)) : {})
  }
  localStore.setActiveLocalTeam(team.id)
  openTarget.value = null
  router.push(localePath('/team-builder'))
}

function doDeleteLocal() {
  const team = localDeleteTarget.value
  if (!team) return
  localStore.removeTeam(team.id)
  localDeleteTarget.value = null
  statusMsg.value = t('myTeams.deleted', { title: team.title })
}

function uploadPayload(team) {
  const filled = filledOf(team)
  return {
    title: team.title,
    description: team.description || '',
    rentalCode: team.rentalCode || null,
    isPublic: false,
    battleFormat: team.battleFormat === 'doubles' ? 'doubles' : 'singles',
    teamSnapshot: team.members.map((m) => (m?.pokemon
      ? {
          pokemon: m.pokemon,
          types: m.types,
          ability: m.ability,
          statPoints: { ...m.statPoints },
          nature: m.nature,
          moves: [...(m.moves || [])],
          heldItem: m.heldItem,
        }
      : { pokemon: null })),
    previewPokemonIds: filled.map((m) => ({
      apiName: m.pokemon.apiName,
      nationalDexNumber: m.pokemon.nationalDexNumber,
      formId: m.pokemon.formId,
      mega: m.pokemon.isMega || m.pokemon.mega || false,
    })),
  }
}

/** 上傳成功就從本機移除（帳號裡已經有一份，避免兩邊各改各的） */
async function uploadLocal(team) {
  if (!isLoggedIn.value || uploadingIds.value.has(team.id)) return false
  uploadError.value = ''
  uploadingIds.value = new Set([...uploadingIds.value, team.id])
  try {
    await teamShareApi.create(uploadPayload(team))
    localStore.removeTeam(team.id)
    trackEvent('team_save', { method: 'upload_local', member_count: filledOf(team).length, battle_format: team.battleFormat })
    return true
  } catch (e) {
    console.error('Upload failed', e)
    uploadError.value = e.response?.data?.error || t('localTeams.uploadError')
    return false
  } finally {
    const next = new Set(uploadingIds.value)
    next.delete(team.id)
    uploadingIds.value = next
  }
}

async function uploadOne(team) {
  if (await uploadLocal(team)) {
    statusMsg.value = t('localTeams.uploaded', { n: 1 })
    fetchTeams()
  }
}

async function uploadAll() {
  uploadingAll.value = true
  let n = 0
  for (const team of [...localTeams.value]) {
    if (filledOf(team).length === 0) continue
    if (await uploadLocal(team)) n++
    else break
  }
  uploadingAll.value = false
  if (n) {
    statusMsg.value = t('localTeams.uploaded', { n })
    fetchTeams()
  }
}

/* ═══ 育成論 ═══ */
const setStore = useSavedSets()
const savedSets = computed(() => setStore.sorted())
const setDeleteTarget = ref(null)

function setTitle(set) {
  return set.name || localizedName(set.member.pokemon)
}

function setMoves(set) {
  return (set.member.moves || []).filter(Boolean).map((m) => localizedName(m) || m.name).join(' / ')
}

function doDeleteSet() {
  const set = setDeleteTarget.value
  if (!set) return
  setStore.removeSet(set.id)
  setDeleteTarget.value = null
  statusMsg.value = t('myTeams.deleted', { title: setTitle(set) })
}

/* ═══ 備份檔 ═══ */
const backupInput = ref(null)
const backupError = ref('')

function saveBackup() {
  downloadJson(buildBackup(localStore.localTeams, setStore.savedSets), backupFileName())
}

async function onBackupFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  backupError.value = ''
  try {
    const { teams: bTeams, sets: bSets } = parseBackup(await file.text())
    const tr = localStore.mergeTeams(bTeams)
    const sr = setStore.mergeSets(bSets)
    statusMsg.value = t('localTeams.restored', { teams: tr.added + tr.updated, sets: sr.added + sr.updated })
  } catch {
    backupError.value = t('localTeams.restoreInvalid')
  }
}
</script>

<template>
  <div class="container arena-page my-teams-page">
    <div class="page-header">
      <div class="header-left">
        <img
          v-if="user?.photoURL"
          :src="user.photoURL"
          class="header-avatar"
          referrerpolicy="no-referrer"
        />
        <h1 class="page-title race-title">{{ t('myTeams.title') }}</h1>
      </div>
      <BaseButton variant="primary" icon="add" @click="goToBuilder">
        {{ t('myTeams.createNew') }}
      </BaseButton>
    </div>

    <p class="sr-only" role="status" aria-live="polite">{{ statusMsg }}</p>
    <p v-if="statusMsg" class="status-msg">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
      {{ statusMsg }}
    </p>

    <!-- ═══ 這台裝置上的隊伍 ═══ -->
    <section class="section" aria-labelledby="local-teams-title">
      <div class="section-head">
        <div>
          <h2 id="local-teams-title" class="section-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">smartphone</span>
            {{ t('localTeams.sectionTitle') }}
          </h2>
          <p class="section-sub">{{ t('localTeams.sectionSub') }}</p>
        </div>
        <div class="backup-actions">
          <BaseButton size="sm" icon="download" :disabled="!localTeams.length && !savedSets.length" @click="saveBackup">
            {{ t('localTeams.backupSave') }}
          </BaseButton>
          <BaseButton size="sm" icon="upload_file" @click="backupInput?.click()">
            {{ t('localTeams.backupRestore') }}
          </BaseButton>
          <input ref="backupInput" type="file" accept="application/json,.json" class="sr-only" tabindex="-1" @change="onBackupFile" />
        </div>
      </div>
      <p v-if="backupError" class="inline-error" role="alert">{{ backupError }}</p>
      <p v-if="localStore.storageError.value" class="inline-error" role="alert">{{ t('localTeams.saveFailed') }}</p>

      <div v-if="isLoggedIn && localTeams.length" class="upload-banner">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">cloud_upload</span>
        <p>{{ t('localTeams.uploadBanner', { n: localTeams.length }) }}</p>
        <BaseButton size="sm" variant="primary" icon="cloud_upload" :disabled="uploadingAll" @click="uploadAll">
          {{ uploadingAll ? t('common.loading') : t('localTeams.uploadAll') }}
        </BaseButton>
      </div>
      <p v-if="uploadError" class="inline-error" role="alert">{{ uploadError }}</p>

      <p v-if="!localTeams.length" class="section-empty">{{ t('localTeams.empty') }}</p>
      <div v-else class="teams-grid">
        <div v-for="team in localTeams" :key="team.id" class="team-card" @click="requestOpenLocal(team)">
          <div class="card-header">
            <h3 class="card-title">{{ team.title }}</h3>
            <div class="card-badges">
              <span class="badge" :class="team.battleFormat === 'doubles' ? 'badge-doubles' : 'badge-singles'">
                {{ team.battleFormat === 'doubles' ? t('myTeams.doubles') : t('myTeams.singles') }}
              </span>
            </div>
          </div>
          <div class="card-preview party-line">
            <img
              v-for="(m, idx) in filledOf(team)"
              :key="idx"
              :src="getPokemonImageUrl(m.pokemon)"
              :alt="localizedName(m.pokemon)"
              class="preview-sprite"
              loading="lazy"
            />
          </div>
          <div class="card-meta">
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">schedule</span>
              {{ formatDate(team.updatedAt) }}
            </span>
          </div>
          <div class="card-actions" @click.stop>
            <button type="button" class="action-btn btn-view" :aria-label="t('localTeams.openNamed', { title: team.title })" :title="t('localTeams.open')" @click="requestOpenLocal(team)">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">edit</span>
            </button>
            <button
              v-if="isLoggedIn"
              type="button"
              class="action-btn btn-view"
              :disabled="uploadingIds.has(team.id) || !filledOf(team).length"
              :aria-label="t('localTeams.uploadNamed', { title: team.title })"
              :title="t('localTeams.upload')"
              @click="uploadOne(team)"
            >
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">cloud_upload</span>
            </button>
            <button type="button" class="action-btn btn-delete" :aria-label="t('myTeams.deleteNamed', { title: team.title })" :title="t('myTeams.delete')" @click="localDeleteTarget = team">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">delete</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══ 帳號裡的隊伍 ═══ -->
    <section class="section" aria-labelledby="cloud-teams-title">
      <div class="section-head">
        <div>
          <h2 id="cloud-teams-title" class="section-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">cloud</span>
            {{ t('localTeams.cloudTitle') }}
          </h2>
        </div>
      </div>

      <AsyncState v-if="!authReady" />

      <AsyncState v-else-if="!isLoggedIn" state="empty" icon="account_circle" :message="t('myTeams.loginRequired')" class="login-state">
        <BaseButton variant="primary" icon="login" @click="handleLogin">
          {{ t('auth.loginWithGoogle') }}
        </BaseButton>
        <p v-if="loginError" class="error-text" role="alert">{{ loginError }}</p>
      </AsyncState>

      <AsyncState v-else-if="loading" />

      <AsyncState v-else-if="error" state="error" :message="error" />

      <AsyncState v-else-if="teams.length === 0" state="empty" icon="inventory_2" :message="t('myTeams.empty')">
        <BaseButton variant="primary" icon="add" @click="goToBuilder">
          {{ t('myTeams.createFirst') }}
        </BaseButton>
      </AsyncState>

      <div v-else class="teams-grid">
        <div
          v-for="team in teams"
          :key="team.shareCode"
          class="team-card"
          @click="goToTeam(team.shareCode)"
        >
          <div class="card-header">
            <h3 class="card-title">{{ team.title }}</h3>
            <div class="card-badges">
              <span class="badge" :class="team.battleFormat === 'doubles' ? 'badge-doubles' : 'badge-singles'">
                {{ team.battleFormat === 'doubles' ? t('myTeams.doubles') : t('myTeams.singles') }}
              </span>
              <span v-if="!team.isPublic" class="badge badge-private">
                <span translate="no" class="material-symbols-rounded" style="font-size: 14px" aria-hidden="true">lock</span>
              </span>
            </div>
          </div>

          <div v-if="team.previewPokemonIds?.length" class="card-preview party-line">
            <img
              v-for="(poke, idx) in team.previewPokemonIds.slice(0, 6)"
              :key="idx"
              :src="typeof poke === 'object' ? getPokemonImageUrl(poke) : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${poke}.png`"
              class="preview-sprite"
              loading="lazy"
            />
          </div>

          <div class="card-meta">
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">visibility</span>
              {{ team.viewCount }}
            </span>
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">calendar_today</span>
              {{ formatDate(team.createdAt) }}
            </span>
          </div>

          <div class="card-actions" @click.stop>
            <button type="button" class="action-btn btn-view" :aria-label="t('myTeams.viewNamed', { title: team.title })" :title="t('myTeams.view')" @click="goToTeam(team.shareCode)">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
            </button>
            <button type="button" class="action-btn btn-delete" :aria-label="t('myTeams.deleteNamed', { title: team.title })" :title="t('myTeams.delete')" @click="confirmDelete(team)">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">delete</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══ 育成論 ═══ -->
    <section class="section" aria-labelledby="saved-sets-title">
      <div class="section-head">
        <div>
          <h2 id="saved-sets-title" class="section-title">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">bookmarks</span>
            {{ t('savedSets.sectionTitle') }}
          </h2>
          <p class="section-sub">{{ t('savedSets.sectionSub') }}</p>
        </div>
      </div>
      <p v-if="!savedSets.length" class="section-empty">{{ t('savedSets.empty') }}</p>
      <ul v-else class="sets-grid">
        <li v-for="set in savedSets" :key="set.id" class="set-card">
          <img :src="getPokemonImageUrl(set.member.pokemon)" alt="" class="set-sprite" loading="lazy" />
          <div class="set-body">
            <p class="set-title">{{ setTitle(set) }}</p>
            <p class="set-line">
              <template v-if="set.member.heldItem">{{ localizedName(set.member.heldItem) || set.member.heldItem.name }}</template>
              <template v-if="set.member.heldItem && set.member.ability"> · </template>
              <template v-if="set.member.ability">{{ localizedName(set.member.ability) || set.member.ability.name }}</template>
            </p>
            <p v-if="setMoves(set)" class="set-line">{{ setMoves(set) }}</p>
            <p v-if="set.note" class="set-note">{{ set.note }}</p>
          </div>
          <button type="button" class="action-btn btn-delete" :aria-label="t('myTeams.deleteNamed', { title: setTitle(set) })" :title="t('myTeams.delete')" @click="setDeleteTarget = set">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">delete</span>
          </button>
        </li>
      </ul>
    </section>

    <ConfirmDialog
      :open="!!deleteTarget"
      :title="t('myTeams.deleteConfirmTitle')"
      :message="deleteTarget ? t('myTeams.deleteConfirmMsg', { title: deleteTarget.title }) : ''"
      :confirm-label="t('myTeams.confirmDelete')"
      danger
      :busy="deleting"
      :error="deleteError"
      @confirm="doDelete"
      @cancel="deleteTarget = null"
    />
    <ConfirmDialog
      :open="!!localDeleteTarget"
      :title="t('myTeams.deleteConfirmTitle')"
      :message="localDeleteTarget ? t('localTeams.deleteConfirmMsg', { title: localDeleteTarget.title }) : ''"
      :confirm-label="t('myTeams.confirmDelete')"
      danger
      @confirm="doDeleteLocal"
      @cancel="localDeleteTarget = null"
    />
    <ConfirmDialog
      :open="!!setDeleteTarget"
      :title="t('myTeams.deleteConfirmTitle')"
      :message="setDeleteTarget ? t('localTeams.deleteConfirmMsg', { title: setTitle(setDeleteTarget) }) : ''"
      :confirm-label="t('myTeams.confirmDelete')"
      danger
      @confirm="doDeleteSet"
      @cancel="setDeleteTarget = null"
    />
    <ConfirmDialog
      :open="!!openTarget"
      :title="t('localTeams.replaceTitle')"
      :message="openTarget ? t('localTeams.replaceMsg', { title: openTarget.title }) : ''"
      :confirm-label="t('localTeams.open')"
      @confirm="openLocal(openTarget)"
      @cancel="openTarget = null"
    />
  </div>
</template>

<style scoped>
.status-msg {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 16px;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: var(--fs-sm);
}
.login-state .error-text { color: var(--text-primary); }
.my-teams-page { padding-top: 8px; }

.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 28px;
  flex-wrap: wrap;
  gap: 16px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 14px;
}

.header-avatar {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  border: 2px solid var(--border);
}

.page-title {
  font-size: var(--fs-xl);
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
}

.teams-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}

.team-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 18px;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
  position: relative;
}
.team-card:hover {
  border-color: var(--accent-glow, rgba(249,115,22,0.3));
  box-shadow: 0 4px 20px rgba(0,0,0,0.15);
}

.card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.card-title {
  font-size: var(--fs-md);
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.card-badges { display: flex; gap: 6px; flex-shrink: 0; }

.badge {
  padding: 3px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--fs-xs);
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 3px;
}
.badge-singles { background: rgba(59,130,246,0.12); color: var(--info); }
.badge-doubles { background: rgba(168,85,247,0.12); color: var(--violet); }
.badge-private { background: rgba(245,158,11,0.12); color: var(--warning); }

.card-preview {
  margin-bottom: 12px;
}

.preview-sprite {
  image-rendering: pixelated;
}

.card-meta {
  display: flex;
  gap: 16px;
  font-size: var(--fs-sm);
  color: var(--text-muted);
  margin-bottom: 4px;
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 4px;
}
.meta-item .material-symbols-rounded { font-size: 16px; }

.card-actions {
  position: absolute;
  bottom: 14px;
  right: 14px;
  display: flex;
  gap: 6px;
}
/* 原本平常透明、只有滑鼠移上去才出現，手機和鍵盤使用者等於看不到；改成一直顯示 */

.action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-card);
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
}
.action-btn .material-symbols-rounded { font-size: 18px; }
.btn-view { color: var(--accent-text); }
.btn-view:hover { background: var(--accent-soft); border-color: var(--accent); }
.btn-delete { color: var(--danger); }
.btn-delete:hover { background: rgba(239,68,68,0.12); border-color: var(--danger); }

.loading-state, .empty-state, .error-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 0;
  gap: 16px;
  color: var(--text-muted);
}
.loading-state .material-symbols-rounded,
.empty-state .material-symbols-rounded,
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}
.modal-box {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 28px;
  max-width: 420px;
  width: 90%;
}
.delete-title { color: var(--danger); font-size: var(--fs-lg); margin: 0 0 8px; }
.delete-msg { color: var(--text-muted); font-size: var(--fs-sm); line-height: 1.5; margin: 0 0 20px; }
.modal-actions { display: flex; gap: 10px; justify-content: flex-end; }

.btn-cancel, .btn-danger {
  padding: 8px 18px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: var(--fs-sm);
  font-family: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
}
.btn-cancel { background: transparent; color: var(--text-muted); }
.btn-danger { background: var(--danger-strong); border-color: var(--danger-strong); color: var(--on-accent); font-weight: 600; }
.btn-danger:disabled { opacity: 0.5; }

.modal-enter-active, .modal-leave-active { transition: opacity 0.2s; }
.modal-enter-from, .modal-leave-to { opacity: 0; }


.section { margin-bottom: 36px; }
.section-head { display: flex; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
.section-title { display: flex; align-items: center; gap: 8px; margin: 0; font-size: var(--fs-lg); font-weight: 700; color: var(--text-primary); }
.section-title .material-symbols-rounded { font-size: 22px; color: var(--accent-text); }
.section-sub { margin: 4px 0 0; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.5; }
.section-empty { margin: 0; padding: 18px; border: 1px dashed var(--border); border-radius: var(--radius-md); font-size: var(--fs-sm); color: var(--text-secondary); text-align: center; }
.backup-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.inline-error { margin: 0 0 12px; font-size: var(--fs-sm); color: var(--danger); }
.upload-banner { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; padding: 12px 14px; border: 1px solid var(--accent); border-radius: var(--radius-sm); background: var(--accent-soft); font-size: var(--fs-sm); color: var(--text-primary); }
.upload-banner p { flex: 1; min-width: 200px; margin: 0; line-height: 1.5; }
.upload-banner .material-symbols-rounded { color: var(--accent-text); }
.action-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.sets-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.set-card { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-md); }
.set-sprite { width: 48px; height: 48px; object-fit: contain; flex-shrink: 0; }
.set-body { flex: 1; min-width: 0; }
.set-title { margin: 0 0 4px; font-weight: 600; color: var(--text-primary); }
.set-line { margin: 0; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.5; }
.set-note { margin: 4px 0 0; font-size: var(--fs-xs); color: var(--text-muted); white-space: pre-line; }

@media (max-width: 640px) {
  .teams-grid { grid-template-columns: 1fr; }
  .page-header { flex-direction: column; align-items: flex-start; }
}

.my-teams-page .section-empty { padding-block: 24px; background: var(--arena-dots), var(--arena-base); }
.teams-grid .team-card { min-width: 0; }
.my-teams-page .card-title { font-weight: 800; }
@media(max-width: 640px) {
  .team-card .card-actions { flex-wrap: wrap; }
  .team-card .card-actions > button { min-height: 44px; }
  .my-teams-page .page-header { gap: 12px; flex-wrap: wrap; }
}
</style>
