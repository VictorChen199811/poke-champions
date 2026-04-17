<script setup>
import { ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useLocalePath } from '../composables/useLocalePath'
import { useAuth } from '../composables/useAuth'
import { teamShareApi } from '../api/teamShareApi'
import { getPokemonImageUrl } from '../utils/pokemonImage'

const { t } = useI18n()
const router = useRouter()
const { localePath } = useLocalePath()
const { user } = useAuth()

const teams = ref([])
const loading = ref(true)
const error = ref('')
const deleteTarget = ref(null)
const deleting = ref(false)

async function fetchTeams() {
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
  deleteTarget.value = team
}

async function doDelete() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    await teamShareApi.delete(deleteTarget.value.shareCode)
    deleteTarget.value = null
    fetchTeams()
  } catch (e) {
    console.error('Failed to delete', e)
  } finally {
    deleting.value = false
  }
}

function formatDate(dt) {
  if (!dt) return ''
  return new Date(dt).toLocaleDateString()
}

onMounted(fetchTeams)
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
        <span class="material-symbols-rounded">add</span>
        {{ t('myTeams.createNew') }}
      </button>
    </div>

    <div v-if="loading" class="loading-state">
      <span class="material-symbols-rounded spin">progress_activity</span>
    </div>

    <div v-else-if="error" class="error-state">
      <span class="material-symbols-rounded">error</span>
      <p>{{ error }}</p>
    </div>

    <div v-else-if="teams.length === 0" class="empty-state">
      <span class="material-symbols-rounded">inventory_2</span>
      <p>{{ t('myTeams.empty') }}</p>
      <button class="btn-create" @click="goToBuilder">
        <span class="material-symbols-rounded">add</span>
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
              <span class="material-symbols-rounded" style="font-size: 14px">lock</span>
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
            <span class="material-symbols-rounded">visibility</span>
            {{ team.viewCount }}
          </span>
          <span class="meta-item">
            <span class="material-symbols-rounded">calendar_today</span>
            {{ formatDate(team.createdAt) }}
          </span>
        </div>

        <div class="card-actions" @click.stop>
          <button class="action-btn btn-view" @click="goToTeam(team.shareCode)" :title="t('myTeams.view')">
            <span class="material-symbols-rounded">open_in_new</span>
          </button>
          <button class="action-btn btn-delete" @click="confirmDelete(team)" :title="t('myTeams.delete')">
            <span class="material-symbols-rounded">delete</span>
          </button>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <Transition name="modal">
        <div v-if="deleteTarget" class="modal-overlay" @click.self="deleteTarget = null">
          <div class="modal-box">
            <h3 class="delete-title">{{ t('myTeams.deleteConfirmTitle') }}</h3>
            <p class="delete-msg">
              {{ t('myTeams.deleteConfirmMsg', { title: deleteTarget.title }) }}
            </p>
            <div class="modal-actions">
              <button class="btn-cancel" @click="deleteTarget = null">{{ t('common.cancel') }}</button>
              <button class="btn-danger" :disabled="deleting" @click="doDelete">
                <span v-if="deleting" class="material-symbols-rounded spin">progress_activity</span>
                {{ t('myTeams.confirmDelete') }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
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
  background: var(--accent);
  color: #fff;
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
.badge-singles { background: rgba(59,130,246,0.12); color: #3b82f6; }
.badge-doubles { background: rgba(168,85,247,0.12); color: #a855f7; }
.badge-private { background: rgba(245,158,11,0.12); color: #f59e0b; }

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
  opacity: 0;
  transition: opacity 0.2s;
}
.team-card:hover .card-actions { opacity: 1; }

.action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-card);
  cursor: pointer;
  transition: all 0.2s;
}
.action-btn .material-symbols-rounded { font-size: 18px; }
.btn-view { color: var(--accent); }
.btn-view:hover { background: var(--accent-soft); border-color: var(--accent); }
.btn-delete { color: #ef4444; }
.btn-delete:hover { background: rgba(239,68,68,0.12); border-color: #ef4444; }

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
  background: var(--bg-card, #1e293b);
  border: 1px solid var(--border, #334155);
  border-radius: 16px;
  padding: 28px;
  max-width: 420px;
  width: 90%;
}
.delete-title { color: #ef4444; font-size: 1.1rem; margin: 0 0 8px; }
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
.btn-danger { background: #ef4444; border-color: #ef4444; color: #fff; font-weight: 600; }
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
