<script setup>
import { ref, computed } from 'vue'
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

const { t } = useI18n()
const router = useRouter()
const { localePath } = useLocalePath()
const { teamMembers, refreshMemberData } = useTeamStore()
const { isLoggedIn, signInWithGoogle } = useAuth()

const props = defineProps({ visible: Boolean })
const emit = defineEmits(['close'])

const rentalCode = ref('')
const title = ref('')
const description = ref('')
const isPublic = ref(true)
const battleFormat = ref('singles')
const submitting = ref(false)
const errorMsg = ref('')
const successCode = ref('')
const linkCopied = ref(false)

/** 分享成功後的完整網址（含語系），可以直接貼給別人 */
const shareUrl = computed(() =>
  successCode.value ? `${window.location.origin}${localePath(`/teams/${successCode.value}`)}` : '',
)

async function copyShareUrl() {
  linkCopied.value = await copyText(shareUrl.value)
  if (linkCopied.value) setTimeout(() => { linkCopied.value = false }, 2500)
}

const filledMembers = computed(() => teamMembers.filter(m => m.pokemon))
const hasTeam = computed(() => filledMembers.value.length > 0)

const canSubmit = computed(() =>
  title.value.trim() &&
  hasTeam.value &&
  isLoggedIn.value &&
  !submitting.value
)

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
  submitting.value = true
  errorMsg.value = ''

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
    successCode.value = data.shareCode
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
  battleFormat.value = 'singles'
  errorMsg.value = ''
  successCode.value = ''
  linkCopied.value = false
  emit('close')
}
</script>

<template>
  <BaseModal
    :open="visible"
    :title="successCode ? t('teamShare.shareModal.successTitle') : t('teamShare.shareModal.title')"
    :persistent="submitting"
    max-width="520px"
    @close="resetAndClose"
  >
        <div class="modal-box">
          <!-- Success -->
          <template v-if="successCode">
            <div class="success-content">
              <span class="material-symbols-rounded success-icon" aria-hidden="true">check_circle</span>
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
                <button type="button" class="btn-copy-link" @click="copyShareUrl">
                  <span class="material-symbols-rounded" aria-hidden="true">{{ linkCopied ? 'check' : 'content_copy' }}</span>
                  {{ linkCopied ? t('teamShare.shareModal.linkCopied') : t('teamShare.shareModal.copyLink') }}
                </button>
              </div>
              <p class="sr-only" aria-live="polite">{{ linkCopied ? t('teamShare.shareModal.linkCopied') : '' }}</p>
              <p class="success-code-line">{{ t('teamShare.shareModal.shareCodeLabel') }}<code>{{ successCode }}</code></p>
              <div class="success-actions">
                <button type="button" class="btn-go-team" @click="goToTeam">
                  <span class="material-symbols-rounded" aria-hidden="true">open_in_new</span>
                  {{ t('teamShare.shareModal.viewTeam') }}
                </button>
                <button type="button" class="btn-done" @click="resetAndClose">
                  {{ t('common.close') }}
                </button>
              </div>
            </div>
          </template>

          <!-- Form -->
          <template v-else>

            <div v-if="!hasTeam" class="no-team-warn">
              <span class="material-symbols-rounded" aria-hidden="true">warning</span>
              {{ t('teamShare.shareModal.noTeamWarning') }}
            </div>

            <div v-else-if="!isLoggedIn" class="login-prompt">
              <span class="material-symbols-rounded" aria-hidden="true">account_circle</span>
              <p>{{ t('teamShare.shareModal.loginRequired') }}</p>
              <button type="button" class="btn-login" @click="handleLogin">
                <span class="material-symbols-rounded" aria-hidden="true">login</span>
                {{ t('auth.loginWithGoogle') }}
              </button>
            </div>

            <form v-else class="share-form" @submit.prevent="onSubmit">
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

              <label class="form-check">
                <input v-model="isPublic" type="checkbox" aria-describedby="share-public-help" />
                <span>{{ t('teamShare.shareModal.publicLabel') }}</span>
              </label>
              <p id="share-public-help" class="public-help">
                {{ isPublic ? t('teamShare.shareModal.publicHelpOn') : t('teamShare.shareModal.publicHelpOff') }}
                {{ t('teamShare.shareModal.ownerVisible') }}
              </p>

              <p v-if="errorMsg" class="form-error">{{ errorMsg }}</p>

              <div class="modal-actions">
                <button type="button" class="btn-cancel" @click="resetAndClose">{{ t('common.close') }}</button>
                <button type="submit" class="btn-submit" :disabled="!canSubmit">
                  <span v-if="submitting" class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
                  {{ submitting ? t('common.loading') : t('teamShare.shareModal.submit') }}
                </button>
              </div>
            </form>
          </template>
        </div>
  </BaseModal>
</template>

<style scoped>
.modal-box { padding: 20px 24px 24px; }
.modal-header { display: flex; align-items: center; gap: 8px; margin-bottom: 20px; }
.modal-header h3 { flex: 1; font-size: 1.1rem; font-weight: 700; }
.modal-icon { font-size: 22px; color: var(--accent-text); }
.modal-close { background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; border-radius: 6px; transition: background 0.15s; }
.modal-close:hover { background: var(--bg-glass); color: var(--text-primary); }

.no-team-warn { display: flex; align-items: center; gap: 8px; padding: 16px; background: rgba(251, 191, 36, 0.1); border: 1px solid rgba(251, 191, 36, 0.3); border-radius: var(--radius-sm); color: var(--warning); font-size: 0.88rem; }

.login-prompt { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px 0; text-align: center; }
.login-prompt .material-symbols-rounded { font-size: 48px; color: var(--text-muted); }
.login-prompt p { color: var(--text-secondary); font-size: 0.9rem; }
.btn-login { display: flex; align-items: center; gap: 8px; padding: 10px 24px; background: var(--accent-strong); border: none; border-radius: var(--radius-sm); color: var(--on-accent); font-size: 0.9rem; font-weight: 600; font-family: inherit; cursor: pointer; }

.share-form { display: flex; flex-direction: column; gap: 14px; }
.form-label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); }
.form-label input, .form-label textarea { padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.9rem; font-family: inherit; outline: none; transition: border-color 0.2s; }
.form-label input:focus, .form-label textarea:focus { border-color: var(--accent); }
.form-label textarea { resize: vertical; }

.battle-format-block .battle-format-options { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 6px; }
.bf-option { display: inline-flex; align-items: center; gap: 6px; font-size: 0.88rem; color: var(--text-secondary); cursor: pointer; }
.bf-option input[type="radio"] { width: 16px; height: 16px; accent-color: var(--accent); }

.form-check { display: flex; align-items: center; gap: 8px; font-size: 0.88rem; color: var(--text-secondary); cursor: pointer; }
.form-check input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--accent); }

.form-error { padding: 10px 14px; background: rgba(248, 113, 113, 0.1); border: 1px solid rgba(248, 113, 113, 0.3); border-radius: var(--radius-sm); color: var(--danger); font-size: 0.85rem; }

.modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
.btn-cancel { padding: 10px 20px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 0.88rem; font-weight: 600; font-family: inherit; cursor: pointer; transition: all 0.2s; }
.btn-cancel:hover { background: var(--bg-elevated); color: var(--text-primary); }
.btn-submit { display: flex; align-items: center; gap: 6px; padding: 10px 24px; background: var(--accent-strong); border: none; border-radius: var(--radius-sm); color: var(--on-accent); font-size: 0.88rem; font-weight: 600; font-family: inherit; cursor: pointer; transition: opacity 0.2s; }
.btn-submit:disabled { opacity: 0.5; cursor: not-allowed; }

.success-content { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 20px 0; text-align: center; }
.success-icon { font-size: 48px; color: var(--success); }
.success-content h3 { font-size: 1.15rem; font-weight: 700; }
.success-hint { margin: 0; color: var(--text-secondary); font-size: 0.9rem; }
.share-link-row { display: flex; gap: 8px; width: 100%; }
.share-link-input { flex: 1; min-width: 0; min-height: 44px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-primary); color: var(--text-primary); font: inherit; font-size: 0.85rem; }
.btn-copy-link { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 16px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-primary); color: var(--text-primary); font: inherit; font-weight: 600; cursor: pointer; white-space: nowrap; }
.success-code-line { margin: 0; color: var(--text-secondary); font-size: 0.85rem; }
.success-code-line code { margin-left: 6px; font-weight: 700; color: var(--text-primary); }
.share-preview { display: flex; flex-direction: column; gap: 8px; }
.form-section-label { font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); }
.share-preview-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 0; padding: 0; list-style: none; }
.share-preview-list li { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 4px 6px; border: 1px solid var(--border); border-radius: var(--radius-sm); font-size: 0.8rem; }
.share-preview-list li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.share-preview-list img { width: 28px; height: 28px; object-fit: contain; flex-shrink: 0; }
.share-preview-note { margin: 0; font-size: 0.78rem; color: var(--text-secondary); }
.public-help { margin: -6px 0 0 26px; font-size: 0.8rem; line-height: 1.5; color: var(--text-secondary); }
.success-actions { display: flex; gap: 10px; margin-top: 8px; }
.btn-go-team { display: flex; align-items: center; gap: 6px; padding: 10px 20px; background: var(--accent-strong); border: none; border-radius: var(--radius-sm); color: var(--on-accent); font-size: 0.88rem; font-weight: 600; font-family: inherit; cursor: pointer; }
.btn-done { padding: 10px 20px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-secondary); font-size: 0.88rem; font-weight: 600; font-family: inherit; cursor: pointer; }

.spin { animation: spin 1s linear infinite; font-size: 18px; }
@keyframes spin { to { transform: rotate(360deg); } }

</style>
