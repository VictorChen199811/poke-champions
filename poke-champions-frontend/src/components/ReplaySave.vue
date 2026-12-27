<script setup>
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuth } from '../composables/useAuth'
import { useLocalePath } from '../composables/useLocalePath'
import { newLocalId } from '../composables/useLocalTeams'
import { replayApi, replayError } from '../api/replayApi'

const props = defineProps({snapshot:Function,result:Object,turn:Number,line:String})
const emit=defineEmits(['saved'])
const { t } = useI18n()
const { user, loading } = useAuth()
const { localePath } = useLocalePath()
const title = ref('')
const open = ref(false)
const busy = ref(false)
const saved = ref(false)
const error = ref('')
let generation = 0
watch([()=>user.value?.uid,()=>props.result,()=>props.line],([uid],[last])=>{
  generation++
  if (uid!==last) title.value = ''
  open.value = saved.value = false
  error.value = ''
})
async function save() {
  if (busy.value || loading.value) return
  const uid = user.value?.uid
  const version = generation
  busy.value = true
  error.value = ''
  try {
    await replayApi(uid).create({
      id:newLocalId('r'),title:title.value.trim() || t('replay.default',{n:props.turn}),
      createdAt:Date.now(),replay:props.snapshot(),
    })
    if (version===generation) { saved.value = true; emit('saved') }
  } catch (e) {
    if (version===generation) error.value = t(replayError(e,uid))
  } finally { busy.value = false }
}
</script>

<template>
  <div class="replay-save">
    <div v-if="saved" role="status">
      {{ t(user?'replay.savedCloud':'replay.savedLocal') }}
      <router-link :to="{path:localePath('/battle-log'),query:{view:'tactics'}}" target="_blank" rel="noopener">{{ t('replay.library') }} ↗</router-link>
    </div>
    <button v-else-if="!open" class="save-toggle" :disabled="loading || busy" @click="open=true">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ user?'cloud_upload':'save' }}</span>
      {{ t('replay.save') }}
    </button>
    <form v-else @submit.prevent="save">
      <label>{{ t('replay.title') }}
        <input v-model="title" maxlength="80" :placeholder="t('replay.default',{n:turn})">
      </label>
      <p>{{ t(user?'replay.toCloud':'replay.toDevice',{n:turn}) }}</p>
      <p v-if="line">{{ t('branch.save',{line}) }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="row">
        <button type="button" :disabled="busy" @click="open=false">{{ t('common.cancel') }}</button>
        <button class="submit-save" type="submit" :disabled="busy">{{ t(busy?'common.loading':'replay.save') }}</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.replay-save { margin:6px 0; border-radius:8px; background:var(--accent-soft); }
.replay-save form,.replay-save [role=status] { padding:8px; font-size:var(--fs-sm); overflow-wrap:anywhere; }
.replay-save input { width:100%; min-height:44px; padding:6px; border:1px solid var(--border); border-radius:6px; background:var(--arena-surface); color:var(--text-primary); font-size:16px; }
.replay-save button,.replay-save a { color:var(--accent-text); background:none; font:inherit; font-weight:700; border:0; min-height:44px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.save-toggle { width:100%; justify-content:center; }
.row { display:flex; gap:12px; justify-content:flex-end; }
.row .submit-save { background:var(--accent-strong); color:white; border-radius:6px; padding:0 12px; }
.replay-save [role=alert] { color:var(--eff-weak); }
</style>
