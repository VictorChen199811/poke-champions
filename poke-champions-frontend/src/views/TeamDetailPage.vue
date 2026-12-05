<script setup>
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { useAuth } from '../composables/useAuth'
import { teamShareApi } from '../api/teamShareApi'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { moveRosterApi } from '../api/moveRoster'
import { itemRosterApi } from '../api/itemRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { localizedName } from '../utils/localizedName'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { STAT_KEYS, STAT_COLORS, calcStat, useTeamStore } from '../composables/useTeamStore'
import { teamToShowdownPaste } from '../utils/showdownTeamExport'
import { copyText } from '../utils/clipboard'
import PokemonMemberEditor from '../components/PokemonMemberEditor.vue'
import ItemIcon from '../components/ItemIcon.vue'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { localePath } = useLocalePath()
const { isLoggedIn } = useAuth()

const shareCode = computed(() => route.params.shareCode)

const team = ref(null)
const loading = ref(true)
const notFound = ref(false)

const isEditing = ref(false)
const editTitle = ref('')
const editDescription = ref('')
const editRentalCode = ref('')
const editIsPublic = ref(true)
const editBattleFormat = ref('singles')
const saving = ref(false)
const saveError = ref('')

const editingMemberIdx = ref(-1)
const editingMember = computed(() => {
  if (editingMemberIdx.value < 0 || !team.value?.teamSnapshot) return null
  const snap = team.value.teamSnapshot
  return Array.isArray(snap) ? snap[editingMemberIdx.value] : null
})

const deleteConfirm = ref(false)
const deleting = ref(false)
const deleteError = ref('')
const copied = ref(false)
let copiedTimer = null

const reportConfirmVisible = ref(false)
const reporting = ref(false)
const reportError = ref('')
const reported = ref(false)

const isOwner = computed(() => team.value?.isOwner === true)

const filledMembers = computed(() => {
  if (!team.value?.teamSnapshot) return []
  const snapshot = team.value.teamSnapshot
  return (Array.isArray(snapshot) ? snapshot : [])
    .map((m, idx) => ({ ...m, slotIdx: idx }))
    .filter(m => m.pokemon)
})

async function copyCode() {
  const text = team.value?.rentalCode || team.value?.shareCode
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 2000)
  } catch {}
}

/* ═══ 拿去用：匯入組隊建構器、複製 Showdown 文字 ═══ */
const { teamMembers: builderMembers, restoreSlot } = useTeamStore()
const importConfirmOpen = ref(false)
const actionMsg = ref('')
let actionMsgTimer = null

function flashAction(msg) {
  actionMsg.value = msg
  clearTimeout(actionMsgTimer)
  actionMsgTimer = setTimeout(() => { actionMsg.value = '' }, 3000)
}

const builderHasTeam = computed(() => builderMembers.some((m) => m?.pokemon))

function requestImportToBuilder() {
  // 組隊建構器裡已經有隊伍時，先確認會被取代
  if (builderHasTeam.value) importConfirmOpen.value = true
  else importToBuilder()
}

function importToBuilder() {
  const snapshot = Array.isArray(team.value?.teamSnapshot) ? team.value.teamSnapshot : []
  for (let i = 0; i < builderMembers.length; i++) {
    restoreSlot(i, snapshot[i]?.pokemon ? snapshot[i] : {})
  }
  importConfirmOpen.value = false
  router.push(localePath('/team-builder'))
}

async function copyShowdown() {
  const ok = await copyText(teamToShowdownPaste(filledMembers.value))
  flashAction(ok ? t('teamShare.detailPage.showdownCopied') : t('teamShare.detailPage.copyFailed'))
}

const REPORT_KEY_PREFIX = 'reported_'
function hasReported(code) {
  return localStorage.getItem(REPORT_KEY_PREFIX + code) === '1'
}

function openReportConfirm() {
  if (hasReported(shareCode.value) || reported.value) return
  reportError.value = ''
  reportConfirmVisible.value = true
}

async function submitReport() {
  reporting.value = true
  try {
    await teamShareApi.report(shareCode.value)
    localStorage.setItem(REPORT_KEY_PREFIX + shareCode.value, '1')
    reported.value = true
    reportConfirmVisible.value = false
  } catch {
    reportError.value = t('teamShare.detailPage.reportError')
  } finally {
    reporting.value = false
  }
}

async function fetchTeam() {
  loading.value = true
  notFound.value = false
  try {
    const { data } = await teamShareApi.getByShareCode(shareCode.value)
    team.value = data
    enrichSnapshot()
  } catch (err) {
    if (err.response?.status === 404) notFound.value = true
    else console.error('Failed to fetch team', err)
  } finally {
    loading.value = false
  }
}

async function enrichSnapshot() {
  if (!team.value?.teamSnapshot) return
  try {
    const [pokRes, movRes, itmRes] = await Promise.all([
      pokemonRosterApi.getPokemonList(),
      moveRosterApi.getMoves(),
      itemRosterApi.getItems(),
    ])
    const pokByApi = Object.fromEntries((pokRes.data || []).map(p => [p.apiName, p]))
    const movByName = Object.fromEntries((movRes.data || []).map(m => [m.name, m]))
    const itmByName = Object.fromEntries((itmRes.data || []).map(i => [i.name, i]))
    const snap = team.value.teamSnapshot
    if (!Array.isArray(snap)) return
    for (const member of snap) {
      if (member.pokemon) {
        const fp = pokByApi[member.pokemon.apiName]
        if (fp) Object.assign(member.pokemon, fp)
      }
      if (Array.isArray(member.moves)) {
        for (let i = 0; i < member.moves.length; i++) {
          const mv = member.moves[i]
          if (mv?.name) {
            const fm = movByName[mv.name]
            if (fm) Object.assign(mv, fm)
          }
        }
      }
      if (member.heldItem?.name) {
        const fi = itmByName[member.heldItem.name]
        if (fi) Object.assign(member.heldItem, fi)
      }
    }
    const abilityPromises = snap
      .filter(m => m.ability?.name && m.pokemon?.apiName)
      .map(async (m) => {
        try {
          const abRes = await pokemonRosterApi.getPokemonAbilities(m.pokemon.apiName)
          const fa = (abRes.data || []).find(a => a.name === m.ability.name)
          if (fa) Object.assign(m.ability, fa)
        } catch {}
      })
    await Promise.all(abilityPromises)
    team.value = { ...team.value }
  } catch (e) {
    console.error('enrichSnapshot failed', e)
  }
}

function startEditing() {
  editTitle.value = team.value.title
  editDescription.value = team.value.description || ''
  editRentalCode.value = team.value.rentalCode || ''
  editIsPublic.value = team.value.isPublic
  editBattleFormat.value = team.value.battleFormat === 'doubles' ? 'doubles' : 'singles'
  editingMemberIdx.value = -1
  isEditing.value = true
}

function serializeSnapshot(snapshot) {
  if (!Array.isArray(snapshot)) return snapshot
  return snapshot.map(m => ({
    pokemon: m.pokemon,
    types: m.types,
    ability: m.ability,
    statPoints: m.statPoints ? { ...m.statPoints } : {},
    nature: m.nature,
    moves: Array.isArray(m.moves) ? [...m.moves] : [null, null, null, null],
    heldItem: m.heldItem,
  }))
}

function getPreviewIds(snapshot) {
  if (!Array.isArray(snapshot)) return []
  return snapshot
    .filter(m => m.pokemon)
    .map(m => ({
      apiName: m.pokemon.apiName,
      nationalDexNumber: m.pokemon.nationalDexNumber,
      formId: m.pokemon.formId,
      mega: m.pokemon.isMega || m.pokemon.mega || false,
    }))
}

async function saveEdit() {
  saving.value = true
  saveError.value = ''
  try {
    const snapshot = serializeSnapshot(team.value.teamSnapshot)
    const { data } = await teamShareApi.update(shareCode.value, {
      title: editTitle.value.trim(),
      description: editDescription.value.trim(),
      rentalCode: editRentalCode.value.trim() || null,
      isPublic: editIsPublic.value,
      battleFormat: editBattleFormat.value,
      teamSnapshot: snapshot,
      previewPokemonIds: getPreviewIds(snapshot),
    })
    team.value = data
    isEditing.value = false
    editingMemberIdx.value = -1
    enrichSnapshot()
  } catch (err) {
    if (err.response?.status === 403) {
      saveError.value = t('teamShare.detailPage.notOwner')
      isEditing.value = false
    } else {
      saveError.value = err.response?.data?.error || t('teamShare.shareModal.genericError')
    }
  } finally {
    saving.value = false
  }
}

async function doDelete() {
  deleting.value = true
  deleteError.value = ''
  try {
    await teamShareApi.delete(shareCode.value)
    deleteConfirm.value = false
    router.push(localePath('/teams'))
  } catch (err) {
    // 失敗時留在確認框裡說明原因，不要默默關掉
    deleteError.value = err.response?.status === 403
      ? t('teamShare.detailPage.notOwner')
      : t('myTeams.deleteError')
  } finally {
    deleting.value = false
  }
}

function cancelEdit() {
  isEditing.value = false
  editingMemberIdx.value = -1
  saveError.value = ''
  fetchTeam()
}

function onMemberUpdate(idx, updatedMember) {
  if (!team.value?.teamSnapshot || !Array.isArray(team.value.teamSnapshot)) return
  const snap = [...team.value.teamSnapshot]
  snap[idx] = { ...snap[idx], ...updatedMember }
  team.value = { ...team.value, teamSnapshot: snap }
}

function natureLabelAndEffect(id) {
  const label = t('pokemon.natures.' + id)
  const def = NATURE_DEFS[id]
  if (!def?.mult || Object.keys(def.mult).length === 0) return label
  const parts = []
  for (const [k, v] of Object.entries(def.mult)) {
    if (v > 1) parts.push(`${t('pokemon.stats.' + k)}↑`)
    else if (v < 1) parts.push(`${t('pokemon.stats.' + k)}↓`)
  }
  return `${label} (${parts.join(' ')})`
}

function memberStats(m) {
  if (!m.pokemon) return []
  return STAT_KEYS.map(key => {
    const actual = calcStat(m.pokemon, key, m.statPoints, m.nature)
    return {
      key,
      label: t('pokemon.stats.' + key),
      actual,
      barPct: Math.min((actual / 260) * 100, 100),
      color: STAT_COLORS[key],
      evPts: m.statPoints[key] || 0,
    }
  })
}

function pokemonName(p) {
  return localizedName(p) || p.apiName
}

function moveTypeName(mv) {
  if (!mv) return ''
  const t = mv.type || mv.typeName
  if (typeof t === 'object' && t !== null) return t.name || ''
  return t || ''
}

onMounted(() => {
  reported.value = hasReported(shareCode.value)
  fetchTeam()
})
</script>

<template>
  <div class="container team-detail-page">
    <div v-if="loading" class="loading-state">
      <span class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
      <span>{{ t('common.loading') }}</span>
    </div>

    <div v-else-if="notFound" class="empty-state">
      <span class="material-symbols-rounded empty-icon" aria-hidden="true">search_off</span>
      <p>{{ t('teamShare.detailPage.notFound') }}</p>
      <router-link :to="localePath('/teams')" class="btn-go-list">
        {{ t('teamShare.detailPage.backToList') }}
      </router-link>
    </div>

    <template v-else-if="team">
      <div v-if="team.expired" class="expired-banner">
        <span class="material-symbols-rounded" aria-hidden="true">warning</span>
        {{ t('teamShare.detailPage.expiredWarning') }}
      </div>

      <!-- Header -->
      <div class="page-header">
        <div class="header-left">
          <router-link :to="localePath('/teams')" class="back-link">
            <span class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
            {{ t('teamShare.detailPage.backToList') }}
          </router-link>
          <h1 class="page-title">
            <template v-if="!isEditing">{{ team.title }}</template>
            <input v-else v-model="editTitle" class="edit-title-input" maxlength="100" />
          </h1>
          <div class="team-meta">
            <span v-if="!isEditing" class="meta-badge bf-badge">
              {{ team.battleFormat === 'doubles' ? t('teamShare.listPage.tagDoubles') : t('teamShare.listPage.tagSingles') }}
            </span>
            <span v-if="team.rentalCode" class="meta-badge rental-badge copyable" @click="copyCode" :title="t('teamShare.detailPage.copyId')">
              <span class="material-symbols-rounded" aria-hidden="true">confirmation_number</span>
              {{ team.rentalCode }}
              <span class="material-symbols-rounded copy-icon" aria-hidden="true">{{ copied ? 'check' : 'content_copy' }}</span>
            </span>
            <span class="meta-item">
              <span class="material-symbols-rounded" aria-hidden="true">visibility</span>
              {{ team.viewCount }}
            </span>
            <span class="meta-item">
              <span class="material-symbols-rounded" aria-hidden="true">schedule</span>
              {{ new Date(team.createdAt).toLocaleDateString() }}
            </span>
            <span v-if="team.ownerDisplayName" class="meta-item">
              <span class="material-symbols-rounded" aria-hidden="true">person</span>
              {{ team.ownerDisplayName }}
            </span>
          </div>
        </div>
        <div class="header-actions">
          <template v-if="!isEditing">
            <button type="button" class="btn-edit btn-use" :disabled="!filledMembers.length" @click="requestImportToBuilder">
              <span class="material-symbols-rounded" aria-hidden="true">construction</span>
              {{ t('teamShare.detailPage.importToBuilder') }}
            </button>
            <button type="button" class="btn-report btn-copy-showdown" :disabled="!filledMembers.length" @click="copyShowdown">
              <span class="material-symbols-rounded" aria-hidden="true">content_copy</span>
              {{ t('teamShare.detailPage.copyShowdown') }}
            </button>
            <button
              type="button" class="btn-report" :class="{ reported }" :disabled="reported"
              @click="openReportConfirm"
              :title="reported ? t('teamShare.detailPage.alreadyReported') : t('teamShare.detailPage.reportBtn')"
            >
              <span class="material-symbols-rounded" aria-hidden="true">{{ reported ? 'check_circle' : 'flag' }}</span>
              {{ reported ? t('teamShare.detailPage.alreadyReported') : t('teamShare.detailPage.reportBtn') }}
            </button>
            <button v-if="isOwner" type="button" class="btn-edit" @click="startEditing">
              <span class="material-symbols-rounded" aria-hidden="true">edit</span>
              {{ t('teamShare.detailPage.edit') }}
            </button>
          </template>
          <template v-else>
            <button type="button" class="btn-save" :disabled="saving || !editTitle.trim()" @click="saveEdit">
              <span v-if="saving" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
              <span v-else class="material-symbols-rounded" aria-hidden="true">save</span>
              {{ t('teamShare.detailPage.save') }}
            </button>
            <button type="button" class="btn-delete" :aria-label="t('teamShare.detailPage.deleteBtn')" @click="deleteError = ''; deleteConfirm = true">
              <span class="material-symbols-rounded" aria-hidden="true">delete</span>
            </button>
            <button type="button" class="btn-cancel" @click="cancelEdit">
              {{ t('common.close') }}
            </button>
          </template>
        </div>
      </div>

      <!-- Edit fields -->
      <div v-if="isEditing" class="edit-fields">
        <label class="edit-label">
          <span>{{ t('teamShare.shareModal.teamDescription') }}</span>
          <textarea v-model="editDescription" rows="3" maxlength="500"></textarea>
        </label>
        <label class="edit-label">
          <span>{{ t('teamShare.detailPage.rentalCodeLabel') }}</span>
          <input v-model="editRentalCode" type="text" maxlength="20" :placeholder="t('teamShare.detailPage.rentalCodePlaceholder')" class="edit-text-input" />
        </label>
        <label class="edit-check">
          <input v-model="editIsPublic" type="checkbox" />
          <span>{{ t('teamShare.shareModal.publicLabel') }}</span>
        </label>
        <div class="edit-battle-format">
          <span class="edit-bf-label">{{ t('teamShare.battleFormat.label') }}</span>
          <div class="edit-bf-options">
            <label class="edit-bf-option">
              <input v-model="editBattleFormat" type="radio" value="singles" />
              <span>{{ t('teamShare.shareModal.battleFormatSingles') }}</span>
            </label>
            <label class="edit-bf-option">
              <input v-model="editBattleFormat" type="radio" value="doubles" />
              <span>{{ t('teamShare.shareModal.battleFormatDoubles') }}</span>
            </label>
          </div>
        </div>
      </div>

      <p v-if="saveError" class="save-error">{{ saveError }}</p>
      <p v-if="!isEditing && team.description" class="team-description">{{ team.description }}</p>

      <!-- Members -->
      <section class="members-grid">
        <article
          v-for="m in filledMembers"
          :key="m.slotIdx"
          class="member-card"
          :class="{ 'card-clickable': isEditing }"
          @click="isEditing ? editingMemberIdx = m.slotIdx : null"
        >
          <div class="mc-header">
            <img :src="getPokemonImageUrl(m.pokemon)" class="mc-avatar" />
            <div class="mc-info">
              <h3 class="mc-name">{{ pokemonName(m.pokemon) }}</h3>
              <div class="mc-types">
                <span v-for="tp in m.types" :key="tp" :class="typeBadgeClasses(tp)">{{ t('pokemon.types.' + tp) }}</span>
              </div>
              <div class="mc-nature">{{ natureLabelAndEffect(m.nature) }}</div>
              <div v-if="m.ability" class="mc-ability">
                <span class="material-symbols-rounded" aria-hidden="true">auto_awesome</span>
                {{ localizedName(m.ability) }}
              </div>
            </div>
            <div class="mc-right">
              <div v-if="m.heldItem" class="mc-held">
                <ItemIcon :item="m.heldItem" :size="22" />
                <span class="mc-held-name">{{ localizedName(m.heldItem) }}</span>
              </div>
            </div>
          </div>

          <div class="mc-stats">
            <div v-for="s in memberStats(m)" :key="s.key" class="mc-stat-row">
              <span class="mc-stat-label" :style="{ color: s.color }">{{ s.label }}</span>
              <div class="mc-stat-bar-track">
                <div class="mc-stat-bar-fill" :style="{ width: s.barPct + '%', background: s.color }"></div>
              </div>
              <span class="mc-stat-val">{{ s.actual }}</span>
              <span v-if="s.evPts" class="mc-stat-ev">+{{ s.evPts }}</span>
            </div>
          </div>

          <div class="mc-moves">
            <div v-for="(mv, mi) in m.moves" :key="mi" class="mc-move-chip" :class="{ empty: !mv }">
              <template v-if="mv">
                <span :class="typeBadgeClasses(moveTypeName(mv))">{{ t('pokemon.types.' + moveTypeName(mv)) }}</span>
                <span class="mc-move-name">{{ localizedName(mv) }}</span>
                <span class="mc-move-cat">{{ mv.category ? t('pokemon.categories.' + mv.category) : '' }}</span>
              </template>
              <template v-else><span class="mc-move-empty">—</span></template>
            </div>
          </div>
        </article>
      </section>

      <!-- Member editor modal -->
      <Teleport to="body">
        <Transition name="modal">
          <div v-if="editingMemberIdx >= 0 && editingMember" class="modal-overlay editor-modal-overlay" @click.self="editingMemberIdx = -1">
            <div class="editor-modal">
              <div class="editor-modal-header">
                <div class="editor-modal-title-row">
                  <img v-if="editingMember.pokemon" :src="getPokemonImageUrl(editingMember.pokemon)" class="editor-modal-avatar" />
                  <h3 class="editor-modal-title">
                    {{ editingMember.pokemon ? pokemonName(editingMember.pokemon) : t('teamShare.detailPage.editMember') }}
                  </h3>
                </div>
                <button type="button" class="btn-close-editor" :aria-label="t('common.close')" @click="editingMemberIdx = -1">
                  <span class="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              </div>
              <div class="editor-modal-body">
                <PokemonMemberEditor
                  :member="editingMember"
                  @update="(updated) => onMemberUpdate(editingMemberIdx, updated)"
                />
              </div>
            </div>
          </div>
        </Transition>
      </Teleport>

      <!-- Delete confirm -->
      <ConfirmDialog
        :open="deleteConfirm"
        :title="t('teamShare.detailPage.deleteConfirmTitle')"
        :message="t('teamShare.detailPage.deleteConfirmMsg')"
        :confirm-label="t('teamShare.detailPage.deleteBtn')"
        danger
        :busy="deleting"
        :error="deleteError"
        @confirm="doDelete"
        @cancel="deleteConfirm = false"
      />
    </template>

    <p v-if="actionMsg" class="action-toast" role="status">{{ actionMsg }}</p>

    <ConfirmDialog
      :open="importConfirmOpen"
      :title="t('teamShare.detailPage.importConfirmTitle')"
      :message="t('teamShare.detailPage.importConfirmMsg')"
      :confirm-label="t('teamShare.detailPage.importToBuilder')"
      @confirm="importToBuilder"
      @cancel="importConfirmOpen = false"
    />

    <!-- Report confirm -->
    <ConfirmDialog
      :open="reportConfirmVisible"
      :title="t('teamShare.detailPage.reportTitle')"
      :message="t('teamShare.detailPage.reportMsg')"
      :confirm-label="t('teamShare.detailPage.reportConfirm')"
      :busy="reporting"
      :error="reportError"
      @confirm="submitReport"
      @cancel="reportConfirmVisible = false"
    />
  </div>
</template>

<style scoped>
.action-toast {
  position: fixed;
  left: 50%;
  bottom: calc(var(--tabbar-h) + 24px);
  z-index: 950;
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100vw - 32px);
  margin: 0;
  padding: 10px 18px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  font-size: 0.9rem;
}
.expired-banner { display: flex; align-items: center; gap: 10px; padding: 14px 18px; margin-bottom: 20px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: var(--radius-sm, 10px); color: var(--warning); font-size: 0.9rem; font-weight: 600; }
.expired-banner .material-symbols-rounded { font-size: 22px; }

.page-header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 24px; gap: 16px; flex-wrap: wrap; }
.header-left { flex: 1; min-width: 0; }
.back-link { display: inline-flex; align-items: center; gap: 4px; font-size: 0.82rem; color: var(--text-muted); margin-bottom: 8px; transition: color 0.2s; }
.back-link:hover { color: var(--accent-text); }
.back-link .material-symbols-rounded { font-size: 18px; }
.page-title { font-size: 1.5rem; font-weight: 800; margin-bottom: 10px; }
.edit-title-input { width: 100%; padding: 8px 12px; background: var(--bg-glass); border: 1px solid var(--accent-glow); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 1.3rem; font-weight: 800; font-family: inherit; outline: none; }

.team-meta { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.rental-badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 12px; background: var(--accent-soft); border-radius: var(--radius-xs); color: var(--accent-text); font-size: 0.82rem; font-weight: 700; }
.rental-badge.copyable { cursor: pointer; transition: background 0.2s; }
.rental-badge.copyable:hover { background: var(--accent-strong); color: var(--on-accent); }
.rental-badge .material-symbols-rounded { font-size: 16px; }
.rental-badge .copy-icon { font-size: 14px; opacity: 0.6; }
.rental-badge.copyable:hover .copy-icon { opacity: 1; }
.bf-badge { font-size: 0.78rem; font-weight: 700; padding: 4px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); color: var(--text-secondary); }
.meta-badge { /* shared */ }
.meta-item { display: flex; align-items: center; gap: 4px; font-size: 0.8rem; color: var(--text-muted); }
.meta-item .material-symbols-rounded { font-size: 16px; }

.header-actions { display: flex; flex-wrap: wrap; gap: 8px; flex-shrink: 0; }
.header-actions > button { white-space: nowrap; min-height: 44px; }
.btn-report { display: flex; align-items: center; gap: 6px; padding: 10px 16px; border: 1px solid var(--border); border-radius: var(--radius-sm); font-size: 0.82rem; font-weight: 600; font-family: inherit; cursor: pointer; transition: all 0.2s; background: transparent; color: var(--text-muted); }
.btn-report:hover:not(:disabled) { background: rgba(239, 68, 68, 0.1); border-color: var(--danger); color: var(--danger); }
.btn-report.reported { cursor: default; opacity: 0.6; }
.btn-report .material-symbols-rounded { font-size: 18px; }
.report-title { display: flex; align-items: center; gap: 8px; font-size: 1.1rem; color: var(--danger); }
.report-title .material-symbols-rounded { font-size: 22px; }
.report-msg { color: var(--text-muted); font-size: 0.9rem; line-height: 1.6; margin: 8px 0 16px; }

.btn-edit, .btn-save, .btn-cancel, .btn-delete { display: flex; align-items: center; gap: 6px; padding: 10px 20px; border: 1px solid var(--border); border-radius: var(--radius-sm); font-size: 0.88rem; font-weight: 600; font-family: inherit; cursor: pointer; transition: all 0.2s; }
.btn-edit { background: var(--accent-soft); border-color: var(--accent-glow); color: var(--accent-text); }
.btn-edit:hover { background: var(--accent-strong); color: var(--on-accent); }
.btn-save { background: var(--accent-strong); border-color: var(--accent); color: var(--on-accent); }
.btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-delete { background: rgba(248, 113, 113, 0.1); border-color: rgba(248, 113, 113, 0.3); color: var(--danger); padding: 10px 12px; }
.btn-delete:hover { background: var(--danger-strong); color: var(--on-accent); }
.btn-cancel { background: var(--bg-glass); color: var(--text-secondary); }
.btn-cancel:hover { background: var(--bg-elevated); color: var(--text-primary); }
.btn-edit .material-symbols-rounded, .btn-save .material-symbols-rounded, .btn-delete .material-symbols-rounded { font-size: 18px; }

.edit-fields { display: flex; flex-direction: column; gap: 14px; padding: 20px; background: var(--bg-card); border: 1px solid var(--accent-glow); border-radius: var(--radius); margin-bottom: 24px; }
.edit-label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); }
.edit-label textarea, .edit-text-input { padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.9rem; font-family: inherit; resize: vertical; outline: none; }
.edit-label textarea:focus, .edit-text-input:focus { border-color: var(--accent); }
.edit-check { display: flex; align-items: center; gap: 8px; font-size: 0.88rem; color: var(--text-secondary); cursor: pointer; }
.edit-check input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--accent); }
.edit-battle-format { display: flex; flex-direction: column; gap: 8px; }
.edit-bf-label { font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); }
.edit-bf-options { display: flex; flex-wrap: wrap; gap: 14px; }
.edit-bf-option { display: inline-flex; align-items: center; gap: 6px; font-size: 0.88rem; color: var(--text-secondary); cursor: pointer; }
.edit-bf-option input[type="radio"] { width: 16px; height: 16px; accent-color: var(--accent); }

.save-error { padding: 10px 14px; background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.3); border-radius: var(--radius-sm); color: var(--danger); font-size: 0.85rem; margin-bottom: 20px; }
.team-description { font-size: 0.92rem; color: var(--text-secondary); line-height: 1.6; margin-bottom: 24px; padding: 16px; background: var(--bg-glass); border-radius: var(--radius-sm); }

.members-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; overflow: hidden; }
.member-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: 20px; display: flex; flex-direction: column; gap: 14px; min-width: 0; overflow: hidden; }

.editor-modal-overlay { z-index: 1100; }
.editor-modal { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); width: 94%; max-width: 560px; max-height: 88vh; display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4); }
.editor-modal-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
.editor-modal-title-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.editor-modal-avatar { width: 36px; height: 36px; object-fit: contain; image-rendering: pixelated; background: var(--bg-glass); border-radius: 8px; padding: 2px; flex-shrink: 0; }
.editor-modal-title { font-size: 1rem; font-weight: 700; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.editor-modal-body { flex: 1; overflow-y: auto; padding: 16px 20px; }

.btn-close-editor { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 8px; background: none; border: 1px solid var(--border); color: var(--text-muted); cursor: pointer; flex-shrink: 0; transition: all 0.2s; }
.btn-close-editor:hover { color: var(--text-primary); background: var(--bg-glass); }
.btn-close-editor .material-symbols-rounded { font-size: 18px; }

.mc-header { display: flex; align-items: center; gap: 12px; }
.mc-avatar { width: 56px; height: 56px; object-fit: contain; image-rendering: pixelated; background: var(--bg-glass); border-radius: var(--radius-sm); padding: 4px; flex-shrink: 0; }
.mc-info { flex: 1; min-width: 0; }
.mc-name { font-size: 1rem; font-weight: 700; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mc-types { display: flex; gap: 4px; margin-bottom: 4px; }
.mc-nature { font-size: 0.74rem; color: var(--text-muted); }
.mc-ability { display: flex; align-items: center; gap: 4px; margin-top: 3px; font-size: 0.74rem; color: var(--text-secondary); }
.mc-ability .material-symbols-rounded { font-size: 14px; color: var(--accent-text); }

.mc-right { display: flex; flex-direction: column; align-items: center; gap: 8px; flex-shrink: 0; max-width: 110px; overflow: hidden; }
.mc-held { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 10px; background: var(--bg-glass); border-radius: var(--radius-sm); max-width: 110px; }
.mc-held-name { font-size: 0.68rem; font-weight: 700; text-align: center; word-break: break-word; line-height: 1.2; }

.member-card.card-clickable { cursor: pointer; transition: border-color 0.2s, box-shadow 0.2s; }
.member-card.card-clickable:hover { border-color: var(--accent-glow); box-shadow: 0 0 0 1px var(--accent-glow); }

.mc-stats { display: flex; flex-direction: column; gap: 4px; }
.mc-stat-row { display: grid; grid-template-columns: max-content 1fr 30px 24px; align-items: center; gap: 6px; }
.mc-stat-label { font-size: 0.68rem; font-weight: 600; white-space: nowrap; }
.mc-stat-bar-track { height: 6px; background: rgba(255,255,255,0.04); border-radius: 3px; overflow: hidden; }
.mc-stat-bar-fill { height: 100%; border-radius: 3px; transition: width 0.3s ease; }
.mc-stat-val { font-size: 0.72rem; font-weight: 700; text-align: right; }
.mc-stat-ev { font-size: 0.62rem; color: var(--points); font-weight: 600; }

.mc-moves { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; min-width: 0; }
.mc-move-chip { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-glass); border-radius: var(--radius-xs); font-size: 0.76rem; min-width: 0; overflow: hidden; }
.mc-move-chip.empty { justify-content: center; color: var(--text-muted); }
.mc-move-chip :deep(.type-badge) { padding: 1px 6px; border-radius: 4px; font-size: 0.6rem; font-weight: 600; line-height: 1.4; letter-spacing: 0.3px; flex-shrink: 0; }
.mc-move-name { flex: 1; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mc-move-cat { font-size: 0.64rem; color: var(--text-muted); flex-shrink: 0; }

.loading-state { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 80px 0; color: var(--text-muted); }
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 80px 20px; color: var(--text-muted); }
.empty-icon { font-size: 56px; }
.btn-go-list { padding: 10px 24px; background: var(--accent-strong); border-radius: var(--radius-sm); color: var(--on-accent); font-weight: 600; font-size: 0.9rem; }

.modal-overlay { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.6); backdrop-filter: blur(4px); }
.modal-box { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: 28px; width: 90%; max-width: 400px; }
.delete-title { font-size: 1.1rem; font-weight: 700; margin-bottom: 10px; }
.delete-msg { font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 20px; }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
.btn-danger { display: flex; align-items: center; gap: 6px; padding: 10px 20px; background: var(--danger-strong); border: none; border-radius: var(--radius-sm); color: var(--on-accent); font-size: 0.88rem; font-weight: 600; font-family: inherit; cursor: pointer; }
.btn-danger:disabled { opacity: 0.5; cursor: not-allowed; }

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.modal-enter-active, .modal-leave-active { transition: opacity 0.2s; }
.modal-enter-from, .modal-leave-to { opacity: 0; }

@media (max-width: 1024px) { .members-grid { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 768px) {
  .members-grid { grid-template-columns: 1fr; }
  .mc-moves { grid-template-columns: 1fr; }
  .page-header { flex-direction: column; }
  .header-actions { width: 100%; }
  .editor-modal { width: 100%; max-width: 100%; max-height: 100vh; border-radius: 0; }
}
</style>
