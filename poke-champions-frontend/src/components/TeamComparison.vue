<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { teamShareApi } from '../api/teamShareApi'
import { useTeamLibrary } from '../composables/useTeamLibrary'
import { useTeamStore, STAT_KEYS } from '../composables/useTeamStore'
import { useSharedTeamImport } from '../composables/useSharedTeamImport'
import { useMegaEffectiveTypes } from '../composables/useMegaEffectiveTypes'
import { useLocalePath } from '../composables/useLocalePath'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { analyzeLineup, repeatedSpecies } from '../utils/teamComparison'
import BaseModal from './ui/BaseModal.vue'
import AsyncState from './ui/AsyncState.vue'

const emit = defineEmits(['close'])
const { t, te } = useI18n()
const { localePath } = useLocalePath()
const { teamMembers } = useTeamStore()
const { pendingImport, hasTeam, requestImport, confirmImport } = useSharedTeamImport()
const { compare, toggleCompare, clearCompare, locked, error } = useTeamLibrary()
const includeBuilder = ref(hasTeam.value && compare.value.length < 2)
const snapshots = shallowRef([])
const failed = ref(false)
const loading = ref(false)
const retry = ref(0)
watch([() => compare.value.join(','), retry], async (_, __, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  snapshots.value = []
  pendingImport.value = null
  failed.value = false
  loading.value = !!compare.value.length
  if (!loading.value) return
  try {
    const { data } = await teamShareApi.compare(compare.value)
    if (current) snapshots.value = data
  } catch {
    if (current) failed.value = true
  } finally {
    if (current) loading.value = false
  }
}, { immediate:true })

const lineups = computed(() => {
  const rows = compare.value.map(code => snapshots.value.find(t => t.shareCode === code) || { shareCode:code, missing:true })
  if (hasTeam.value && includeBuilder.value) rows.push({ builder:true, teamSnapshot:teamMembers, title:t('library.draft') })
  return rows.map(row => ({
    ...row, slots:Array.isArray(row.teamSnapshot) ? row.teamSnapshot.slice(0,6).filter(m => m?.pokemon) : [],
  }))
})
const { effectiveTypesOf, effectivePokemonOf } = useMegaEffectiveTypes(() => lineups.value.flatMap(r => r.slots))
const shared = computed(() => repeatedSpecies(lineups.value.map(r => r.slots)))
const rows = computed(() => lineups.value.map(row => {
  const members = row.slots.map(m => ({ ...m, types:effectiveTypesOf(m), display:effectivePokemonOf(m) }))
  return { ...row, members, ...analyzeLineup(members) }
}))
const columns = computed(() => ({ gridTemplateColumns:'repeat(' + rows.value.length + ', minmax(148px,1fr))' }))
const label = obj => localizedName(obj) || obj?.name || obj?.apiName || '—'
const moveNames = m => (m.moves || []).filter(Boolean).map(label).join(' · ')
function spread(m) {
  const points = STAT_KEYS.filter(k => m.statPoints?.[k] > 0)
    .map(k => t('pokemon.stats.' + k) + ' ' + m.statPoints[k])
  if (!points.length) return ''
  if (m.nature && te('pokemon.natures.' + m.nature)) points.unshift(t('pokemon.natures.' + m.nature))
  return points.join(' · ')
}
</script>

<template>
  <BaseModal :open="true" :title="t('library.comparison')" max-width="980px" @close="emit('close')">
    <div class="board">
      <div class="compare-controls">
        <label v-if="hasTeam"><input v-model="includeBuilder" type="checkbox"> {{ t('library.include') }}</label>
        <button v-if="compare.length" type="button" class="clear-compare" :disabled="locked" @click="clearCompare">{{ t('library.clear') }}</button>
      </div>
      <p v-if="error" role="alert">{{ t(error) }}</p>
      <AsyncState v-if="loading" compact />
      <AsyncState v-else-if="failed" compact state="error" :message="t('teamShare.listPage.loadError')">
        <button type="button" @click="retry++">{{ t('teamShare.listPage.retry') }}</button>
      </AsyncState>
      <template v-else>
        <p v-if="rows.filter(r=>!r.missing).length < 2">{{ t('library.need') }}</p>
        <p v-else>{{ t('library.explain') }}</p>
        <small v-if="rows.length > 2" class="pan">{{ t('library.pan') }}</small>
        <div v-if="rows.length" class="scroll" tabindex="0" :aria-label="t('library.comparison')">
          <div class="matrix" :style="columns">
            <header v-for="row in rows" :key="row.shareCode || 'draft'">
              <div class="identity">
                <strong>{{ row.title || t('library.gone') }}</strong>
                <button v-if="!row.builder" type="button" class="remove-compare" :aria-label="t('common.remove') + ' ' + (row.title || row.shareCode)"
                  :disabled="locked" @click="toggleCompare(row.shareCode)">
                  <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              </div>
              <small>{{ row.builder ? t('library.local') : row.missing ? row.shareCode : t('teamShare.battleFormat.' + row.battleFormat) }}</small>
              <div v-if="row.members.length" class="roster">
                <img v-for="(m,i) in row.members" :key="i" :class="{ same:shared.has(m.pokemon.apiName) }"
                  :src="getPokemonImageUrl(m.display)" :alt="label(m.display)" :title="label(m.display)">
              </div>
            </header>
            <section v-for="row in rows" :key="'tools'+row.shareCode">
              <template v-if="!row.missing">
                <router-link v-if="row.builder" :to="localePath('/team-builder')">{{ t('teamShare.listPage.goToTeamBuilder') }}</router-link>
                <button v-else type="button" class="use-team" :disabled="!row.members.length" @click="requestImport(row)">{{ t('library.use') }}</button>
              </template>
            </section>
            <section v-for="row in rows" :key="'style'+row.shareCode">
              <h3>{{ t('explore.tactic') }}</h3>
              {{ row.builder ? t('library.draftLabel') : row.tactics?.map(k => t('explore.types.' + k)).join(' · ') || '—' }}
            </section>
            <section v-for="row in rows" :key="'weak'+row.shareCode">
              <h3>{{ t('library.weak') }}</h3>
              <span v-for="[type,n] in row.weaknesses" :key="type" class="weak">{{ t('pokemon.types.' + type) }} ×{{ n }}</span>
              <span v-if="!row.weaknesses.length">{{ row.missing || row.incomplete ? '—' : t('library.noWeak') }}</span>
              <small v-if="row.incomplete">{{ t('library.incomplete') }}</small>
            </section>
            <section v-for="row in rows" :key="'attack'+row.shareCode">
              <h3>{{ t('library.attacks') }} <b v-if="!row.missing">{{ row.coverage.length }}</b></h3>
              {{ row.coverage.map(k => t('pokemon.types.' + k)).join(' · ') || '—' }}
            </section>
            <section v-for="row in rows" :key="'details'+row.shareCode">
              <h3>{{ t('library.members') }}</h3>
              <div v-for="(m,i) in row.members" :key="i" class="loadout">
                <strong :class="{ shared:shared.has(m.pokemon.apiName) }">{{ label(m.display) }}</strong>
                <small>{{ label(m.ability) }} · {{ label(m.heldItem) }}</small>
                <small>{{ moveNames(m) || '—' }}</small>
                <small v-if="spread(m)">{{ spread(m) }}</small>
              </div>
            </section>
          </div>
        </div>
      </template>
    </div>
    <template v-if="pendingImport" #footer>
      <div class="confirm-replace">
        <strong>{{ pendingImport.title }}</strong> · {{ t('teamShare.detailPage.importConfirmMsg') }}
        <div><button type="button" @click="pendingImport=null">{{ t('common.cancel') }}</button>
          <button type="button" class="use-team" @click="confirmImport">{{ t('teamShare.detailPage.importToBuilder') }}</button></div>
      </div>
    </template>
  </BaseModal>
</template>

<style scoped>
.board { font-size:var(--fs-sm); min-height:0; display:flex; flex-direction:column }
.compare-controls,.identity,label,.confirm-replace div { display:flex; align-items:center; gap:6px }
.compare-controls { flex-wrap:wrap; padding:4px 14px }
label { min-height:44px; cursor:pointer }
input { width:18px; height:18px; accent-color:var(--arena-track) }
.clear-compare,.remove-compare { margin-left:auto }
button,a { font:inherit; font-weight:700; background:none; border:0; color:var(--accent-text); display:inline-flex; justify-content:center; align-items:center; min-height:44px; padding:4px 8px }
button:disabled { opacity:.5 }
.remove-compare { min-width:40px; padding:0; color:var(--text-secondary) }
.use-team { background:var(--accent-strong); color:white; border-radius:var(--radius-sm); padding:6px 12px }
p { padding:0 14px 12px; color:var(--text-secondary) }
.pan { display:none }
.scroll { overflow:auto; overscroll-behavior:contain }
.matrix { display:grid; gap:1px; background:var(--border); min-width:100% }
header,section { padding:10px 12px; background:var(--arena-surface); overflow-wrap:anywhere }
header { border-top:3px solid var(--arena-track); background:var(--arena-dots),var(--arena-base); position:sticky; top:0; z-index:1; padding-top:3px }
.identity { min-height:44px }
.identity strong { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden }
.roster { display:grid; grid-template-columns:repeat(3,1fr); gap:2px; max-width:200px; margin:4px auto }
.roster img { width:100%; max-height:48px; aspect-ratio:1; object-fit:contain }
.same { border-bottom:2px solid var(--arena-track) }
.shared,h3 b { color:var(--accent-text) }
h3 { font-size:13px; margin:0 0 4px; color:var(--text-secondary) }
.weak { display:inline-block; margin:2px 5px 0 0; padding:2px 6px; color:var(--accent-text); background:var(--accent-soft); border-radius:4px; font-weight:700 }
small { color:var(--text-secondary); font-size:12px; display:block }
.loadout { padding:8px 0; border-top:1px solid var(--border) }
.confirm-replace { flex:1; font-size:var(--fs-sm); overflow-wrap:anywhere }
.confirm-replace div { justify-content:flex-end; margin-top:6px }
@media(max-width:640px) {
  header,section { padding-inline:8px }
  .board { font-size:13px }
  .pan { display:block; padding:0 14px 6px }
  .roster img { max-height:36px }
}
@media(max-height:600px) { header { position:static } }
</style>
