<script setup>
import { useBattlePreference } from '../composables/useBattlePreference'
import BaseButton from './ui/BaseButton.vue'
import { ref, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useTeamStore } from '../composables/useTeamStore'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { useLocalePath } from '../composables/useLocalePath'
import { useAuth } from '../composables/useAuth'
import { teamShareApi } from '../api/teamShareApi'
import { pokemonRosterApi } from '../api/pokemonRoster'
import BaseModal from './ui/BaseModal.vue'
import { copyText } from '../utils/clipboard'
import { trackEvent } from '../utils/analytics'
import { withShareSource } from '../utils/share'
import ShareActions from './ShareActions.vue'
import { useLocalTeams } from '../composables/useLocalTeams'

const { t } = useI18n()
const router = useRouter()
const { localePath } = useLocalePath()
const { teamMembers, refreshMemberData } = useTeamStore()
const { isLoggedIn, signInWithGoogle } = useAuth()
const { saveTeam, getTeam, activeLocalTeamId, setActiveLocalTeam } = useLocalTeams()

const props = defineProps({ visible: Boolean })
const emit = defineEmits(['close'])

const rentalCode = ref('')
const title = ref('')
const description = ref('')
const isPublic = ref(true)
const { teamFormat, setTeamFormat } = useBattlePreference()
const battleFormat = ref(teamFormat.value)
const submitting = ref(false)
const errorMsg = ref('')
const successCode = ref('')
const linkCopied = ref(false)
/** 未登入時存到這台裝置；成功後顯示「已存到這台裝置」 */
const localSavedTitle = ref('')
const overwriteLocal = ref(true)
const activeLocalTeam = computed(() => (activeLocalTeamId.value ? getTeam(activeLocalTeamId.value) : null))

// 打開時，如果組隊建構器是從本機隊伍載入的，預先帶入它的名稱與設定
watch(() => props.visible, (open) => {
  if (!open) return
  battleFormat.value = teamFormat.value
  const local = activeLocalTeam.value
  if (local && !title.value) {
    title.value = local.title
    description.value = local.description || ''
    rentalCode.value = local.rentalCode || ''
  }
  overwriteLocal.value = Boolean(local)
})

/** 分享成功後的完整網址（含語系），可以直接貼給別人 */
const shareUrl = computed(() =>
  successCode.value ? `${window.location.origin}${localePath(`/teams/${successCode.value}`)}` : '',
)

async function copyShareUrl() {
  linkCopied.value = await copyText(withShareSource(shareUrl.value, 'copy_link', 'team'))
  if (linkCopied.value) trackEvent('team_share', { method: 'copy_link', member_count: filledMembers.value.length })
  if (linkCopied.value) setTimeout(() => { linkCopied.value = false }, 2500)
}

const filledMembers = computed(() => teamMembers.filter(m => m.pokemon))
const hasTeam = computed(() => filledMembers.value.length > 0)

const canSubmit = computed(() =>
  title.value.trim() &&
  hasTeam.value &&
  !submitting.value
)

function saveLocally() {
  const id = saveTeam(
    {
      id: overwriteLocal.value ? activeLocalTeamId.value : null,
      title: title.value,
      description: description.value,
      rentalCode: rentalCode.value,
      battleFormat: battleFormat.value,
    },
    teamMembers,
  )
  if (!id) {
    errorMsg.value = t('localTeams.saveFailed')
    return
  }
  setActiveLocalTeam(id)
  localSavedTitle.value = title.value.trim()
  trackEvent('team_save', {
    method: 'local',
    member_count: filledMembers.value.length,
    battle_format: battleFormat.value,
  })
}

function goToMyTeams() {
  resetAndClose()
  router.push(localePath('/my-teams'))
}

function serializeTeam() {
  return teamMembers.map(m => ({
    pokemon: m.pokemon,
    types: m.types,
    ability: m.ability,
    statPoints: { ...m.statPoints },
    nature: m.nature,
    moves: [...m.moves],
    heldItem: m.heldItem,
  }))
}

function getPreviewIds() {
  return filledMembers.value.map(m => ({
    apiName: m.pokemon.apiName,
    nationalDexNumber: m.pokemon.nationalDexNumber,
    formId: m.pokemon.formId,
    mega: m.pokemon.isMega || m.pokemon.mega || false,
  }))
}

async function handleLogin() {
  try {
    await signInWithGoogle()
  } catch (e) {
    console.error('Login failed', e)
  }
}

async function onSubmit() {
  if (!canSubmit.value) return
  errorMsg.value = ''
  if (!isLoggedIn.value) {
    saveLocally()
    return
  }
  submitting.value = true

  try {
    const pokRes = await pokemonRosterApi.getPokemonList()
    await refreshMemberData(pokRes.data || [])

    const payload = {
      title: title.value.trim(),
      description: description.value.trim(),
      rentalCode: rentalCode.value.trim() || null,
      isPublic: isPublic.value,
      battleFormat: battleFormat.value,
      teamSnapshot: serializeTeam(),
      previewPokemonIds: getPreviewIds(),
    }
    const { data } = await teamShareApi.create(payload)
    setTeamFormat(payload.battleFormat)
    successCode.value = data.shareCode
    // GA4：只送數量與選項，不送標題、說明、租借代碼
    trackEvent('team_save', {
      method: 'create',
      member_count: payload.previewPokemonIds.length,
      battle_format: payload.battleFormat,
      visibility: payload.isPublic ? 'public' : 'private',
      has_rental_code: Boolean(payload.rentalCode),
    })
  } catch (err) {
    const msg = err.response?.data?.error
    errorMsg.value = msg || t('teamShare.shareModal.genericError')
  } finally {
    submitting.value = false
  }
}

function goToTeam() {
  emit('close')
  router.push(localePath(`/teams/${successCode.value}`))
}

function resetAndClose() {
  rentalCode.value = ''
  title.value = ''
  description.value = ''
  isPublic.value = true
  battleFormat.value = teamFormat.value
  errorMsg.value = ''
  successCode.value = ''
  localSavedTitle.value = ''
  linkCopied.value = false
  emit('close')
}
</script>

<template>
  <BaseModal
    :open="visible"
    :title="successCode ? t('teamShare.shareModal.successTitle') : localSavedTitle ? t('localTeams.savedTitle') : isLoggedIn ? t('teamShare.shareModal.title') : t('localTeams.saveTitle')"
    :persistent="submitting"
    max-width="520px"
    @close="resetAndClose"
  >
        <div class="modal-box">
          <!-- Success -->
          <template v-if="successCode">
            <div class="success-content">
              <span translate="no" class="material-symbols-rounded success-icon" aria-hidden="true">check_circle</span>
              <p class="success-hint">{{ t('teamShare.shareModal.successHint') }}</p>
              <div class="share-link-row">
                <input
                  class="share-link-input"
                  type="text"
                  readonly
                  :value="shareUrl"
                  :aria-label="t('teamShare.shareModal.shareLink')"
                  @focus="$event.target.select()"
                />
                <BaseButton :icon="linkCopied ? 'check' : 'content_copy'" @click="copyShareUrl">
                  {{ linkCopied ? t('teamShare.shareModal.linkCopied') : t('teamShare.shareModal.copyLink') }}
                </BaseButton>
              </div>
              <p class="sr-only" aria-live="polite">{{ linkCopied ? t('teamShare.shareModal.linkCopied') : '' }}</p>
              <ShareActions
                class="success-share"
                size="sm"
                content-type="team"
                hide-copy
                :url="shareUrl"
                :text="t('teamShare.detailPage.shareText', { title: title.trim() })"
                :member-count="filledMembers.length"
              />
              <p class="success-code-line">{{ t('teamShare.shareModal.shareCodeLabel') }}<code>{{ successCode }}</code></p>
              <div class="success-actions">
                <BaseButton variant="primary" icon="open_in_new" @click="goToTeam">
                  {{ t('teamShare.shareModal.viewTeam') }}
                </BaseButton>
                <BaseButton variant="ghost" @click="resetAndClose">
                  {{ t('common.close') }}
                </BaseButton>
              </div>
            </div>
          </template>

          <!-- 未登入：已存到這台裝置 -->
          <template v-else-if="localSavedTitle">
            <div class="success-content">
              <span translate="no" class="material-symbols-rounded success-icon" aria-hidden="true">check_circle</span>
              <p class="success-hint" role="status">{{ t('localTeams.savedHint', { title: localSavedTitle }) }}</p>
              <p class="success-hint">{{ t('localTeams.savedLoginHint') }}</p>
              <div class="success-actions">
                <BaseButton variant="primary" icon="folder_open" @click="goToMyTeams">
                  {{ t('localTeams.viewMyTeams') }}
                </BaseButton>
                <BaseButton variant="ghost" @click="resetAndClose">
                  {{ t('common.close') }}
                </BaseButton>
              </div>
            </div>
          </template>

          <!-- Form -->
          <template v-else>

            <div v-if="!hasTeam" class="no-team-warn">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">warning</span>
              {{ t('teamShare.shareModal.noTeamWarning') }}
            </div>

            <form v-else class="share-form" @submit.prevent="onSubmit">
              <div v-if="!isLoggedIn" class="guest-note">
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">smartphone</span>
                <div>
                  <p>{{ t('localTeams.guestNote') }}</p>
                  <BaseButton size="sm" icon="login" @click="handleLogin">
                    {{ t('auth.loginWithGoogle') }}
                  </BaseButton>
                </div>
              </div>
              <div class="share-preview">
                <span class="form-section-label">{{ t('teamShare.shareModal.previewLabel', { n: filledMembers.length }) }}</span>
                <ul class="share-preview-list">
                  <li v-for="(m, i) in filledMembers" :key="i">
                    <img :src="getPokemonImageUrl(m.pokemon)" alt="" />
                    <span>{{ localizedName(m.pokemon) }}</span>
                  </li>
                </ul>
                <p class="share-preview-note">{{ t('teamShare.shareModal.previewNote') }}</p>
              </div>
              <label class="form-label">
                <span>{{ t('teamShare.shareModal.teamTitle') }} *</span>
                <input v-model="title" type="text" maxlength="100" required />
              </label>

              <label class="form-label">
                <span>{{ t('teamShare.shareModal.teamDescription') }}</span>
                <textarea v-model="description" rows="3" maxlength="500"></textarea>
              </label>

              <label class="form-label">
                <span>{{ t('teamShare.shareModal.rentalCodeOptional') }}</span>
                <input v-model="rentalCode" type="text" maxlength="20" :placeholder="t('teamShare.shareModal.rentalCodePlaceholder')" />
              </label>

              <div class="form-label battle-format-block">
                <span>{{ t('teamShare.battleFormat.label') }}</span>
                <div class="battle-format-options">
                  <label class="bf-option">
                    <input v-model="battleFormat" type="radio" value="singles" />
                    <span>{{ t('teamShare.shareModal.battleFormatSingles') }}</span>
                  </label>
                  <label class="bf-option">
                    <input v-model="battleFormat" type="radio" value="doubles" />
                    <span>{{ t('teamShare.shareModal.battleFormatDoubles') }}</span>
                  </label>
                </div>
              </div>

              <template v-if="isLoggedIn">
                <label class="form-check">
                  <input v-model="isPublic" type="checkbox" aria-describedby="share-public-help" />
                  <span>{{ t('teamShare.shareModal.publicLabel') }}</span>
                </label>
                <p id="share-public-help" class="public-help">
                  {{ isPublic ? t('teamShare.shareModal.publicHelpOn') : t('teamShare.shareModal.publicHelpOff') }}
                  {{ t('teamShare.shareModal.ownerVisible') }}
                </p>
              </template>
              <label v-else-if="activeLocalTeam" class="form-check">
                <input v-model="overwriteLocal" type="checkbox" />
                <span>{{ t('localTeams.overwrite', { title: activeLocalTeam.title }) }}</span>
              </label>

              <p v-if="errorMsg" class="form-error">{{ errorMsg }}</p>

              <div class="modal-actions">
                <BaseButton variant="ghost" @click="resetAndClose">{{ t('common.close') }}</BaseButton>
                <BaseButton variant="primary" type="submit" :disabled="!canSubmit">
                  <span v-if="submitting" translate="no" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
                  {{ submitting ? t('common.loading') : isLoggedIn ? t('teamShare.shareModal.submit') : t('localTeams.saveSubmit') }}
                </BaseButton>
              </div>
            </form>
          </template>
        </div>
  </BaseModal>
</template>

<style scoped>
.modal-box { padding: 20px 24px 24px; }
.modal-header { display: flex; align-items: center; gap: 8px; margin-bottom: 20px; }
.modal-header h3 { flex: 1; font-size: var(--fs-lg); font-weight: 700; }
.modal-icon { font-size: 22px; color: var(--accent-text); }
.modal-close { background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; border-radius: var(--radius-xs); transition: background 0.15s; }
.modal-close:hover { background: var(--bg-glass); color: var(--text-primary); }

.no-team-warn { display: flex; align-items: center; gap: 8px; padding: 16px; background: rgba(251, 191, 36, 0.1); border: 1px solid rgba(251, 191, 36, 0.3); border-radius: var(--radius-sm); color: var(--warning); font-size: var(--fs-sm); }

.guest-note { display: flex; gap: 10px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-glass); font-size: var(--fs-sm); color: var(--text-secondary); }
.guest-note .material-symbols-rounded { font-size: 22px; color: var(--accent-text); flex-shrink: 0; }
.guest-note p { margin: 0 0 8px; line-height: 1.5; }
.login-prompt { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px 0; text-align: center; }
.login-prompt .material-symbols-rounded { font-size: 48px; color: var(--text-muted); }
.login-prompt p { color: var(--text-secondary); font-size: var(--fs-sm); }
.share-form { display: flex; flex-direction: column; gap: 14px; }
.form-label { display: flex; flex-direction: column; gap: 6px; font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); }
.form-label input, .form-label textarea { padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: var(--fs-sm); font-family: inherit; outline: none; transition: border-color 0.2s; }
.form-label input:focus, .form-label textarea:focus { border-color: var(--accent); }
.form-label textarea { resize: vertical; }

.battle-format-block .battle-format-options { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 6px; }
.bf-option { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-sm); color: var(--text-secondary); cursor: pointer; }
.bf-option input[type="radio"] { width: 16px; height: 16px; accent-color: var(--accent); }

.form-check { display: flex; align-items: center; gap: 8px; font-size: var(--fs-sm); color: var(--text-secondary); cursor: pointer; }
.form-check input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--accent); }

.form-error { padding: 10px 14px; background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.3); border-radius: var(--radius-sm); color: var(--danger); font-size: var(--fs-sm); }

.modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
.success-content { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 20px 0; text-align: center; }
.success-icon { font-size: 48px; color: var(--success); }
.success-content h3 { font-size: var(--fs-lg); font-weight: 700; }
.success-hint { margin: 0; color: var(--text-secondary); font-size: var(--fs-sm); }
.share-link-row { display: flex; gap: 8px; width: 100%; }
.share-link-input { flex: 1; min-width: 0; min-height: 44px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-primary); color: var(--text-primary); font: inherit; font-size: var(--fs-sm); }
.success-code-line { margin: 0; color: var(--text-secondary); font-size: var(--fs-sm); }
.success-code-line code { margin-left: 6px; font-weight: 700; color: var(--text-primary); }
.share-preview { display: flex; flex-direction: column; gap: 8px; }
.form-section-label { font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); }
.share-preview-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 0; padding: 0; list-style: none; }
.share-preview-list li { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 4px 6px; border: 1px solid var(--border); border-radius: var(--radius-sm); font-size: var(--fs-sm); }
.share-preview-list li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.share-preview-list img { width: 28px; height: 28px; object-fit: contain; flex-shrink: 0; }
.share-preview-note { margin: 0; font-size: var(--fs-xs); color: var(--text-secondary); }
.public-help { margin: -6px 0 0 26px; font-size: var(--fs-sm); line-height: 1.5; color: var(--text-secondary); }
.success-actions { display: flex; gap: 10px; margin-top: 8px; }
.spin { animation: spin 1s linear infinite; font-size: 18px; }
@keyframes spin { to { transform: rotate(360deg); } }

</style>
