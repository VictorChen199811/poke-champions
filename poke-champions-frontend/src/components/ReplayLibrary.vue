<script setup>
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { replayApi, replayError } from '../api/replayApi'
import { getPokemonImageUrl as sprite } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { copyText } from '../utils/clipboard'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import BasePager from './ui/BasePager.vue'
import ConfirmDialog from './ui/ConfirmDialog.vue'
import ReplayPlayer from './ReplayPlayer.vue'

const BattleSequence=defineAsyncComponent(()=>import('./BattleSequence.vue'))
const workshop=shallowRef(null)
const cursor=ref(0)
const incompatible=ref(false)
const restoring=ref(false)
async function start(playerData,index,stop,resume=false) {
  stop()
  cursor.value=index
  restoring.value=true
  try {
    const {openWorkshop}=await import('../utils/tacticBranches')
    if (player.value!==playerData) return
    workshop.value=openWorkshop(playerData.trace,resume?null:index)
  } catch {
    if (player.value===playerData) incompatible.value=true
  } finally { restoring.value=false }
}
const props = defineProps({uid:String,records:Array,visible:Boolean,filter:String})
const emit = defineEmits(['index'])
const { t,locale } = useI18n()
const { localePath } = useLocalePath()
const api = replayApi(props.uid)
const device = replayApi()
const rows = shallowRef([])
const candidates = shallowRef([])
const busy = ref(false)
const error = ref('')
const notice = ref('')
const syncing = ref(false)
const syncError = ref('')
const synced = ref('')
const modal = shallowRef(null)
const player = shallowRef(null)
const target = ref('')
const page = ref(0)
const filtered = computed(()=>props.filter?rows.value.filter(r=>r.battleId===props.filter):rows.value)
const pages = computed(()=>Math.ceil(filtered.value.length/8))
const matches = computed(()=>props.records.filter(b=>b.format==='doubles'))
const byId = computed(()=>new Map(matches.value.map(b=>[b.id,b])))
const date = n => new Date(n).toLocaleString(locale.value,{dateStyle:'short',timeStyle:'short'})
const matchName = b => date(b.playedAt)+' · '+[b.title,...b.opponents.slice(0,2).map(localizedName)].filter(Boolean).join(' / ')
const link = row => location.origin+localePath('/battle-log')+'#replay='+row.shareCode
const heading = ref(null)
function changePage(n) {
  page.value=n
  heading.value?.scrollIntoView({block:'start'})
}
async function reload() {
  if (syncing.value || busy.value || modal.value) return
  syncing.value=true
  try {
    const list = await api.list()
    rows.value=list
    emit('index',list)
    page.value=Math.max(0,Math.min(page.value,pages.value-1))
    if (player.value && !list.some(r=>r.id===player.value.id)) player.value=null
    synced.value=new Date().toLocaleTimeString(locale.value,{hour:'2-digit',minute:'2-digit'})
    syncError.value=''
    if (props.uid && props.visible) {
      const ids = new Set(list.map(r=>r.id))
      try { candidates.value=(await device.list()).filter(r=>!ids.has(r.id)) }
      catch { candidates.value=null }
    }
  } catch (e) {
    syncError.value=t(replayError(e,props.uid))
  } finally { syncing.value=false }
}
defineExpose({reload,syncing,synced,syncError})
watch(()=>[props.visible,props.filter],()=>{
  page.value=0
  player.value=modal.value=null
  notice.value=error.value=''
  if (props.visible) reload()
})
watch(player,()=>{
  workshop.value=null
  cursor.value=0
  incompatible.value=false
})
async function play(row) {
  error.value=notice.value=''
  busy.value=true
  try {
    const trace=await api.load(row.id)
    if (props.visible) player.value={...row,trace}
  } catch (e) { error.value=t(replayError(e,props.uid)) }
  finally { busy.value=false }
}
function ask(action,row) {
  error.value=notice.value=''
  target.value=byId.value.has(row.battleId)?row.battleId:''
  modal.value={action,row}
}
async function confirm() {
  if (busy.value || !modal.value) return
  const {action,row}=modal.value
  busy.value=true
  try {
    if (action==='upload') await api.create({...row,replay:await device.load(row.id)})
    else if (action==='link') await api.link(row,target.value || null)
    else if (action==='remove') await api.remove(row)
    else await api.share(row,action==='share')
    notice.value=t('replay.'+action+'Done')
    modal.value=null
  } catch (e) {
    error.value=t(replayError(e,props.uid))
    if ([404,409].includes(e.response?.status) || e.message==='conflict') modal.value=null
  } finally {
    busy.value=false
    await reload()
  }
}
async function copy(row) {
  notice.value=t(await copyText(link(row))?'replay.copied':'replay.manual')
}
</script>

<template>
  <section class="library" v-if="visible">
    <div ref="heading" class="line">
      <h2>{{ t('replay.library') }} <b>{{ filtered.length }}</b></h2>
      <BaseButton v-if="filter" :to="{path:localePath('/battle-log'),query:{view:'tactics'}}">{{ t('replay.all') }}</BaseButton>
    </div>
    <p>{{ filter && byId.has(filter)?matchName(byId.get(filter)):t('replay.note') }}</p>
    <div v-if="syncError" role="alert">{{ syncError }} <BaseButton @click="reload">{{ t('log.retry') }}</BaseButton></div>
    <p v-if="error && !modal" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="!candidates">{{ t('log.localError') }}</p>
    <details v-else-if="candidates.length" class="imports">
      <summary>{{ t('replay.imports',{n:candidates.length}) }}</summary>
      <div v-for="r in candidates" :key="r.id" class="line">
        <span>{{ r.title }} · {{ date(r.createdAt) }}</span>
        <BaseButton icon="cloud_upload" :disabled="busy || syncing" @click="ask('upload',r)">{{ t('replay.upload') }}</BaseButton>
      </div>
    </details>
    <p v-if="!synced && syncing">{{ t('common.loading') }}</p>
    <div v-else-if="!filtered.length && !syncError" class="blank">
      <span class="material-symbols-rounded" translate="no" aria-hidden="true">movie</span>
      <p>{{ t('replay.empty') }}</p>
      <BaseButton :to="localePath('/battle-advisor')+'?f=doubles'" variant="primary">{{ t('nav.battleAdvisor') }}</BaseButton>
    </div>
    <article v-for="row in filtered.slice(page*8,page*8+8)" :key="row.id" class="film">
      <div class="overview">
        <div>
          <small>{{ date(row.createdAt) }} · {{ t('replay.turns',{n:row.turns}) }}</small>
          <h3>{{ row.title }}</h3>
          <p v-if="row.battleId">{{ byId.has(row.battleId)?matchName(byId.get(row.battleId)):t('replay.missing') }}</p>
        </div>
        <div class="lineup">
          <template v-for="(p,i) in row.leads" :key="i">
            <b v-if="i===2" translate="no">{{ row.alive[0] }} <small>VS</small> {{ row.alive[1] }}</b>
            <img :src="sprite(p)" :alt="localizedName(p)" :title="localizedName(p)" loading="lazy">
          </template>
        </div>
      </div>
      <div class="tools">
        <BaseButton class="watch" icon="play_arrow" variant="primary" :disabled="busy" @click="play(row)">{{ t('replay.watch') }}</BaseButton>
        <BaseButton class="link-match" icon="link" :disabled="busy || syncing" @click="ask('link',row)">{{ t('replay.link') }}</BaseButton>
        <BaseButton v-if="uid" class="share" :icon="row.shareCode?'link_off':'share'" :disabled="busy || syncing"
          @click="ask(row.shareCode?'revoke':'share',row)">{{ t(row.shareCode?'replay.revoke':'replay.share') }}</BaseButton>
        <BaseButton class="remove" variant="ghost" icon="delete" :aria-label="t('replay.remove')" :disabled="busy || syncing" @click="ask('remove',row)">
          <span v-if="uid" class="remove-text">{{ t('replay.remove') }}</span>
        </BaseButton>
      </div>
      <div v-if="row.shareCode" class="tools">
        <input readonly :aria-label="t('replay.shared')" :value="link(row)" @focus="$event.target.select()">
        <BaseButton icon="content_copy" @click="copy(row)">{{ t('replay.copy') }}</BaseButton>
      </div>
    </article>
    <BasePager :page="page" :total-pages="pages" @change="changePage" />
    <BaseModal :open="!!player" :title="player?.title" :max-width="workshop?'1060px':'820px'" @close="player=null">
      <div v-if="workshop" class="workshop">
        <BattleSequence :reopened="workshop" :team="workshop.team" :rule="workshop.rule"
          :initial-roll="workshop.series[0].roll" @back="workshop=null" @saved="reload" />
      </div>
      <ReplayPlayer v-else-if="player" :trace="player.trace" :initial="cursor">
        <template #tools="{index,stop}">
          <div class="branching" v-if="player.trace.lab && !incompatible">
            <BaseButton class="branch-at" icon="account_tree" :disabled="restoring" @click="start(player,index,stop)">
              {{ t('branch.from',{n:index+1}) }}
            </BaseButton>
            <BaseButton v-if="player.trace.lab.fork>=0" class="resume" icon="compare_arrows" variant="primary"
              :disabled="restoring" @click="start(player,index,stop,true)">{{ t('branch.resume',{n:player.trace.lab.fork+1,line:player.trace.lab.line?'B':'A'}) }}</BaseButton>
          </div>
          <p v-else class="readonly">{{ t(incompatible?'branch.incompatible':'branch.legacy') }}</p>
        </template>
      </ReplayPlayer>
    </BaseModal>
    <ConfirmDialog :open="!!modal" :title="modal?t('replay.'+modal.action):''" :busy="busy" :error="error"
      :message="modal?t('replay.'+modal.action+'Hint',{title:modal.row.title}):''"
      :danger="modal?.action==='remove' || modal?.action==='revoke'"
      :confirm-label="modal?t('replay.'+modal.action):''"
      :confirm-disabled="modal?.action==='link' && target===(modal.row.battleId || '')"
      @cancel="modal=null; error=''" @confirm="confirm">
      <template v-if="modal?.action==='link'">
        <select v-model="target" class="choose-match" :aria-label="t('replay.link')">
          <option value="">{{ t('replay.none') }}</option>
          <option v-for="b in matches" :key="b.id" :value="b.id">{{ matchName(b) }}</option>
        </select>
        <p v-if="!matches.length">{{ t('replay.noMatches') }}</p>
      </template>
    </ConfirmDialog>
  </section>
</template>

<style scoped>
.workshop { height:min(74dvh,680px); flex:none; display:flex; flex-direction:column; min-width:0; }
.branching { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px; }
.branching .btn { flex:1 1 auto; min-height:44px; white-space:normal; }
.readonly { padding-bottom:6px; }

.replay-player { padding:clamp(10px,3vw,20px); }
.library { margin:20px auto; overflow-wrap:anywhere; }
.line,.tools,.overview,.lineup { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.line,.overview { justify-content:space-between; scroll-margin-top:88px; }
h2,h3 { margin:0; line-height:1.3; }
h2 { font-size:var(--fs-xl); }
h2 b { font:800 italic 24px var(--arena-numbers); color:var(--accent-text); }
h3 { font-size:var(--fs-lg); }
p,small { color:var(--text-secondary); font-size:var(--fs-sm); margin:5px 0; }
[role=alert] { color:var(--eff-weak); }
[role=status] { color:var(--eff-resist); }
.imports,.film,.blank { padding:14px; margin:12px 0; background:var(--arena-surface); border:1px solid var(--border); border-radius:12px; }
.imports { padding-block:4px; }
.imports .line { padding-block:6px; border-top:1px solid var(--border); }
summary { cursor:pointer; line-height:44px; color:var(--accent-text); font-weight:700; }
.blank { padding:28px 12px; text-align:center; }
.blank span { font-size:40px; }
.blank p { margin-bottom:16px; }
.film { border-left:4px solid var(--arena-track); }
.overview>div:first-child { flex:1 1 260px; }
.lineup { flex:0 1 332px; flex-wrap:nowrap; justify-content:center; background:var(--arena-dots),var(--arena-base); border-radius:8px; gap:2px; }
.lineup img { width:18%; aspect-ratio:1; object-fit:contain; }
.lineup b { font:800 italic clamp(18px,4vw,24px) var(--arena-numbers); white-space:nowrap; }
.lineup small { font-size:14px; }
.tools { border-top:1px solid var(--border-light); padding-top:10px; margin-top:10px; }
.remove-text { display:none; }
.tools .remove { margin-left:auto; color:var(--eff-weak); }
.tools .btn,.imports .btn { min-height:44px; }
.choose-match,input { border:1px solid var(--border); border-radius:8px; padding:8px; font-size:16px; color:var(--text-primary); background:var(--arena-base); min-height:44px; width:100%; min-width:0; }
.tools input { flex:1; }
@media(max-width:660px) {
  .film { padding:10px; }
  .remove-text { display:inline; }
  .lineup { flex:auto; width:100%; }
  .tools .btn:not(.remove) { flex:1 1 auto; white-space:normal; padding-inline:8px; }
  .tools { gap:5px; }
  .tools:has(.watch) { display:grid; grid-template-columns:1fr 1fr 44px; }
  .tools:has(.share) { grid-template-columns:1fr 1fr; }
  .tools .remove { margin-left:0; }
  .tools:has(.share) .remove { border:1px solid var(--border); }
}
</style>
