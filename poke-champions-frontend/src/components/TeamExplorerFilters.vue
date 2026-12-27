<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { isOpggMetaSource, rankedSourceLabel, rankedSourceUrl } from '../api/vgcMeta'
import { useBattlePreference } from '../composables/useBattlePreference'
import { useTeamStore } from '../composables/useTeamStore'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { useLocalePath } from '../composables/useLocalePath'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { normalizeSearchKeyword } from '../utils/searchNormalize'
import { metaSuggestions, tacticIcons } from '../utils/teamExplorer'
import BaseModal from './ui/BaseModal.vue'
import PokemonPicker from './ui/PokemonPicker.vue'

const props = defineProps({
  format: { type:String, required:true },
  filters: { type:Object, required:true },
})
const emit = defineEmits(['change'])
const { t } = useI18n()
const { localePath } = useLocalePath()
const { teamMembers } = useTeamStore()
const { mode } = useBattlePreference()
const { fetchSnapshot } = useVgcMetaCached()
const formats = { all:'apps', singles:'person', doubles:'group' }
const draft = ref(props.filters.q)
const dialog = ref('')
const tacticText = ref('')
const source = ref('meta')
const roster = shallowRef([])
const rosterError = ref(false)
const snapshot = shallowRef(null)
const loadingMeta = ref(false)
const ranked = isOpggMetaSource()
const battleMode = computed(() => props.format === 'all' ? (ranked ? mode.value : 'double')
  : props.format === 'singles' ? 'single' : 'double')
const selected = computed(() => props.filters.pokemon.split(',').filter(Boolean))
const active = computed(() => props.filters.tactic || selected.value.length || draft.value || props.format !== 'all')
const suggestions = computed(() => metaSuggestions(snapshot.value, roster.value, ranked))
const builder = computed(() => teamMembers.filter(m => m.pokemon).map(m => ({ mon:m.pokemon })))
const lineup = computed(() => source.value === 'meta' ? suggestions.value : builder.value)
const tactics = computed(() => Object.keys(tacticIcons).filter(key => {
  const words = [key, t('explore.types.' + key), t('explore.cues.' + key)]
  return normalizeSearchKeyword(words.join(' ')).includes(normalizeSearchKeyword(tacticText.value))
}))

async function loadRoster() {
  rosterError.value = false
  try {
    const { data } = await pokemonRosterApi.getPokemonList()
    roster.value = data.filter(p => !p.mega && !p.isMega)
    rosterError.value = !roster.value.length
  } catch { rosterError.value = true }
}
onMounted(loadRoster)
watch(battleMode, async (battleMode, _, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  snapshot.value = null
  if (!ranked && battleMode === 'single') {
    loadingMeta.value = false
    return
  }
  loadingMeta.value = true
  try {
    const data = await fetchSnapshot(ranked ? { battleMode } : { format:import.meta.env.VITE_VGC_META_FORMAT || 'M-D' })
    if (active) snapshot.value = data
  } catch {
    // Rankings are optional. Public search and the builder remain available.
  } finally {
    if (active) loadingMeta.value = false
  }
}, { immediate:true })

let timer
watch(() => props.filters.q, q => {
  clearTimeout(timer)
  if (draft.value.trim() !== q) draft.value = q
})
onBeforeUnmount(() => clearTimeout(timer))
function submit(next = {}) {
  clearTimeout(timer)
  emit('change', { q:draft.value.trim(), ...next })
}
function schedule() {
  clearTimeout(timer)
  timer = setTimeout(() => submit(), 350)
}
function reset() {
  draft.value = ''
  submit({ pokemon:'', tactic:'', format:'all' })
}
function choose(name) {
  const names = selected.value
  if (names.includes(name)) submit({ pokemon:names.filter(n => n !== name).join(',') })
  else if (names.length < 6) submit({ pokemon:[...names,name].join(',') })
  dialog.value = ''
}
function label(name) {
  return localizedName(roster.value.find(p => p.apiName === name)) ||
    localizedName(builder.value.find(row => row.mon.apiName === name)?.mon) || name
}
function selectTactic(key) {
  submit({ tactic:key })
  dialog.value = ''
}
</script>

<template>
  <section class="explorer" role="search" :aria-label="t('teamShare.listPage.title')">
    <div class="controls">
      <div class="format-bar" role="group" :aria-label="t('teamShare.battleFormat.label')">
        <button v-for="(icon,key) in formats" :key="key" type="button" :aria-pressed="format === key" @click="submit({ format:key })">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ icon }}</span>
          {{ key === 'all' ? t('teamShare.listPage.all') : t('teamShare.battleFormat.' + key) }}
        </button>
      </div>
      <form class="title-search" @submit.prevent="submit()">
        <button type="submit" :aria-label="t('explore.title')"><span translate="no" class="material-symbols-rounded">search</span></button>
        <input v-model="draft" type="search" maxlength="100" :placeholder="t('explore.title')" :aria-label="t('explore.title')"
          @input="!$event.isComposing && schedule()" @compositionend="schedule">
        <button v-if="active" class="reset" type="button" :aria-label="t('explore.reset')" :title="t('explore.reset')" @click="reset">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">filter_alt_off</span>
          <span>{{ t('explore.reset') }}</span>
        </button>
      </form>
      <button class="pick" type="button" :disabled="!roster.length || selected.length >= 6" @click="dialog='pokemon'">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">add_circle</span>{{ t('explore.pokemon') }}
      </button>
      <button class="pick" type="button" :class="{ chosen:filters.tactic }" @click="tacticText=''; dialog='tactic'">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ tacticIcons[filters.tactic] || 'tune' }}</span>
        {{ filters.tactic ? t('explore.types.' + filters.tactic) : t('explore.tactic') }}
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">expand_more</span>
      </button>
    </div>
    <div v-if="selected.length || filters.tactic" class="applied">
      <span v-if="selected.length > 1">{{ t('explore.together') }}</span>
      <button v-for="name in selected" :key="name" type="button" :aria-label="t('explore.remove', { name:label(name) })" @click="choose(name)">
        {{ label(name) }}<span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
      </button>
      <button v-if="filters.tactic" type="button" :aria-label="t('explore.clearTactic')" @click="selectTactic('')">
        {{ t('explore.types.' + filters.tactic) }}<span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
      </button>
    </div>
    <div class="scout">
      <div class="tabs">
        <button type="button" v-for="key in ['meta','builder']" :key="key" :aria-pressed="source === key" @click="source=key">
          {{ key === 'meta' ? t('explore.' + (ranked ? battleMode : 'bring')) : t('explore.builder') }}
        </button>
      </div>
      <div v-if="lineup.length" class="lineup">
        <button v-for="{ mon, value } in lineup" :key="mon.apiName" type="button" :title="localizedName(mon)"
          :aria-label="localizedName(mon)" :aria-pressed="selected.includes(mon.apiName)"
          :disabled="selected.length >= 6 && !selected.includes(mon.apiName)" @click="choose(mon.apiName)">
          <img :src="getPokemonImageUrl(mon)" alt="">
          <small v-if="value">{{ ranked ? '#' + value : (value * 100).toFixed(1) + '%' }}</small>
          <span class="mon-name">{{ localizedName(mon) }}</span>
        </button>
      </div>
      <p v-else-if="source === 'builder'">{{ t('explore.noMembers') }}</p>
      <p v-else>{{ t(loadingMeta || (!rosterError && !roster.length) ? 'common.loading' : 'explore.noMeta') }}</p>
      <div v-if="source === 'meta'" class="links">
        <a v-if="suggestions.length" :href="ranked ? rankedSourceUrl(snapshot) : 'https://play.limitlesstcg.com/'" target="_blank" rel="noopener noreferrer">
          {{ ranked ? rankedSourceLabel(snapshot) : 'Limitless' }}
        </a>
        <router-link v-if="ranked || battleMode === 'double'" :to="{path:localePath('/meta'),query:{mode:battleMode}}">
          {{ t('explore.meta') }}<span translate="no" class="material-symbols-rounded" aria-hidden="true">east</span>
        </router-link>
      </div>
    </div>
    <p v-if="rosterError" role="alert">{{ t('explore.rosterError') }} <button type="button" @click="loadRoster">{{ t('teamShare.listPage.retry') }}</button></p>
    <PokemonPicker :open="dialog==='pokemon'" :pokemon="roster" :hint="t('explore.hint')"
      :disabled-reason="p => selected.includes(p.apiName) ? t('explore.selected') : ''"
      @select="choose($event.apiName)" @close="dialog=''" />
    <BaseModal :open="dialog==='tactic'" :title="t('explore.tactic')" max-width="600px" @close="dialog=''">
      <div class="chooser">
        <input v-model="tacticText" type="search" :placeholder="t('explore.findTactic')" :aria-label="t('explore.findTactic')">
        <p>{{ t('explore.auto') }}</p>
        <div class="options">
          <button v-for="key in tactics" :key="key" type="button" :aria-pressed="filters.tactic===key" @click="selectTactic(key)">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ tacticIcons[key] }}</span>
            <span>{{ t('explore.types.' + key) }}<small>{{ t('explore.cues.' + key) }}</small></span>
          </button>
        </div>
        <p v-if="!tactics.length">{{ t('common.noResults') }}</p>
        <button v-if="filters.tactic" type="button" :aria-label="t('explore.clearTactic')" @click="selectTactic('')">{{ t('explore.clearTactic') }}</button>
      </div>
    </BaseModal>
  </section>
</template>

<style scoped>
.explorer {
  border: 1px solid var(--border); border-radius: var(--radius);
  background: var(--arena-surface); overflow: hidden; font-size: var(--fs-sm);
}
.controls { display:grid; grid-template-columns: auto minmax(155px,1fr) auto auto; gap:10px; padding:14px }
button, .links a, .title-search {
  display:inline-flex; align-items:center; justify-content:center; min-height:44px; gap:6px;
  font:inherit; font-weight:650; color:var(--text-primary); border:0; background:none;
}
button:disabled { opacity:.55; cursor:default }
button:focus-visible, a:focus-visible, .title-search:focus-within, .chooser input:focus-visible {
  outline:2px solid var(--accent-text); outline-offset:-2px;
}
.material-symbols-rounded { font-size:19px }
.format-bar { display:flex; background:var(--arena-base); padding:3px; border-radius:var(--radius-sm) }
.format-bar button, .pick { padding:0 15px; border-radius:var(--radius-sm) }
.format-bar button { flex:1; color:var(--text-secondary); white-space:nowrap }
.format-bar button[aria-pressed=true] { color:white; background:var(--accent-strong) }
.title-search, .pick, .chooser input {
  border:1px solid var(--border); background:var(--arena-base); border-radius:var(--radius-sm);
}
.title-search { gap:0 }
.title-search button { width:44px; color:var(--text-secondary); flex:none }
input { min-width:0; width:100%; border:0; color:var(--text-primary); padding:0 10px 0 0; background:transparent; font:inherit; font-size:16px }
.title-search input { height:44px; outline:none }
.pick.chosen, .pick .material-symbols-rounded:first-child, .links a:last-child, .chooser button, [role=alert] button { color:var(--accent-text) }
.applied { display:flex; flex-wrap:wrap; gap:4px 8px; padding:0 14px 10px; align-items:center; color:var(--text-secondary) }
.applied button { background:var(--accent-soft); border-radius:var(--radius-sm); padding:0 10px; overflow-wrap:anywhere }
.title-search .reset { width:auto; padding:0 10px; color:var(--accent-text); font-size:13px; white-space:nowrap }
@media(min-width:961px) and (max-width:1220px), (max-width:380px) {
  .reset span:last-child { display:none }
  .title-search .reset { width:44px }
}
.scout {
  display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:16px; padding:6px 16px;
  border-top:1px solid var(--border); background:var(--arena-dots),var(--arena-base);
}
.tabs, .links { display:flex; flex-direction:column; align-items:stretch }
.tabs button { justify-content:start; color:var(--text-secondary); border-left:3px solid transparent; padding:0 10px }
.tabs button[aria-pressed=true] { border-color:var(--arena-track); background:var(--accent-soft); color:var(--text-primary) }
.lineup { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:5px }
.lineup button {
  flex-direction:column; gap:0; min-width:0; position:relative; padding:3px 0 5px;
  border:1px solid transparent; border-radius:var(--radius-sm);
}
.lineup img { width:100%; max-width:56px; aspect-ratio:1; object-fit:contain }
.lineup small { position:absolute; top:0; left:3px; font:italic 800 17px var(--arena-numbers); color:var(--text-secondary) }
.mon-name { font-size:12px; white-space:nowrap; max-width:100%; text-overflow:ellipsis; overflow:hidden }
.lineup button[aria-pressed=true], .options button[aria-pressed=true] { background:var(--accent-soft); border-color:var(--accent-text) }
.links a { justify-content:end; font-size:13px; gap:4px }
.links a:first-child:not(:last-child) { color:var(--text-secondary); text-decoration:underline }
.scout p,.chooser p,[role=alert] { color:var(--text-secondary); font-size:var(--fs-sm) }
[role=alert] { padding:0 14px }
.chooser { padding:14px }
.chooser input { padding:0 12px; min-height:44px }
.chooser p { margin:10px 0 }
.options { display:grid; grid-template-columns:1fr 1fr; gap:8px }
.options button { background:var(--arena-base); border:1px solid var(--border); border-radius:var(--radius-sm); padding:10px; text-align:start; justify-content:start; color:var(--text-primary); font-size:14px }
.options .material-symbols-rounded { color:var(--accent-text); font-size:23px; margin-right:4px }
.options small { display:block; font-size:12px; font-weight:500; color:var(--text-secondary); line-height:1.4 }
@media(hover:hover) {
  .lineup button:enabled:hover, .options button:hover, .pick:enabled:hover { border-color:var(--accent-text); background:var(--accent-soft) }
  .tabs button:hover { color:var(--accent-text) }
}
@media(max-width:960px) {
  .controls { grid-template-columns:1fr 1fr }
  .format-bar,.title-search { grid-column:span 2 }
  .scout { grid-template-columns:minmax(0,1fr); gap:3px; padding:6px 12px 0 }
  .tabs, .links { flex-direction:row; align-items:center; justify-content:space-between }
  .tabs button { flex:1; justify-content:center; border:0; border-bottom:3px solid transparent; padding:0 4px }
  .tabs button[aria-pressed=true] { border-color:var(--arena-track) }
  .links a:last-child { margin-left:auto; white-space:nowrap; flex:none }
  .links { gap:10px }
  .links a { font-size:12px; line-height:1.25 }
  .lineup small { position:static; font-size:16px }
  .scout p { padding:10px }
}
@media(max-width:640px) {
  .controls { padding:10px; gap:8px }
  .pick, .format-bar button { padding:0 5px; font-size:13px; gap:4px }
  .lineup { gap:2px }
  .lineup button { padding:0 0 3px }
  .tabs button { font-size:13px }
  .mon-name { display:none }
  .scout { padding-inline:7px }
  .applied { padding:0 10px 6px; font-size:13px }
}
@media(max-width:480px) {
  .options { grid-template-columns:1fr }
  .options button { min-height:56px }
}
@media(max-width:380px) {
  .format-bar .material-symbols-rounded, .pick .material-symbols-rounded:last-child { display:none }
  .lineup small { font-size:14px }
  .links .material-symbols-rounded { display:none }
}
</style>
