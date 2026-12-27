<script setup>
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { tally } from '../utils/checkupBattle'
import CheckupDuel from './CheckupDuel.vue'
import { useCheckupBattle } from '../composables/useCheckupBattle'
import BaseModal from './ui/BaseModal.vue'
import { useLocalePath } from '../composables/useLocalePath'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { isOpggMetaSource, normalizeBattleMode } from '../api/vgcMeta'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { checkTeam, checkupMeta } from '../utils/teamCheckup'

const SquadAnalysis = defineAsyncComponent(() => import('./SquadAnalysis.vue'))
const props = defineProps({
  opponent:Array, opponentTitle:String,
  members:{ type:Array, required:true },
  format:{ type:String, required:true },
  editable:Boolean,
})
const emit = defineEmits(['close','apply','import'])
const { t } = useI18n()
const { localePath } = useLocalePath()
const { fetchSnapshot } = useVgcMetaCached()
const ranked = isOpggMetaSource()
const mode = ref(normalizeBattleMode(props.format))
const roster = shallowRef([])
const snapshot = shallowRef(null)
const loading = ref(true)
const retry = ref(0)
const expanded = ref(false)
const selected = ref('')
const target = ref(null)
const pending = ref(null)
const cancelButton = ref(null)
const bringSet = ref(false)
const pane = ref(props.opponent?.length ? 'squad' : 'defense')
const squadOpened = ref(pane.value === 'squad')
function counter(id) {
  selectedFoe.value = id
  battleOn.value = true
  switchPane('partners')
}
const board = ref(null)
const typeName = type => t('pokemon.types.' + type)
const typeList = types => types.map(typeName).join(' · ')
const name = pokemon => localizedName(pokemon) || pokemon.apiName
const multiplier = n => n == null ? '?' : n + '×'
const metaLink = id => ({ path:localePath('/meta'), query:{ mode:mode.value, species:id } })
const examples = p => ({ path:localePath('/teams'), query:{ format:mode.value + 's', pokemon:p.apiName } })
function switchPane(next) {
  if (next === 'squad') {
    squadOpened.value = true
    battleOn.value = false
  }
  if (next === 'battle') battleOn.value = true
  if (next === 'defense') battleOn.value = false
  pane.value = next
  board.value?.scrollTo(0,0)
}

watch([mode, retry], async (_, __, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  loading.value = true
  snapshot.value = null
  pending.value = null
  const params = ranked ? { battleMode:mode.value } : { format:import.meta.env.VITE_VGC_META_FORMAT || 'M-D' }
  await Promise.allSettled([
    pokemonRosterApi.getPokemonList().then(res => { if (active) roster.value = res.data || [] }),
    ranked || mode.value === 'double'
      ? fetchSnapshot(params).then(data => { if (active) snapshot.value = data }) : null,
  ])
  if (active) loading.value = false
}, { immediate:true })

const meta = computed(() => checkupMeta(roster.value, snapshot.value))
const report = computed(() => checkTeam(props.members, meta.value))
const focus = computed(() => report.value.defense.find(r => r.type === selected.value) || report.value.defense[0])
const visible = computed(() => expanded.value ? report.value.defense :
  report.value.defense.filter((r,i) => i < 4 || r.type === focus.value.type))
const slot = computed(() => {
  if (target.value !== null) return target.value
  const free = [0,1,2,3,4,5].find(i => !props.members.some(m => m.slotIdx === i))
  if (free !== undefined) return free
  const values = focus.value.values
  return props.members[values.indexOf(Math.max(...values))]?.slotIdx ?? 0
})
const outgoing = computed(() => props.members.find(m => m.slotIdx === slot.value))
const battleOn = ref(false)
const { selectedFoe, rule, busy, foeEntry, foe, teamDuels, options } = useCheckupBattle({
  enabled:battleOn, report, roster, meta, focus, slot, mode, retry,
})
const active = ref(null)
const duel = computed(() => teamDuels.value.find(d => d && d.own.member.slotIdx === active.value) ||
  teamDuels.value.find(d => d?.attack) || teamDuels.value.find(Boolean))
const ready = computed(() => battleOn.value && !!foe.value?.fighter.moves.length)
function countText(metric, fraction = false) {
  if (!metric.total) return '—'
  return fraction ? metric.count + '/' + metric.total : metric.count
}
const summary = computed(() => tally(teamDuels.value))
function projected(candidate) {
  return tally([...teamDuels.value.filter(d => d?.own.member.slotIdx !== slot.value), candidate])
}

const unprotected = computed(() => report.value.defense.filter(r => r.weak && !r.safe).map(r => r.type))
const lostTargets = computed(() => {
  if (!outgoing.value) return 0
  const others = report.value.team.filter(m => m.slotIdx !== slot.value)
  return meta.value.leaders.filter(r => !report.value.gaps.includes(r) &&
    !others.some(m => [...m.attacks].some(type => r.multipliers[type] > 1))).length
})
const risks = computed(() => report.value.team.filter(m => m.defense?.[focus.value.type] > 1))
const switches = computed(() => report.value.team.filter(m => m.defense?.[focus.value.type] < 1))
const labels = list => list.map(m => name(m.display || m.pokemon)).join(' · ')
const displaySlot = i => {
  const m = props.members.find(m => m.slotIdx === i)
  return (i + 1) + ' · ' + (m ? name(m.display || m.pokemon) : t('checkup.empty'))
}

watch([slot,focus,pane,options], () => { pending.value = null })
function choose(option) {
  bringSet.value = false
  if (!outgoing.value && !option.duel) return apply(option)
  pending.value = option
  nextTick(() => cancelButton.value?.focus())
}
function apply(option) {
  emit('apply', { slot:slot.value, pokemon:option.pokemon, previous:outgoing.value?.pokemon.apiName,
    build:bringSet.value ? option.duel?.own.member : null })
}
</script>

<template>
  <BaseModal :open="true" :title="t('checkup.title')" max-width="940px" @close="emit('close')">
    <div class="checkup">
      <div class="scoreline">
        <div class="numbers" aria-live="polite">
          <strong>{{ report.shared }}</strong> {{ t('checkup.shared') }}
          <strong>{{ report.exposed }}</strong> {{ t('checkup.exposed') }}
        </div>
        <select v-if="ranked" v-model="mode" :aria-label="t('vgcMetaPage.modeLabel')">
          <option value="single">{{ t('vgcMetaPage.modeSingle') }}</option>
          <option value="double">{{ t('vgcMetaPage.modeDouble') }}</option>
        </select>
      </div>
      <div class="pane-nav">
        <button v-for="key in ['defense','battle','partners','squad']" :key="key" :aria-pressed="pane===key" :class="'tab-'+key" @click="switchPane(key)">
          {{ key==='squad' ? '6 VS 6' : key==='battle' ? t('duel.title') : t('checkup.' + key) }}
        </button>
      </div>
      <SquadAnalysis v-if="squadOpened" v-show="pane==='squad'" v-model:rule="rule" :members="members"
        :roster="roster" :meta="meta" :mode="mode" :loading="loading" :retry="retry"
        :opponent="opponent" :title="opponentTitle" :builder="editable || !!opponent?.length"
        @retry="retry++" @counter="counter" />
      <div v-if="pane!=='squad' && battleOn && foeEntry" class="duel-controls">
        <label>{{ t('duel.enemy') }}
          <select class="foe-choice" :value="foeEntry.id" @change="selectedFoe=$event.target.value">
            <option v-for="e in meta.leaders" :key="e.id" :value="e.id">
              {{ e.rank ? '#' + e.rank + ' ' : '' }}{{ name(e.pokemon) }}
            </option>
          </select>
        </label>
        <label>{{ t('duel.speed') }}
          <select v-model="rule" class="rule">
            <option v-for="key in ['normal','wind','room']" :key="key" :value="key">{{ t('duel.' + key) }}</option>
          </select>
        </label>
      </div>
      <div v-if="pane!=='squad'" ref="board" class="board" :class="'show-' + pane">
        <section v-if="battleOn" class="battle-panel">
          <p v-if="loading || busy" role="status">{{ t('duel.loading') }}</p>
          <p v-else-if="!foe">{{ t('checkup.offline') }}
            <button class="retry" @click="retry++">{{ t('teamShare.listPage.retry') }}</button>
          </p>
          <template v-else>
            <div v-if="summary.faster.total" class="tally">
              <span v-for="key in ['faster','ko','tank']" :key="key">{{ t('duel.' + key) }} <b>{{ countText(summary[key],true) }}</b></span>
            </div>
            <div class="lineup" :aria-label="t('duel.choose')">
              <button v-for="(m,i) in members" :key="m.slotIdx" class="fighter" :disabled="!teamDuels[i]"
                :aria-label="displaySlot(m.slotIdx)" :title="displaySlot(m.slotIdx)"
                :aria-pressed="duel?.own.member.slotIdx === m.slotIdx" @click="active=m.slotIdx">
                <img :src="getPokemonImageUrl(m.display || m.pokemon)" alt="">
                <b>{{ teamDuels[i]?.speed ?? '—' }}</b>
              </button>
            </div>
            <p v-if="!ready" class="danger">{{ t('duel.partial') }}</p>
            <CheckupDuel v-if="duel" :duel="duel" />
            <p v-else>{{ t('checkup.unknown') }}</p>
            <button class="primary jump" @click="switchPane('partners')">{{ t('checkup.partners') }}</button>
            <p class="fine">{{ t('duel.rules') }}</p>
            <router-link :to="metaLink(foeEntry.id)" class="meta">{{ t('nav.vgcMeta') }} ↗</router-link>
          </template>
        </section>
        <section v-else class="diagnosis">
          <h3>{{ t('checkup.defense') }}</h3>
          <p v-if="report.incomplete" class="danger">{{ t('checkup.unknown') }}</p>
          <p v-else-if="unprotected.length" class="warning">{{ t('checkup.priority') }} <b>{{ typeList(unprotected) }}</b></p>
          <p v-else>{{ t('checkup.covered') }}</p>
          <div class="grid" :style="{ '--size':members.length }">
            <div class="line faces">
              <span>{{ t('checkup.incoming') }}</span>
              <img v-for="m in members" :key="m.slotIdx" :src="getPokemonImageUrl(m.display || m.pokemon)"
                :alt="name(m.display || m.pokemon)" :title="displaySlot(m.slotIdx)">
            </div>
            <button v-for="r in visible" :key="r.type" class="line matchup" :aria-pressed="focus.type===r.type"
              @click="selected=r.type">
              <span :class="typeBadgeClasses(r.type)">{{ typeName(r.type) }}</span>
              <span v-for="(v,i) in r.values" :key="i" :class="{danger:v>1, safe:v<1, heavy:v>=4, immune:v===0}"
                :aria-label="displaySlot(members[i].slotIdx) + ' ' + multiplier(v)">{{ multiplier(v) }}</span>
            </button>
          </div>
          <button class="more" :aria-expanded="expanded" @click="expanded=!expanded">
            {{ t(expanded ? 'checkup.less' : 'checkup.all') }}
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ expanded ? 'expand_less' : 'expand_more' }}</span>
          </button>
          <div class="focus-info" aria-live="polite">
            <b>{{ t('checkup.against',{type:typeName(focus.type)}) }}</b>
            <p v-if="risks.length"><strong class="danger">{{ t('checkup.weak') }}</strong> {{ labels(risks) }}</p>
            <p><strong class="safe">{{ t('checkup.safe') }}</strong> {{ labels(switches) || t('checkup.none') }}</p>
            <p v-if="focus.threats.length">{{ t('checkup.stab') }}
              <router-link v-for="r in focus.threats.slice(0,3)" :key="r.id" :to="metaLink(r.id)">{{ name(r.pokemon) }}</router-link>
            </p>
            <button class="primary jump" @click="switchPane('partners')">{{ t('checkup.find',{type:typeName(focus.type)}) }}</button>
          </div>
          <h3 class="attack">{{ t('checkup.build') }}</h3>
          <p>{{ t('checkup.balance',{p:report.physical,s:report.special}) }}</p>
          <p v-if="report.unarmed">{{ t('checkup.noMove',{n:report.unarmed}) }}</p>
          <p v-for="group in report.duplicates" :key="group.key" class="danger">
            {{ t('checkup.' + group.kind) }} {{ labels(group.members) }}
          </p>
          <h3 class="attack">{{ t('checkup.attack') }}</h3>
          <template v-if="meta.leaders.length">
            <p>{{ t('checkup.gaps',{total:meta.leaders.length,n:report.gaps.length}) }}</p>
            <div class="targets">
              <router-link v-for="r in report.gaps.slice(0,6)" :key="r.id" :to="metaLink(r.id)" :title="name(r.pokemon)">
                <img :src="getPokemonImageUrl(r.pokemon)" :alt="name(r.pokemon)">
              </router-link>
            </div>
            <p v-if="report.options.length">{{ t('checkup.suggestMove') }}
              <b v-for="r in report.options.slice(0,3)" :key="r.type">{{ typeName(r.type) }} +{{ r.count }} </b>
            </p>
          </template>
          <p v-if="loading" role="status">{{ t('checkup.loading') }}</p>
          <p v-else-if="!meta.leaders.length">{{ t('checkup.offline') }}
            <button class="retry" @click="retry++">{{ t('teamShare.listPage.retry') }}</button>
          </p>
          <router-link v-else :to="metaLink()" class="meta">{{ t('nav.vgcMeta') }} ↗</router-link>
        </section>
        <section class="partners">
          <h3>{{ t('checkup.partners') }}</h3>
          <div class="filters">
            <label>{{ t('checkup.focus') }}
              <select :value="focus.type" @change="selected=$event.target.value">
                <option v-for="r in report.defense" :key="r.type" :value="r.type">{{ typeName(r.type) }}</option>
              </select>
            </label>
            <label>{{ t('checkup.slot') }}
              <select :value="slot" @change="target=Number($event.target.value)">
                <option v-for="i in 6" :key="i" :value="i-1">{{ displaySlot(i-1) }}</option>
              </select>
            </label>
          </div>
          <button v-if="!battleOn" class="enable-duel" @click="switchPane('battle')">
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">swords</span>
            {{ t('duel.enable') }}
          </button>
          <p v-if="battleOn && busy" role="status">{{ t('duel.loading') }}</p>
          <p v-else-if="ready">{{ t('duel.method',{name:name(foe.box.pokemon)}) }}</p>
          <p v-else-if="battleOn && meta.leaders.length">{{ t('duel.partial') }}
            <button class="retry" @click="retry++">{{ t('teamShare.listPage.retry') }}</button>
          </p>
          <p v-else>{{ t('checkup.method') }}</p>
          <p v-if="loading" role="status">{{ t('checkup.loading') }}</p>
          <p v-else-if="!meta.leaders.length">{{ t('checkup.offline') }}</p>
          <p v-if="lostTargets" class="danger">{{ t('checkup.lost',{n:lostTargets}) }}</p>
          <p v-if="report.incomplete" class="danger">{{ t('checkup.unknown') }}</p>
          <p v-else-if="!roster.length && !loading">{{ t('checkup.noRoster') }}
            <button class="retry" @click="retry++">{{ t('teamShare.listPage.retry') }}</button>
          </p>
          <p v-else-if="roster.length && !options.length">{{ t('checkup.noFit') }}</p>
          <article v-for="r in (busy ? [] : options)" :key="r.pokemon.apiName" class="candidate">
            <div class="headline">
              <img :src="getPokemonImageUrl(r.pokemon)" alt="">
              <div class="identity">
                <b>{{ name(r.pokemon) }}</b>
                <span v-for="type in r.types" :key="type" :class="typeBadgeClasses(type)">{{ typeName(type) }}</span>
              </div>
              <strong class="safe">{{ typeName(focus.type) }} {{ multiplier(r.mult) }}</strong>
            </div>
            <div class="delta">
              <span>{{ t('checkup.shared') }} <b>{{ report.shared }} → {{ r.shared }}</b></span>
              <span>{{ t('checkup.exposed') }} <b>{{ report.exposed }} → {{ r.exposed }}</b></span>
            </div>
            <p v-if="r.helped.length"><b class="safe">{{ t('checkup.help') }}</b> {{ typeList(r.helped) }}</p>
            <p v-if="r.cost.length"><b class="danger">{{ t('checkup.cost') }}</b> {{ typeList(r.cost) }}</p>
            <div v-if="r.duel" class="delta projected" :aria-label="t('duel.after')">
              <span v-for="key in ['faster','ko','tank']" :key="key">
                {{ t('duel.' + key) }} <b>{{ countText(summary[key]) }} → {{ countText(projected(r.duel)[key]) }}</b>
              </span>
            </div>
            <CheckupDuel v-if="r.duel" :duel="r.duel" compact />
            <p v-else-if="ready" class="fine">{{ t('duel.noSet') }}</p>
            <div class="actions">
              <router-link v-if="r.entry" :to="metaLink(r.entry.id)">{{ r.entry.rank ? '#' + r.entry.rank : t('nav.vgcMeta') }} ↗</router-link>
              <router-link :to="examples(r.pokemon)">{{ t('checkup.examples') }} ↗</router-link>
              <button v-if="editable" class="primary pick" @click="choose(r)">{{ t(outgoing ? 'checkup.replace' : 'checkup.add') }}</button>
            </div>
          </article>
          <p class="fine">{{ t(ready ? 'duel.rules' : 'checkup.note') }}</p>
          <button v-if="!editable && !opponent?.length" class="primary import" @click="emit('import')">{{ t('teamShare.detailPage.importToBuilder') }}</button>
        </section>
      </div>
    </div>
    <template v-if="pending" #footer>
      <div class="confirm" role="alert">
        <p v-if="outgoing">{{ t('checkup.confirm',{old:name(outgoing.pokemon),next:name(pending.pokemon)}) }}</p>
        <p v-else>{{ t('duel.add',{name:name(pending.pokemon),n:slot+1}) }}</p>
        <label v-if="pending.duel" class="bring-set">
          <input v-model="bringSet" type="checkbox"> {{ t('duel.apply') }}
        </label>
        <button ref="cancelButton" @click="pending=null">{{ t('common.cancel') }}</button>
        <button class="primary" @click="apply(pending)">{{ t(outgoing ? 'checkup.replace' : 'checkup.add') }}</button>
      </div>
    </template>
  </BaseModal>
</template>

<style scoped>
.checkup { display:flex; flex-direction:column; min-height:0; font-size:var(--fs-sm); }
.scoreline,.numbers,.headline,.actions,.delta,.more,.confirm { display:flex; align-items:center; gap:8px; }
.scoreline { justify-content:space-between; padding:10px 16px; border-bottom:3px solid var(--arena-track); background:var(--arena-dots),var(--arena-base); }
.numbers { line-height:1.2; font-weight:700; }
.numbers strong { font:italic 800 30px/1 var(--arena-numbers); color:var(--accent-text); }
.numbers strong + strong { margin-left:10px; }
.checkup select { color:var(--text-primary); background:var(--arena-surface); border:1px solid var(--border); border-radius:8px; padding:0 8px; font-size:16px; min-height:44px; min-width:0; }
.board { display:grid; grid-template-columns:1fr 1fr; overflow:auto; overscroll-behavior:contain; align-items:start; }
.board section { min-width:0; padding:16px; }
.partners { background:var(--arena-base); border-left:1px solid var(--border); }
h3 { font-size:var(--fs-md); margin:0 0 8px; }
h3.attack { margin-top:16px; }
.diagnosis p,.partners p { overflow-wrap:anywhere; }
p { line-height:1.55; color:var(--text-secondary); margin:4px 0; }
a,.checkup button,.confirm button { font:inherit; font-weight:700; color:var(--accent-text); background:none; border:0; cursor:pointer; min-height:44px; }
a { display:inline-flex; align-items:center; text-decoration:none; }
a:hover { text-decoration:underline; }
.checkup button:hover,.confirm button:hover { background:var(--accent-soft); }
.checkup .primary,.confirm .primary { color:white; background:var(--accent-strong); padding:6px 14px; border-radius:8px; }
.checkup .primary:hover,.confirm .primary:hover { background:var(--accent-strong); filter:brightness(1.1); }
.checkup :focus-visible,.confirm :focus-visible { outline:2px solid var(--accent-text); outline-offset:-2px; }
.warning b { color:var(--eff-weak); }
.grid { margin-top:10px; }
.line { display:grid; grid-template-columns:74px repeat(var(--size), minmax(0,1fr)); align-items:center; text-align:center; gap:2px; width:100%; }
.faces { font-size:var(--fs-xs); font-weight:700; color:var(--text-secondary); background:var(--arena-dots),var(--arena-base); border-radius:8px 8px 0 0; }
.faces img { width:100%; max-width:46px; height:48px; object-fit:contain; justify-self:center; }
.checkup .matchup { border-bottom:1px solid var(--border); color:var(--text-secondary); padding:2px; }
.checkup .matchup[aria-pressed=true] { box-shadow:inset 3px 0 var(--arena-track); background:var(--accent-soft); }
.matchup span:not(.type-badge) { font:700 15px/32px Inter,sans-serif; border-radius:6px; }
.type-badge { min-width:0; padding:3px 7px; font-size:12px; line-height:1.3; justify-self:center; }
.safe { color:var(--eff-resist); }
.danger { color:var(--eff-weak); }
.matchup .safe { background:color-mix(in srgb,var(--eff-resist) 14%,transparent); }
.matchup .danger { background:color-mix(in srgb,var(--eff-weak) 16%,transparent); }
.matchup .heavy { background:var(--accent-strong); color:white; }
.matchup .immune { background:#215fac; color:white; }
.more { width:100%; justify-content:center; }
.focus-info { border-left:3px solid var(--arena-track); padding:10px 12px; background:var(--arena-base); }
.focus-info a { margin-right:8px; }
.targets { display:flex; flex-wrap:wrap; }
.targets img { max-width:44px; height:44px; object-fit:contain; }
.targets a:hover { background:var(--accent-soft); }
.filters { display:grid; grid-template-columns:2fr 3fr; gap:8px; margin-bottom:10px; }
.filters label { display:grid; gap:4px; font-weight:700; color:var(--text-secondary); min-width:0; }
.filters select { width:100%; }
.candidate { background:var(--arena-surface); border:1px solid var(--border); padding:8px 12px; border-radius:10px; margin-top:10px; }
.headline img { width:56px; height:56px; object-fit:contain; }
.headline strong { margin-left:auto; white-space:nowrap; }
.identity { min-width:0; overflow-wrap:anywhere; }
.identity b { display:block; font-size:var(--fs-md); }
.identity .type-badge { margin-right:3px; }
.delta { flex-wrap:wrap; justify-content:space-between; background:var(--arena-base); margin:6px 0; padding:6px 9px; border-radius:6px; color:var(--text-secondary); font-size:var(--fs-xs); }
.delta b { color:var(--text-primary); font-size:var(--fs-sm); white-space:nowrap; }
.actions { gap:12px; flex-wrap:wrap; margin-top:6px; border-top:1px solid var(--border); padding-top:6px; }
.pick { margin-left:auto; }
.confirm { flex-wrap:wrap; justify-content:flex-end; }
.bring-set { display:flex; align-items:center; gap:8px; font-size:var(--fs-sm); min-height:44px; cursor:pointer; }
.bring-set input { width:20px; height:20px; flex:none; accent-color:var(--accent-strong); }
.projected { border-left:3px solid var(--eff-resist); }
.confirm p { color:var(--text-primary); flex:1 1 260px; }
.fine { font-size:var(--fs-xs); margin-top:12px; }
.jump,.tab-partners { display:none; }
.pane-nav .tab-squad { color:var(--accent-text); font-style:italic; font-weight:850; }
.pane-nav { display:flex; gap:12px; border-bottom:1px solid var(--border); padding-inline:12px; }
.pane-nav button { color:var(--text-secondary); padding:0 14px; }
.pane-nav button[aria-pressed=true] { color:var(--text-primary); box-shadow:inset 0 -3px var(--arena-track); }
.duel-controls { display:grid; grid-template-columns:3fr 2fr; gap:12px; padding:8px 16px; border-bottom:1px solid var(--border); background:var(--arena-base); }
.duel-controls label { display:flex; align-items:center; gap:8px; font-weight:700; min-width:0; }
.duel-controls select { flex:1; text-overflow:ellipsis; }
.enable-duel { display:flex; align-items:center; justify-content:center; width:100%; gap:6px; border-radius:8px; }
.checkup .enable-duel { background:var(--accent-soft); }
.tally { display:flex; justify-content:space-between; gap:5px; font-size:var(--fs-xs); color:var(--text-secondary); font-weight:700; }
.tally b { font:italic 800 20px var(--arena-numbers); color:var(--text-primary); white-space:nowrap; }
.lineup { display:flex; margin:8px 0 12px; gap:4px; }
.checkup .fighter { flex:1; min-width:0; border-radius:6px; color:var(--text-secondary); background:var(--arena-base); padding:3px 0; }
.fighter img { width:100%; height:46px; object-fit:contain; display:block; }
.fighter b { font:700 17px var(--arena-numbers); }
.checkup .fighter[aria-pressed=true] { background:var(--accent-soft); box-shadow:inset 0 -3px var(--arena-track); color:var(--text-primary); }
.checkup .fighter:disabled { opacity:.45; cursor:default; }
@media(min-width:761px) {
  .show-partners .battle-panel,.show-partners .diagnosis { display:block; }
}
.import { width:100%; margin-top:10px; }
@media(max-width:760px) {
  .scoreline { padding:6px 10px; border:0; }
  .numbers { font-size:var(--fs-xs); gap:4px; }
  .numbers strong { font-size:23px; }
  .numbers strong + strong { margin-left:4px; }
  .scoreline select { max-width:35%; padding:0 3px; }
  .board { display:block; }
  .board section { padding:12px 10px; border:0; }
  .show-partners .diagnosis,.show-partners .battle-panel,.show-defense .partners,.show-battle .partners { display:none; }
  .pane-nav { display:grid; grid-template-columns:repeat(4,1fr); gap:0; padding:0; }
  .pane-nav button { display:block; font-size:13px; padding:0 2px; }
  .duel-controls { padding:6px 10px; gap:6px; }
  .duel-controls label { display:grid; grid-template-columns:minmax(0,1fr); font-size:var(--fs-xs); gap:2px; }
  .duel-controls select { width:100%; padding:0 4px; }
  .fighter img { height:38px; }
  .tally b { font-size:17px; }
  .confirm { font-size:var(--fs-sm); gap:4px 12px; }
  .bring-set { width:100%; }
  .jump { display:block; width:100%; margin-top:8px; }
  .diagnosis h3:first-child,.partners h3 { display:none; }
  .line { grid-template-columns:64px repeat(var(--size), minmax(0,1fr)); }
  .matchup span:not(.type-badge) { font-size:13px; }
  .candidate { padding:8px; }
  .actions { gap:6px; }
  .checkup .pick { padding:6px 10px; }
  .type-badge { padding:3px 5px; font-size:11px; letter-spacing:0; }
  .headline img { width:46px; height:46px; }
}
@media(max-width:370px) {
  .line { gap:1px; }
  .matchup .type-badge { padding:3px; font-size:10px; }
  .matchup span:not(.type-badge) { font-size:12px; }
  .numbers { font-size:11px; }
  .numbers strong { font-size:21px; }
}
</style>
