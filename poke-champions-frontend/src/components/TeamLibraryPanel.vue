<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuth } from '../composables/useAuth'
import { useLocalePath } from '../composables/useLocalePath'
import { useTeamLibrary } from '../composables/useTeamLibrary'
import { MAX_COMPARE } from '../utils/teamLibrary'
import TeamLibraryActions from './TeamLibraryActions.vue'
import TeamFolders from './TeamFolders.vue'
import TeamComparison from './TeamComparison.vue'
import ConfirmDialog from './ui/ConfirmDialog.vue'

const props = defineProps({
  group:{ type:String, default:'' },
  team:{ type:Object, default:null },
  unavailable:{ type:Array, default:() => [] },
})
const emit = defineEmits(['group','reload'])
const { localePath } = useLocalePath()
const { t, locale } = useI18n()
const { user, signInWithGoogle } = useAuth()
const { folders, saved, compare, uid, ready, locked, busy, error, localError, refresh, syncedAt, codesFor,
  preview, importLocal, favorite } = useTeamLibrary()
const dialog = ref('')
const code = ref('')
const signingIn = ref(false)
const loginError = ref(false)
const confirm = shallowRef(null)
const account = computed(() => user.value?.email || user.value?.displayName || uid.value)
const time = computed(() => new Date(syncedAt.value).toLocaleTimeString(locale.value, { hour:'2-digit',minute:'2-digit' }))
watch(uid, () => {
  dialog.value = ''
  loginError.value = false
  confirm.value = null
}, { flush:'sync' })
watch(preview, () => { confirm.value = null })

async function sync() {
  const before = codesFor(props.group).join(',')
  await refresh()
  if (props.group && ready.value && before === codesFor(props.group).join(',')) emit('reload')
}
async function login() {
  signingIn.value = true
  loginError.value = false
  try { await signInWithGoogle() } catch { loginError.value = true }
  finally { signingIn.value = false }
}
function assign(value = '') {
  code.value = value
  dialog.value = 'folders'
}
function openCompare() {
  dialog.value = 'compare'
}
async function merge() {
  const plan = confirm.value
  confirm.value = null
  await importLocal(plan)
}
defineExpose({ assign, openCompare })
</script>

<template>
  <div v-if="team" class="detail-library">
    <TeamLibraryActions :team="team" @assign="assign" @compare="openCompare" />
    <div class="detail-links">
      <router-link :to="{ path:localePath('/teams'),query:{saved:'all'} }">{{ t('library.mine') }} ({{ saved.size }})</router-link>
      <button type="button" class="show-compare" @click="openCompare">{{ t('library.comparison') }} ({{ compare.length }})</button>
    </div>
  </div>
  <div v-else class="library-bar">
    <button type="button" class="browse" :aria-pressed="!group" @click="emit('group','')">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">explore</span>{{ t('library.browse') }}
    </button>
    <button type="button" class="saved-tab" :aria-pressed="!!group" @click="emit('group','all')">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">bookmarks</span>{{ t('library.mine') }}
      <b>{{ saved.size }}</b>
    </button>
    <button type="button" class="show-compare" :class="{ filled:compare.length }" @click="openCompare">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">compare_arrows</span>
      {{ t('library.compare') }} <b>{{ compare.length }}/{{ MAX_COMPARE }}</b>
    </button>
  </div>
  <div v-if="group" class="shelf">
    <div class="folder-tools">
      <select :value="group" :aria-label="t('library.file')" @change="emit('group',$event.target.value)">
        <option value="all">{{ t('library.all') }} ({{ saved.size }})</option>
        <option value="none">{{ t('library.none') }} ({{ codesFor('none').length }})</option>
        <option v-for="f in folders" :key="f.id" :value="f.id">{{ f.name }} ({{ codesFor(f.id).length }})</option>
      </select>
      <button type="button" class="manage" :disabled="locked" @click="assign()">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">create_new_folder</span>{{ t('library.manage') }}
      </button>
    </div>
    <div class="sync">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ uid ? 'cloud_done' : 'devices' }}</span>
      <div>
        <strong>{{ t(busy || (!ready && !error && !localError) ? 'log.syncing' : uid ? 'library.cloud' : 'library.local') }}</strong>
        <small v-if="uid">{{ account }} <span v-if="syncedAt"> · {{ t('log.lastSync',{time}) }}</span></small>
        <small v-else>{{ t('library.loginHint') }}</small>
      </div>
      <button v-if="uid" type="button" class="refresh-library" :disabled="busy" @click="sync">{{ t('log.sync') }}</button>
      <button v-else type="button" :disabled="signingIn || !ready" @click="login">{{ t('log.login') }}</button>
    </div>
    <button v-if="preview" class="merge" type="button" :disabled="locked" @click="confirm=preview">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">cloud_upload</span>{{ t('library.merge',preview.counts) }}
    </button>
    <details v-if="unavailable.length">
      <summary>{{ t('library.unavailable',{ n:unavailable.length }) }}</summary>
      <div v-for="id in unavailable" :key="id">{{ id }}
        <button type="button" :disabled="locked" @click="favorite(id)">{{ t('common.remove') }}</button>
      </div>
    </details>
  </div>
  <div v-if="error || loginError || localError" role="alert" class="library-error">
    {{ t(error || (loginError ? 'log.loginError' : 'planner.error')) }}
    <button v-if="uid" type="button" :disabled="busy" @click="sync">{{ t('log.sync') }}</button>
  </div>
  <TeamFolders v-if="dialog==='folders'" :code="code" @close="dialog=''" />
  <TeamComparison v-if="dialog==='compare'" @close="dialog=''" />
  <ConfirmDialog :open="!!confirm" :title="t('plannerSync.import')" :message="t('library.confirm',{account})"
    :confirm-label="t('plannerSync.import')" :busy="busy" @confirm="merge" @cancel="confirm=null" />
</template>

<style scoped>
.library-bar,.folder-tools,.sync,.detail-links { display:flex; align-items:center; gap:8px }
.library-bar {
  position:sticky; top:calc(65px + env(safe-area-inset-top,0px)); z-index:9;
  background:var(--bg-primary); padding:5px 0; margin:0 0 10px; border-bottom:1px solid var(--border);
}
button,a,select {
  display:inline-flex; align-items:center; justify-content:center; gap:6px; border:0; min-height:44px;
  color:var(--accent-text); background:none; font:inherit; font-size:var(--fs-sm); font-weight:700;
  padding:4px 10px; border-radius:var(--radius-sm);
}
button:hover,a:hover { background:var(--accent-soft) }
button:disabled { opacity:.55 }
.material-symbols-rounded { font-size:20px }
.library-bar button { color:var(--text-secondary); white-space:nowrap }
.library-bar [aria-pressed=true] { color:var(--text-primary); box-shadow:inset 0 -3px var(--arena-track); border-radius:0 }
.library-bar b { font:italic 800 19px var(--arena-numbers) }
.show-compare { margin-left:auto; background:var(--arena-surface); border:1px solid var(--border) }
.show-compare.filled { color:white; background:var(--accent-strong) }
.shelf { background:var(--arena-surface); border:1px solid var(--border); border-radius:var(--radius); margin-bottom:12px; padding:12px }
.folder-tools select { flex:1; min-width:0; color:var(--text-primary); border:1px solid var(--border); background:var(--arena-base); font-size:16px; text-overflow:ellipsis }
.sync { padding-top:8px; margin-top:10px; border-top:1px solid var(--border); font-size:var(--fs-sm) }
.sync div { flex:1; min-width:0; overflow-wrap:anywhere }
.sync small { display:block; color:var(--text-secondary); font-size:12px }
.sync button { max-width:42% }
.merge { width:100%; margin-top:10px; background:var(--accent-soft) }
details,.library-error { font-size:var(--fs-sm); color:var(--warning); padding:8px 0 }
summary { cursor:pointer; min-height:44px; padding-block:10px }
.detail-library { margin:8px 0 16px; border-bottom:1px solid var(--border) }
.detail-links { flex-wrap:wrap; padding-bottom:6px }
@media(max-width:768px) {
  .library-bar { top:calc(57px + env(safe-area-inset-top,0px)); gap:4px }
  button,a { padding:4px 7px; font-size:13px; gap:4px }
  .library-bar b { font-size:17px }
  .material-symbols-rounded { font-size:18px }
}
@media(max-width:460px) {
  .library-bar button { flex:1; padding-inline:3px }
  .browse .material-symbols-rounded,.manage .material-symbols-rounded { display:none }
}
@media(max-width:380px) {
  .library-bar .material-symbols-rounded { display:none }
  .library-bar button { font-size:12px }
  .library-bar b { font-size:15px }
}
</style>
