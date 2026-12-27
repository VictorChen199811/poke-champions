<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTeamLibrary } from '../composables/useTeamLibrary'
import { MAX_FOLDERS } from '../utils/teamLibrary'
import BaseModal from './ui/BaseModal.vue'

const props = defineProps({ code:{ type:String, default:'' } })
const emit = defineEmits(['close'])
const { t } = useI18n()
const { book, saved, error, locked, folders, codesFor, assign, editFolder, removeFolder } = useTeamLibrary()
const editing = ref('')
const deleting = ref('')
const name = ref('')
const duplicate = computed(() => folders.value.some(f => f.id !== editing.value && f.name.toLowerCase() === name.value.trim().toLowerCase()))
const canAdd = computed(() => editing.value || folders.value.length < MAX_FOLDERS)
function reset() {
  editing.value = deleting.value = name.value = ''
}
watch(book, () => {
  reset()
  if (props.code && !saved.value.has(props.code)) emit('close')
})
async function submit() {
  if (!canAdd.value || !name.value.trim() || duplicate.value || locked.value) return
  if (await editFolder(editing.value,name.value,props.code) && props.code) emit('close')
}
async function select(id) {
  if (await assign(props.code,id)) emit('close')
}
</script>

<template>
  <BaseModal :open="true" :title="t(code ? 'library.move' : 'library.manage')" @close="emit('close')">
    <div class="folder-body">
      <form @submit.prevent="submit">
        <input v-model="name" maxlength="32" :placeholder="t('library.folderName')" :aria-label="t('library.folderName')">
        <button type="submit" class="primary" :disabled="locked || !name.trim() || duplicate || !canAdd">
          {{ t(editing ? 'library.rename' : code ? 'library.createMove' : 'library.create') }}
        </button>
        <button v-if="editing" type="button" @click="reset">{{ t('common.cancel') }}</button>
      </form>
      <p v-if="duplicate || !canAdd || error" role="alert">{{ t(duplicate ? 'library.duplicate' : !canAdd ? 'library.limit' : error) }}</p>
      <template v-if="code">
        <button v-for="f in [{ id:'', name:t('library.none') }, ...folders]" :key="f.id" type="button" class="folder-choice"
          :disabled="locked" :aria-pressed="f.id===saved.get(code)" @click="select(f.id)">
          {{ f.name }}<span v-if="f.id===saved.get(code)" translate="no" class="material-symbols-rounded">check</span>
        </button>
      </template>
      <template v-else>
        <div v-for="f in folders" :key="f.id" class="folder-row">
          <strong>{{ f.name }} ({{ codesFor(f.id).length }})</strong>
          <template v-if="deleting===f.id">
            <p>{{ t('library.keep') }}</p>
            <button type="button" @click="reset">{{ t('common.cancel') }}</button>
            <button type="button" class="delete-folder" :disabled="locked" @click="removeFolder(f.id)">{{ t('library.delete') }}</button>
          </template>
          <template v-else>
            <button type="button" @click="reset(); editing=f.id; name=f.name">{{ t('library.rename') }}</button>
            <button type="button" @click="reset(); deleting=f.id">{{ t('library.delete') }}</button>
          </template>
        </div>
      </template>
    </div>
  </BaseModal>
</template>

<style scoped>
.folder-body { padding:16px; font-size:var(--fs-sm) }
form,.folder-row,.folder-choice { display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:6px 0 }
form { margin-bottom:8px }
strong { flex:1; overflow-wrap:anywhere }
input { flex:1 1 130px; min-width:0; font-size:16px; background:var(--arena-base); color:var(--text-primary); border:1px solid var(--border); border-radius:8px; padding:10px; height:44px }
button { color:var(--accent-text); background:none; min-height:44px; border:none; padding:6px 10px; font:inherit; font-weight:700 }
button:disabled { opacity:.5 }
.primary,.delete-folder { background:var(--accent-strong); color:white; border-radius:8px }
.folder-row,.folder-choice { border-top:1px solid var(--border) }
.folder-choice { color:var(--text-primary); width:100%; justify-content:space-between; overflow-wrap:anywhere }
.folder-choice[aria-pressed=true], [role=alert] { color:var(--accent-text) }
p { flex-basis:100%; color:var(--text-secondary) }
</style>
