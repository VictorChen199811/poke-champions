<script setup>
import { useTeamStore } from '../composables/useTeamStore'
import TeamCheckup from '../components/TeamCheckup.vue'
import { teamListQuery, tacticIcons } from '../utils/teamExplorer'
import BaseButton from '../components/ui/BaseButton.vue'
import BaseToast from '../components/ui/BaseToast.vue'
import AsyncState from '../components/ui/AsyncState.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { teamCardDefaults } from '../utils/share'
import ShareCardModal from '../components/ShareCardModal.vue'
import ShareActions from '../components/ShareActions.vue'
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
import { localizedName } from '../utils/localizedName'
import { useSharedTeamImport } from '../composables/useSharedTeamImport'
import TeamLibraryPanel from '../components/TeamLibraryPanel.vue'
import { teamToShowdownPaste } from '../utils/showdownTeamExport'
import { copyText } from '../utils/clipboard'
import { trackEvent } from '../utils/analytics'
import PokemonMemberEditor from '../components/PokemonMemberEditor.vue'
import TeamMemberCard from '../components/TeamMemberCard.vue'
import { useMegaEffectiveTypes } from '../composables/useMegaEffectiveTypes'

const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const { isLoggedIn } = useAuth()

const listLink = computed(() => ({
  path: localePath('/teams'),
  query: teamListQuery(route.query),
}))
const shareCode = computed(() => route.params.shareCode)

const team = ref(null)
const loading = ref(true)
const notFound = ref(false)

const isEditing = ref(false)
const checkupOpen = ref(false)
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

const snapshotMembers = () => (Array.isArray(team.value?.teamSnapshot) ? team.value.teamSnapshot : [])
const { effectiveTypesOf, effectivePokemonOf } = useMegaEffectiveTypes(snapshotMembers)

const filledMembers = computed(() =>
  snapshotMembers()
    .map((m, idx) => ({ ...m, slotIdx: idx }))
    .filter(m => m.pokemon)
    .map(m => ({ ...m, types: effectiveTypesOf(m) })),
)

const { teamMembers } = useTeamStore()
const versus = ref(false)
const builderMembers = computed(() => teamMembers.map((m,slotIdx) => ({ ...m,slotIdx })).filter(m => m.pokemon))
const checkupMembers = computed(() => filledMembers.value.map(m => ({
  ...m, display:effectivePokemonOf(m),
})))
function importFromCheckup() {
  checkupOpen.value = false
  requestImport(team.value)
}

// 分享連結：不含查詢參數的隊伍網址（來源參數由 ShareActions 加上）
const teamShareUrl = computed(() =>
  shareCode.value ? `${window.location.origin}${localePath(`/teams/${shareCode.value}`)}` : '',
)
const cardDefaults = computed(() => teamCardDefaults(team.value, teamShareUrl.value))
const teamShareText = computed(() => t('teamShare.detailPage.shareText', { title: team.value?.title || '' }))

// 分享卡片：持有 Mega 石的成員以 Mega 後的樣子顯示
const shareCardVisible = ref(false)
const shareCardMembers = computed(() =>
  filledMembers.value.map(m => ({ ...m, displayPokemon: effectivePokemonOf(m) })),
)

async function copyCode() {
  const text = team.value?.rentalCode || team.value?.shareCode
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    trackEvent('team_share', { method: 'copy_code', member_count: filledMembers.value.length })
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 2000)
  } catch {}
}

/* ═══ 拿去用：匯入組隊建構器、複製 Showdown 文字 ═══ */
const { requestImport, pendingImport, confirmImport } = useSharedTeamImport()
const actionMsg = ref('')
let actionMsgTimer = null

function flashAction(msg) {
  actionMsg.value = msg
  clearTimeout(actionMsgTimer)
  actionMsgTimer = setTimeout(() => { actionMsg.value = '' }, 3000)
}

async function copyShowdown() {
  const ok = await copyText(teamToShowdownPaste(filledMembers.value))
  if (ok) trackEvent('team_share', { method: 'showdown_text', member_count: filledMembers.value.length })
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
    trackEvent('team_save', {
      method: 'update',
      member_count: snapshot.filter((m) => m?.pokemon).length,
      battle_format: data?.battleFormat,
      visibility: data?.isPublic === false ? 'private' : 'public',
      has_rental_code: Boolean(data?.rentalCode),
    })
    isEditing.value = false
    editingMemberIdx.value = -1
    enrichSnapshot()
  } catch (err) {
    if (err.response?.status === 403) {
      saveError.value = t('teamShare.detailPage.notOwner')
      isEditing.value = false
    } else {
      console.error('Team update failed', err.response?.status)
      saveError.value = t('teamShare.shareModal.genericError')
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
    router.push(listLink.value)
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



function pokemonName(p) {
  return localizedName(p) || p.apiName
}


onMounted(() => {
  reported.value = hasReported(shareCode.value)
  fetchTeam()
})
</script>

<template>
  <div class="container arena-page team-detail-page">
    <AsyncState v-if="loading" />

    <AsyncState v-else-if="notFound" state="empty" icon="search_off" :message="t('teamShare.detailPage.notFound')">
      <BaseButton :to="listLink">
        {{ t('teamShare.detailPage.backToList') }}
      </BaseButton>
    </AsyncState>

    <template v-else-if="team">
      <div v-if="team.expired" class="expired-banner">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
        {{ t('teamShare.detailPage.expiredWarning') }}
      </div>

      <!-- Header -->
      <div class="page-header">
        <div class="header-left">
          <router-link :to="listLink" class="back-link">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
            {{ t('teamShare.detailPage.backToList') }}
          </router-link>
          <h1 class="page-title race-title">
            <template v-if="!isEditing">{{ team.title }}</template>
            <input v-else v-model="editTitle" class="edit-title-input" maxlength="100" />
          </h1>
          <div class="team-meta">
            <span v-if="!isEditing" class="meta-badge bf-badge">
              {{ team.battleFormat === 'doubles' ? t('teamShare.listPage.tagDoubles') : t('teamShare.listPage.tagSingles') }}
            </span>
            <router-link v-for="key in team.tactics" :key="key" class="meta-badge bf-badge" :title="t('explore.cues.' + key)"
              :to="{path:localePath('/teams'), query:{format:team.battleFormat, tactic:key}}">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ tacticIcons[key] }}</span>
              {{ t('explore.types.' + key) }}
            </router-link>
            <span v-if="team.rentalCode" class="meta-badge rental-badge copyable" @click="copyCode" :title="t('teamShare.detailPage.copyId')">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">confirmation_number</span>
              {{ team.rentalCode }}
              <span translate="no" class="material-symbols-rounded copy-icon" aria-hidden="true">{{ copied ? 'check' : 'content_copy' }}</span>
            </span>
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">visibility</span>
              {{ team.viewCount }}
            </span>
            <span class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">schedule</span>
              {{ new Date(team.createdAt).toLocaleDateString(locale) }}
            </span>
            <span v-if="team.ownerDisplayName" class="meta-item">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">person</span>
              {{ team.ownerDisplayName }}
            </span>
          </div>
        </div>
        <div class="header-actions">
          <template v-if="!isEditing">
            <BaseButton variant="primary" icon="construction" :disabled="!filledMembers.length" @click="requestImport(team)">
              {{ t('teamShare.detailPage.importToBuilder') }}
            </BaseButton>
            <BaseButton class="checkup-open" icon="health_and_safety" :disabled="!filledMembers.length" @click="checkupOpen=true">
              {{ t('checkup.title') }}
            </BaseButton>
            <BaseButton v-if="builderMembers.length" class="versus-open" icon="swords" :disabled="!filledMembers.length" @click="versus=true">
              {{ t('squad.challenge') }}
            </BaseButton>
            <BaseButton icon="photo_library" :disabled="!filledMembers.length" @click="shareCardVisible = true">
              {{ t('teamShareCard.open') }}
            </BaseButton>
            <BaseButton icon="content_copy" :disabled="!filledMembers.length" @click="copyShowdown">
              {{ t('teamShare.detailPage.copyShowdown') }}
            </BaseButton>
            <BaseButton variant="ghost" :icon="reported ? 'check_circle' : 'flag'" :class="{ reported }" :disabled="reported" @click="openReportConfirm" :title="reported ? t('teamShare.detailPage.alreadyReported') : t('teamShare.detailPage.reportBtn')">
              {{ reported ? t('teamShare.detailPage.alreadyReported') : t('teamShare.detailPage.reportBtn') }}
            </BaseButton>
            <BaseButton icon="edit" v-if="isOwner" @click="startEditing">
              {{ t('teamShare.detailPage.edit') }}
            </BaseButton>
          </template>
          <template v-else>
            <BaseButton variant="primary" :disabled="saving || !editTitle.trim()" @click="saveEdit">
              <span v-if="saving" translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
              <span v-else translate="no" class="material-symbols-rounded" aria-hidden="true">save</span>
              {{ t('teamShare.detailPage.save') }}
            </BaseButton>
            <BaseButton variant="danger" icon="delete" :aria-label="t('teamShare.detailPage.deleteBtn')" @click="deleteError = ''; deleteConfirm = true"></BaseButton>
            <BaseButton variant="ghost" @click="cancelEdit">
              {{ t('common.close') }}
            </BaseButton>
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
          <input v-model="editIsPublic" type="checkbox" aria-describedby="edit-public-help" />
          <span>{{ t('teamShare.shareModal.publicLabel') }}</span>
        </label>
        <p id="edit-public-help" class="edit-help">
          {{ editIsPublic ? t('teamShare.shareModal.publicHelpOn') : t('teamShare.shareModal.publicHelpOff') }}
          {{ t('teamShare.shareModal.ownerVisible') }}
        </p>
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
      <ShareActions
        v-if="!isEditing && !team.expired"
        class="team-share-actions"
        size="sm"
        content-type="team"
        :listed="Boolean(cardDefaults.shareUrl)"
        :url="teamShareUrl"
        :text="teamShareText"
        :member-count="filledMembers.length"
      />

      <p v-if="!isEditing && team.description" class="team-description">{{ team.description }}</p>

      <TeamCheckup v-if="checkupOpen && !isEditing" :members="checkupMembers" :format="team.battleFormat || 'doubles'"
        @close="checkupOpen=false" @import="importFromCheckup" />
      <TeamCheckup v-if="versus && !isEditing" :members="builderMembers" :format="team.battleFormat || 'doubles'"
        :opponent="checkupMembers" :opponent-title="team.title" @close="versus=false" />
      <TeamLibraryPanel v-if="!isEditing && team.isPublic && !team.expired" :team="team" />

      <!-- Members -->
      <section class="members-grid">
        <TeamMemberCard
          v-for="m in filledMembers"
          :key="m.slotIdx"
          :member="m"
          :link-name="!isEditing"
          :class="{ 'card-clickable': isEditing }"
          @click="isEditing ? editingMemberIdx = m.slotIdx : null"
        />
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
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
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

    <BaseToast :message="actionMsg" />

    <ConfirmDialog
      :open="!!pendingImport"
      :title="t('teamShare.detailPage.importConfirmTitle')"
      :message="t('teamShare.detailPage.importConfirmMsg')"
      :confirm-label="t('teamShare.detailPage.importToBuilder')"
      @confirm="confirmImport"
      @cancel="pendingImport = null"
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

    <ShareCardModal
      v-if="team"
      :open="shareCardVisible"
      :members="shareCardMembers"
      v-bind="cardDefaults"
      :battle-format="team.battleFormat || ''"
      @close="shareCardVisible = false"
    />
  </div>
</template>

<style scoped>
.expired-banner { display: flex; align-items: center; gap: 10px; padding: 14px 18px; margin-bottom: 20px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: var(--radius-sm, 10px); color: var(--warning); font-size: var(--fs-sm); font-weight: 600; }
.expired-banner .material-symbols-rounded { font-size: 22px; }

.page-header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 24px; gap: 16px; flex-wrap: wrap; }
.header-left { flex: 1 1 21rem; min-width: 0; }
.back-link { display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-sm); color: var(--text-muted); margin-bottom: 8px; transition: color 0.2s; }
.back-link:hover { color: var(--accent-text); }
.back-link .material-symbols-rounded { font-size: 18px; }
.page-title { font-size: var(--fs-xl); font-weight: 800; margin-bottom: 10px; }
.edit-title-input { width: 100%; padding: 8px 12px; background: var(--bg-glass); border: 1px solid var(--accent-glow); border-radius: var(--radius-sm); color: var(--text-primary); font-size: var(--fs-xl); font-weight: 800; font-family: inherit; outline: none; }

.team-meta { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.rental-badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 12px; background: var(--accent-soft); border-radius: var(--radius-xs); color: var(--accent-text); font-size: var(--fs-sm); font-weight: 700; }
.rental-badge.copyable { cursor: pointer; transition: background 0.2s; }
.rental-badge.copyable:hover { background: var(--accent-strong); color: var(--on-accent); }
.rental-badge .material-symbols-rounded { font-size: 16px; }
.rental-badge .copy-icon { font-size: 14px; opacity: 0.6; }
.rental-badge.copyable:hover .copy-icon { opacity: 1; }
.bf-badge { font-size: var(--fs-xs); font-weight: 700; padding: 4px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); color: var(--text-secondary); }
.meta-badge { /* shared */ }
.meta-item { display: flex; align-items: center; gap: 4px; font-size: var(--fs-sm); color: var(--text-muted); }
.meta-item .material-symbols-rounded { font-size: 16px; }

.header-actions { display: flex; flex-wrap: wrap; gap: 8px; flex-shrink: 0; }
.header-actions > button { white-space: nowrap; min-height: 44px; }
.report-title { display: flex; align-items: center; gap: 8px; font-size: var(--fs-lg); color: var(--danger); }
.report-title .material-symbols-rounded { font-size: 22px; }
.report-msg { color: var(--text-muted); font-size: var(--fs-sm); line-height: 1.6; margin: 8px 0 16px; }

.edit-fields { display: flex; flex-direction: column; gap: 14px; padding: 20px; background: var(--bg-card); border: 1px solid var(--accent-glow); border-radius: var(--radius); margin-bottom: 24px; }
.edit-label { display: flex; flex-direction: column; gap: 6px; font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); }
.edit-label textarea, .edit-text-input { padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: var(--fs-sm); font-family: inherit; resize: vertical; outline: none; }
.edit-label textarea:focus, .edit-text-input:focus { border-color: var(--accent); }
.edit-check { display: flex; align-items: center; gap: 8px; font-size: var(--fs-sm); color: var(--text-secondary); cursor: pointer; }
.edit-help { margin: 0; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.5; }
.edit-check input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--accent); }
.edit-battle-format { display: flex; flex-direction: column; gap: 8px; }
.edit-bf-label { font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); }
.edit-bf-options { display: flex; flex-wrap: wrap; gap: 14px; }
.edit-bf-option { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); color: var(--text-secondary); cursor: pointer; }
.edit-bf-option input[type="radio"] { width: 16px; height: 16px; accent-color: var(--accent); }

.save-error { padding: 10px 14px; background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.3); border-radius: var(--radius-sm); color: var(--danger); font-size: var(--fs-sm); margin-bottom: 20px; }
.team-share-actions { margin-bottom: 20px; }
.team-description { font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.6; margin-bottom: 24px; padding: 16px; background: var(--bg-glass); border-radius: var(--radius-sm); }

.members-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }

.editor-modal-overlay { z-index: 1100; }
.editor-modal { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); width: 94%; max-width: 560px; max-height: 88vh; display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4); }
.editor-modal-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
.editor-modal-title-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.editor-modal-avatar { width: 36px; height: 36px; object-fit: contain; image-rendering: pixelated; background: var(--bg-glass); border-radius: var(--radius-sm); padding: 2px; flex-shrink: 0; }
.editor-modal-title { font-size: var(--fs-md); font-weight: 700; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.editor-modal-body { flex: 1; overflow-y: auto; padding: 16px 20px; }

.btn-close-editor { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: var(--radius-sm); background: none; border: 1px solid var(--border); color: var(--text-muted); cursor: pointer; flex-shrink: 0; transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s; }
.btn-close-editor:hover { color: var(--text-primary); background: var(--bg-glass); }
.btn-close-editor .material-symbols-rounded { font-size: 18px; }



.member-card.card-clickable { cursor: pointer; transition: border-color 0.2s, box-shadow 0.2s; }
.member-card.card-clickable:hover { border-color: var(--accent-glow); box-shadow: 0 0 0 1px var(--accent-glow); }



.modal-overlay { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.6); backdrop-filter: blur(4px); }
.modal-box { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: 28px; width: 90%; max-width: 400px; }
.delete-title { font-size: var(--fs-lg); font-weight: 700; margin-bottom: 10px; }
.delete-msg { font-size: var(--fs-sm); color: var(--text-secondary); margin-bottom: 20px; }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
.btn-danger { display: flex; align-items: center; gap: 6px; padding: 10px 20px; background: var(--danger-strong); border: none; border-radius: var(--radius-sm); color: var(--on-accent); font-size: var(--fs-sm); font-weight: 600; font-family: inherit; cursor: pointer; }
.btn-danger:disabled { opacity: 0.5; cursor: not-allowed; }

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.modal-enter-active, .modal-leave-active { transition: opacity 0.2s; }
.modal-enter-from, .modal-leave-to { opacity: 0; }

@media (max-width: 1024px) { .members-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 768px) {
  .members-grid { grid-template-columns: minmax(0, 1fr); }
  .page-header { flex-direction: column; }
  .header-left { flex: auto; width: 100%; }
  .header-actions { width: 100%; }
  .editor-modal { width: 100%; max-width: 100%; max-height: 100vh; border-radius: 0; }
}

.team-detail-page .page-header { padding-bottom: 16px; border-bottom: 1px solid var(--border-light); }
.header-actions { max-width: 100%; }
.team-detail-page .rental-badge { min-height: 44px; }
@media(max-width: 640px) {
  .header-actions .btn { flex: 1 1 44%; white-space: normal; padding-inline: 8px; }
}
</style>
