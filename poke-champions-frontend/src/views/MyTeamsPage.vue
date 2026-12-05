<script setup>
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useLocalePath } from '../composables/useLocalePath'
import { useAuth } from '../composables/useAuth'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'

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
</script>

<template>
  <div class="container my-teams-page">
    <div class="page-header">
      <div class="header-left">
        <img
          v-if="user?.photoURL"
          :src="user.photoURL"
          class="header-avatar"
          referrerpolicy="no-referrer"
        />
        <div>
          <h1 class="page-title">{{ t('myTeams.title') }}</h1>
          <p class="page-subtitle">{{ t('myTeams.subtitle') }}</p>
        </div>
      </div>
      <button class="btn-create" @click="goToBuilder">
        <span class="material-symbols-rounded" aria-hidden="true">add</span>
        {{ t('myTeams.createNew') }}
      </button>
    </div>

    <p class="sr-only" role="status" aria-live="polite">{{ statusMsg }}</p>
    <p v-if="statusMsg" class="status-msg">
      <span class="material-symbols-rounded" aria-hidden="true">check_circle</span>
      {{ statusMsg }}
    </p>

    <div v-if="!authReady" class="loading-state">
      <span class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
    </div>

    <div v-else-if="!isLoggedIn" class="empty-state login-state">
      <span class="material-symbols-rounded" aria-hidden="true">account_circle</span>
      <p>{{ t('myTeams.loginRequired') }}</p>
      <button type="button" class="btn-create" @click="handleLogin">
        <span class="material-symbols-rounded" aria-hidden="true">login</span>
        {{ t('auth.loginWithGoogle') }}
      </button>
      <p v-if="loginError" class="error-text" role="alert">{{ loginError }}</p>
    </div>

    <div v-else-if="loading" class="loading-state">
      <span class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
    </div>

    <div v-else-if="error" class="error-state">
      <span class="material-symbols-rounded" aria-hidden="true">error</span>
      <p>{{ error }}</p>
    </div>

    <div v-else-if="teams.length === 0" class="empty-state">
      <span class="material-symbols-rounded" aria-hidden="true">inventory_2</span>
      <p>{{ t('myTeams.empty') }}</p>
      <button class="btn-create" @click="goToBuilder">
        <span class="material-symbols-rounded" aria-hidden="true">add</span>
        {{ t('myTeams.createFirst') }}
      </button>
    </div>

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
              <span class="material-symbols-rounded" style="font-size: 14px" aria-hidden="true">lock</span>
            </span>
          </div>
        </div>

        <div v-if="team.previewPokemonIds?.length" class="card-preview">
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
            <span class="material-symbols-rounded" aria-hidden="true">visibility</span>
            {{ team.viewCount }}
          </span>
          <span class="meta-item">
            <span class="material-symbols-rounded" aria-hidden="true">calendar_today</span>
            {{ formatDate(team.createdAt) }}
          </span>
        </div>

        <div class="card-actions" @click.stop>
          <button type="button" class="action-btn btn-view" :aria-label="t('myTeams.viewNamed', { title: team.title })" :title="t('myTeams.view')" @click="goToTeam(team.shareCode)">
            <span class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
          </button>
          <button type="button" class="action-btn btn-delete" :aria-label="t('myTeams.deleteNamed', { title: team.title })" :title="t('myTeams.delete')" @click="confirmDelete(team)">
            <span class="material-symbols-rounded" aria-hidden="true">delete</span>
          </button>
        </div>
      </div>
    </div>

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
  border-radius: 10px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 0.9rem;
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
  font-size: 1.4rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
}

.page-subtitle {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin: 2px 0 0;
}

.btn-create {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 20px;
  background: var(--accent-strong);
  color: var(--on-accent);
  border: none;
  border-radius: 10px;
  font-size: 0.88rem;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 0.2s;
}
.btn-create:hover { opacity: 0.85; }
.btn-create .material-symbols-rounded { font-size: 20px; }

.teams-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}

.team-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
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
  font-size: 1rem;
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
  border-radius: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 3px;
}
.badge-singles { background: rgba(59,130,246,0.12); color: var(--info); }
.badge-doubles { background: rgba(168,85,247,0.12); color: var(--violet); }
.badge-private { background: rgba(245,158,11,0.12); color: var(--warning); }

.card-preview {
  display: flex;
  gap: 4px;
  margin-bottom: 12px;
}

.preview-sprite {
  width: 40px;
  height: 40px;
  image-rendering: pixelated;
}

.card-meta {
  display: flex;
  gap: 16px;
  font-size: 0.8rem;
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
  border-radius: 8px;
  background: var(--bg-card);
  cursor: pointer;
  transition: all 0.2s;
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
.error-state .material-symbols-rounded {
  font-size: 48px;
}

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
  border-radius: 16px;
  padding: 28px;
  max-width: 420px;
  width: 90%;
}
.delete-title { color: var(--danger); font-size: 1.1rem; margin: 0 0 8px; }
.delete-msg { color: var(--text-muted); font-size: 0.9rem; line-height: 1.5; margin: 0 0 20px; }
.modal-actions { display: flex; gap: 10px; justify-content: flex-end; }

.btn-cancel, .btn-danger {
  padding: 8px 18px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 0.85rem;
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

@keyframes spin { to { transform: rotate(360deg); } }
.spin { animation: spin 1s linear infinite; }

@media (max-width: 640px) {
  .teams-grid { grid-template-columns: 1fr; }
  .page-header { flex-direction: column; align-items: flex-start; }
}
</style>
