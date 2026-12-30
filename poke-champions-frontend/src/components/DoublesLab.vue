<script setup>
import { computed, ref, shallowRef, watch, nextTick, defineAsyncComponent, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl as sprite } from '../utils/pokemonImage'
import { slugOf } from '../utils/battleMatchup'
import { formatKoPercent } from '../utils/damageCalc'
import { damageQuery } from '../utils/checkupBattle'
import { squadPlans } from '../utils/squadAnalysis'
import { commanderSlots } from '../utils/commander'
import { autoOrders, focusDamage, isSupport, legalPairs, movesFor, rankLeads, simulateTurn, spreadMove, supportDeltas } from '../utils/doublesTurn'

const BattleSequence = defineAsyncComponent(() => import('./BattleSequence.vue'))
const props = defineProps({ locked:Array, planKey:String, backLine:Function, own:Array, columns:Array, rule:String, seed:Array, fill:Boolean, canFill:Boolean, allowPin:Function })
const emit = defineEmits(['update:fill','pin','grid','sequence'])
const { t } = useI18n()
const { localePath } = useLocalePath()
const name = p => localizedName(p) || p?.displayName || p?.apiName || p?.name || '—'
const moveName = move => name(move)+(move?.suggested ? ' *' : '')
const idsKey = ids => [...ids].sort().join(',')
const pairName = (ids,list) => ids.map(i => name(list[i].box.pokemon)).join(' + ')
const foes = computed(() => props.columns.map(c => c.foe))
const opponents = computed(() => legalPairs(foes.value,false))
const opponent = ref('')
const selected = ref(idsKey(props.seed))
const roll = ref(7)
const edits = shallowRef(null)
const showing = ref(false)
const sequence = ref(false)
watch(sequence,on => emit('sequence',on))
onBeforeUnmount(() => { if (sequence.value) emit('sequence',false) })
const compare = ref(false)
function hpLeft(r,start) {
  const hp = r.result.hp
  return Math.round(50*(hp[start]/r.team[start].fighter.stats.hp + hp[start+1]/r.team[start+1].fighter.stats.hp))
}
function choose(key) {
  selected.value = key
  compare.value = false
  edits.value = null
  controls.value?.scrollTo(0,0)
}
const output = ref(null)
const controls = ref(null)
const foeIds = computed(() => opponents.value.find(ids => idsKey(ids)===opponent.value) ||
  opponents.value.find(ids => ids.every(i => foes.value[i].fighter.moves.length)) || opponents.value[0])
const ranked = computed(() => foeIds.value ? rankLeads(props.own,foeIds.value.map(i => foes.value[i]),props.rule) : [])
const pair = computed(() => ranked.value.find(r => idsKey(r.ids)===selected.value) || ranked.value[0])
const team = computed(() => pair.value?.team || [])
const plans = computed(() => !pair.value || props.allowPin ? [] : squadPlans(props.own,props.columns,'double',pair.value.ids))
const canPin = computed(() => !!pair.value && (props.allowPin ? props.allowPin(pair.value.ids) : plans.value.length>0))
const preferred = computed(() => {
  if (!canPin.value) return []
  if (props.locked?.length===4 && idsKey(props.locked.slice(0,2))===idsKey(pair.value.ids)) return props.locked.slice(2)
  if (props.backLine) return props.backLine(pair.value.ids)
  return (plans.value.find(p => p.key===props.planKey) || plans.value[0]).back.map(r=>r.index)
})
function canLock(ids) {
  if (!canPin.value || ids.length!==2) return false
  const four = [...pair.value.ids,...ids]
  return props.allowPin ? props.allowPin(four) : squadPlans(props.own,props.columns,'double',four).length>0
}
const orders = computed(() => edits.value || pair.value.orders)
const result = computed(() => simulateTurn(team.value,orders.value,props.rule,roll.value))
const focus = computed(() => [2,3].map(i => focusDamage(team.value,orders.value,props.rule,i)).filter(Boolean))
const hidden = computed(() => commanderSlots(team.value,team.value.map(p=>p.fighter.stats.hp)))
const options = computed(() => team.value.map(movesFor))
const nick = i => name(team.value[i].box.pokemon)
const percent = p => (p===1 ? 100 : p===0 ? 0 : formatKoPercent(p))+'%'
const spread = i => spreadMove(orders.value[i].move,team.value[i],result.value.field.terrain)
const terrainLabel = (key,value) => t('damageCalc.'+key+value[0].toUpperCase()+value.slice(1))
const speedLink = computed(() => {
  const names = team.value.map(p => p.box.pokemon.apiName)
  return { path:localePath('/speed-compare'),query:{ ally:names.slice(0,2).join(','),foes:names.slice(2).join(','),
    opening:result.value.speeds.join(','),rule:props.rule } }
})
const calcLink = hit => ({ path:localePath('/damage-calc'),query:damageQuery(hit) })
function edit(i,patch) {
  selected.value = idsKey(pair.value.ids)
  edits.value = orders.value.map((o,k) => k===i ? { ...o,...patch } : o)
}
function concentrate(target) {
  selected.value = idsKey(pair.value.ids)
  const next = autoOrders(team.value,props.rule,target)
  edits.value = [...next.slice(0,2),...orders.value.slice(2)]
}
watch([() => pair.value && idsKey(pair.value.ids),() => foeIds.value && idsKey(foeIds.value)],() => { edits.value = null })
function toggle(show) {
  showing.value = show
  nextTick(() => {
    const pane = show ? output.value : controls.value
    pane?.scrollTo(0,0)
    pane?.focus()
  })
}
const synergy = computed(() => {
  const notes = new Set()
  const { field, log } = result.value
  for (const [i,p] of team.value.entries()) {
    const a = p.box.ability
    if (a==='intimidate' || a==='friend-guard') {
      notes.add(t('leads.'+(a==='intimidate'?'intimidate':'guardAlly'),{name:nick(i),ally:nick(i^1)}))
    }
    const weather = { 'swift-swim':'rain',chlorophyll:'sun','sand-rush':'sand','slush-rush':'snow' }[a]
    if ((weather && field.weather===weather) || (a==='surge-surfer' && field.terrain==='electric')) {
      notes.add(t('leads.boost',{ name:nick(i),ability:name(p.member.ability) }))
    }
  }
  for (const row of log) {
    if (row.reason==='support') {
      const extra = slugOf(row.move)==='trick-room' ? ' · '+t(result.value.room?'duel.room':'duel.normal') : ''
      notes.add(nick(row.i)+' · '+moveName(row.move)+extra)
    }
    if (row.speed!==result.value.speeds[row.i] && !['fainted','flinch','noTarget'].includes(row.reason)) {
      notes.add(nick(row.i)+' · '+t('duel.speed')+' '+result.value.speeds[row.i]+' → '+row.speed)
    }
    for (const h of row.hits) {
      for (const effect of supportDeltas(h.hit,roll.value)) {
        const n = (effect.amount>0 ? '+' : '')+effect.amount
        notes.add(t('leads.'+effect.key,{ name:nick(h.j),move:moveName(row.move),n }))
      }
      if (h.j===(row.i^1)) notes.add(t('leads.'+(h.damage?'friendly':'safe'),{name:nick(h.j),move:moveName(row.move),n:h.damage}))
      if (h.redirected) notes.add(t('leads.redirect',{ name:nick(h.j),move:moveName(row.move) }))
    }
  }
  return [...notes]
})
</script>

<template>
  <BattleSequence v-if="sequence && pair" :team="team" :pools="[own,foes]" :leads="[pair.ids,foeIds]"
    :preferred="preferred" :rule="rule" :initial-orders="orders" :initial-roll="roll" :can-pin="canPin" :can-lock="canLock"
    @back="sequence=false" @pin="ids=>emit('pin',[...pair.ids,...ids])" />
  <div v-else class="opening" :class="{showing}">
    <div v-if="!pair" class="need">
      <p>{{ t('leads.need') }}</p>
      <button @click="emit('grid')">{{ t(allowPin ? 'common.close' : 'squad.grid') }}</button>
    </div>
    <template v-else>
      <div ref="controls" tabindex="-1" class="setup">
        <button class="sequence-launch" @click="sequence=true">
          <span class="material-symbols-rounded" translate="no" aria-hidden="true">conversion_path</span>
          {{ t('rounds.title') }} <span aria-hidden="true">›</span>
        </button>
        <label class="choice">{{ t('leads.foes') }}
          <select class="foes" :value="idsKey(foeIds)" @change="opponent=$event.target.value">
            <option v-for="ids in opponents" :key="idsKey(ids)" :value="idsKey(ids)">{{ pairName(ids,foes) }}</option>
          </select>
        </label>
        <div class="choice">
          <button class="compare" :aria-expanded="compare" @click="compare=!compare">
            {{ t('leads.pairs',{n:ranked.length}) }} {{ compare?'▴':'▾' }}
          </button>
          <select class="pairs" :aria-label="t('battleAdvisor.myTeam')" :value="idsKey(pair.ids)" @change="choose($event.target.value)">
            <option v-for="(r,i) in ranked" :key="idsKey(r.ids)" :value="idsKey(r.ids)">
              {{ r.score==null ? '—' : '#'+(i+1) }} {{ pairName(r.ids,own) }}
            </option>
          </select>
        </div>
        <div v-if="compare" class="standings">
          <p>{{ t('leads.basis') }}</p>
          <div class="comparison">
            <span>#</span><span>{{ t('battleAdvisor.leadTag') }}</span>
            <span>{{ t('leads.knockouts') }}</span><span>{{ t('leads.hpLeft') }}</span>
          </div>
          <button v-for="(r,i) in ranked" :key="idsKey(r.ids)" class="comparison" :aria-pressed="r===pair"
            @click="choose(idsKey(r.ids))">
            <b>{{ r.score==null?'—':i+1 }}</b>
            <span class="duo"><img v-for="j in r.ids" :key="j" :src="sprite(own[j].box.pokemon)"
              :alt="name(own[j].box.pokemon)" :title="name(own[j].box.pokemon)"></span>
            <template v-if="r.score!=null">
              <span>{{ r.result.hp.slice(2).filter(h=>!h).length }} / {{ r.result.hp.slice(0,2).filter(h=>!h).length }}</span>
              <span>{{ hpLeft(r,0) }}% / {{ hpLeft(r,2) }}%</span>
            </template>
            <span v-else>—</span>
          </button>
        </div>
        <router-link class="pitch" :to="speedLink" :title="t('nav.speedCompare')">
          <div v-for="(p,i) in team" :key="i" :class="i<2?'mine':'foe'">
            <img :src="sprite(p.box.pokemon)" alt="">
            <strong>{{ nick(i) }}</strong>
            <b>{{ result.speeds[i] }}</b>
          </div>
          <i aria-hidden="true">VS</i>
        </router-link>
        <div class="field-info">
          <span v-if="result.field.weather">{{ terrainLabel('weather',result.field.weather) }}</span>
          <span v-if="result.field.terrain">{{ terrainLabel('terrain',result.field.terrain) }}</span>
          <span>{{ t('duel.'+rule) }}</span>
          <router-link :to="speedLink">{{ t('nav.speedCompare') }} ↗</router-link>
        </div>
        <label v-if="canFill" class="fill-moves">
          <input type="checkbox" :checked="fill" @change="emit('update:fill',!fill)"> {{ t('squad.fill') }}
        </label>
        <p v-if="pair.score==null" class="warning">{{ t(allowPin ? 'leads.partialAdvisor' : 'leads.partial') }}</p>
        <div class="commands">
          <button class="suggest" @click="edits=null">{{ t('leads.reset') }}</button>
          <button v-for="i in [2,3].filter(j=>!hidden.has(j))" :key="i" class="focus-btn" :disabled="team.slice(0,2).some(p=>!p.fighter.moves.length)"
            @click="concentrate(i)">{{ t('leads.focus') }} {{ nick(i) }}</button>
        </div>
        <div v-for="(o,i) in orders" :key="i" class="order" :class="i<2?'mine':'foe'">
          <strong>{{ nick(i) }}</strong>
          <span v-if="hidden.has(i)">{{ t('battleAdvisor.position.commander') }}</span>
          <template v-else-if="options[i].length">
            <select :aria-label="nick(i)+' '+t('leads.move')" class="move" :value="slugOf(o.move)"
              @change="edit(i,{move:options[i].find(m=>slugOf(m)===$event.target.value)})">
              <option v-for="m in options[i]" :key="slugOf(m)" :value="slugOf(m)">{{ moveName(m) }}</option>
            </select>
            <span v-if="isSupport(o.move)">{{ t('leads.support') }}</span>
            <span v-else-if="spread(i)">{{ t('leads.spread') }}</span>
            <select v-else class="aim" :aria-label="nick(i)+' '+t('leads.target')" :value="o.target" @change="edit(i,{target:Number($event.target.value)})">
              <option v-for="j in (i<2?[2,3]:[0,1]).filter(j=>!hidden.has(j))" :key="j" :value="j">{{ nick(j) }}</option>
            </select>
          </template>
          <span v-else class="warning">{{ t('leads.missing') }}</span>
        </div>
        <details class="method"><summary>{{ t('leads.how') }}</summary>
          <p>{{ t('leads.method') }}</p>
          <p v-for="(p,i) in team" :key="i">{{ nick(i) }} · {{ name(p.member.ability) }} · {{ name(p.member.heldItem) }} · {{ t('duel.'+p.source) }}</p>
        </details>
      </div>
      <button class="simulate primary" @click="toggle(true)">{{ t('leads.simulate') }} ›</button>
      <div ref="output" class="output" tabindex="-1">
        <div class="turn-head">
          <button class="edit" @click="toggle(false)">‹ {{ t('leads.edit') }}</button>
          <h3>{{ t('leads.turn') }}</h3>
          <select class="roll" v-model.number="roll" :aria-label="t('leads.roll')">
            <option v-for="(key,n) in ['low','mid','high']" :key="key" :value="[0,7,15][n]">{{ t('leads.'+key) }}</option>
          </select>
        </div>
        <div v-if="focus.length" class="combined">
          <div v-for="f in focus" :key="f.target" class="focus-line">
            <span>{{ t('leads.focus') }} · {{ nick(f.target) }}<br><strong>{{ f.min }}–{{ f.max }} / {{ f.hp }} HP</strong></span>
            <span>{{ t('leads.ko') }} <b>{{ percent(f.chance) }}</b></span>
          </div>
          <p>{{ t('leads.conditional') }}</p>
        </div>
        <div class="life">
          <div v-for="(p,i) in team" :key="i" :class="i<2?'mine':'foe'">
            <strong>{{ nick(i) }}</strong>
            <div><span :style="{width:result.hp[i]/p.fighter.stats.hp*100+'%'}"></span></div>
            <b>{{ result.hp[i] }} / {{ p.fighter.stats.hp }}</b>
          </div>
        </div>
        <div class="steps">
          <div v-for="(row,n) in result.log" :key="row.i" class="step" :class="row.i<2?'mine':'foe'">
            <b>{{ n+1 }}</b>
            <div>
              <strong>{{ nick(row.i) }}</strong> · {{ moveName(row.move) }}
              <small v-if="row.priority && row.move" class="priority">{{ row.priority>0?'+':'' }}{{ row.priority }}</small>
              <small v-if="row.tie">{{ t('duel.tie') }}</small>
              <p v-if="row.reason">{{ t('leads.'+row.reason) }}</p>
              <template v-for="h in row.hits" :key="h.j">
                <router-link v-if="h.hit" class="roll-link" :to="calcLink(h.hit)">
                  {{ nick(h.j) }} · {{ h.reason ? t('leads.'+h.reason) : '−'+h.damage+' HP' }} {{ h.ko?'KO':'' }} ↗
                </router-link>
                <p v-else>{{ nick(h.j) }} · {{ t('leads.'+h.reason) }}</p>
              </template>
            </div>
            <span>{{ row.speed }}</span>
          </div>
        </div>
        <div v-if="synergy.length" class="synergy">
          <h4>{{ t('leads.synergy') }}</h4>
          <p v-for="line in synergy" :key="line">{{ line }}</p>
        </div>
        <button class="sequence-launch" @click="sequence=true">{{ t('rounds.title') }} ›</button>
        <button v-if="canPin" class="pin primary" @click="emit('pin',pair.ids)">{{ t('leads.pin') }}</button>
        <p v-else>{{ t('leads.noBack') }}</p>
        <p>{{ t('leads.limits') }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.opening { display:grid; grid-template-columns:54% 46%; min-height:0; font-size:var(--fs-sm); overflow-wrap:anywhere; }
.mine { --side:var(--eff-resist); }
.foe { --side:var(--eff-weak); }
.setup,.output,.need { overflow:auto; min-width:0; overscroll-behavior:contain; padding:14px; }
.need { grid-column:1/-1; }
.setup:focus,.output:focus { outline:none; }
.output { background:var(--arena-base); border-left:1px solid var(--border); }
.opening button,.opening a,.method summary { font:inherit; color:var(--accent-text); font-weight:700; min-height:44px; cursor:pointer; text-decoration:none; background:none; border:0; }
.opening select { background:var(--arena-surface); border:1px solid var(--border); min-width:0; border-radius:7px; font:inherit; color:var(--text-primary); padding:4px; height:44px; text-overflow:ellipsis; }
.opening :focus-visible { outline:2px solid var(--accent-text); outline-offset:-2px; }
.opening button:disabled { opacity:.5; cursor:default; }
.opening button:hover:not(:disabled),.opening a:hover { filter:brightness(1.12); text-decoration:underline; }
.opening .primary { border-radius:8px; width:100%; background:var(--accent-strong); color:white; margin:10px 0 4px; }
.opening .sequence-launch { display:flex; align-items:center; justify-content:center; gap:8px;
  width:100%; border-radius:7px; margin:0 0 8px; background:var(--accent-soft); border-left:3px solid var(--arena-track); }
.choice { display:grid; align-items:center; grid-template-columns:30% minmax(0,1fr); margin-bottom:6px; font-weight:700; gap:6px; }
.opening .compare { background:var(--accent-soft); text-align:center; border-radius:6px; padding:2px; }
.comparison { display:grid; grid-template-columns:8% 30% 24% 38%; align-items:center; text-align:center; width:100%; color:var(--text-secondary); font-size:var(--fs-xs); }
.opening button.comparison { color:var(--text-primary); padding:0; border-bottom:1px solid var(--border); }
.standings { margin-bottom:10px; }
.comparison[aria-pressed=true] { box-shadow:inset 3px 0 var(--arena-track); background:var(--accent-soft); }
.duo { display:flex; justify-content:center; }
.duo img { width:45%; max-width:44px; height:44px; object-fit:contain; }
.choice select { font-weight:500; }
.opening .pitch { display:grid; position:relative; grid-template-columns:repeat(4,minmax(0,1fr)); border-radius:10px; background:var(--arena-dots),var(--arena-base); color:var(--text-primary); text-align:center; overflow:hidden; }
.pitch>div { padding:4px; border-bottom:3px solid var(--side); background:linear-gradient(0deg,color-mix(in srgb,var(--side) 14%,transparent),transparent); }
.pitch img { height:64px; width:100%; object-fit:contain; }
.pitch strong,.life strong { display:block; font-size:var(--fs-xs); }
.pitch i { position:absolute; left:50%; top:34%; transform:translate(-50%,-50%) skew(-10deg); font:italic 800 18px var(--arena-numbers); padding:1px 5px; border-radius:4px; color:white; background:var(--arena-track); }
.pitch b,.step>b { color:var(--side); font:italic 800 24px var(--arena-numbers); }
.field-info,.fill-moves,.turn-head,.focus-line,.method summary { display:flex; align-items:center; gap:8px; }
.field-info,.fill-moves,.opening p { font-size:var(--fs-xs); color:var(--text-secondary); line-height:1.5; }
.field-info { flex-wrap:wrap; }
.field-info a { display:inline-flex; align-items:center; margin-left:auto; }
.fill-moves { cursor:pointer; min-height:40px; }
.fill-moves input { width:18px; height:18px; accent-color:var(--accent-strong); flex:none; }
.opening .warning { color:var(--eff-weak); }
.commands { display:grid; grid-template-columns:1fr 1.4fr 1.4fr; gap:5px; margin:4px 0 10px; }
.commands button { background:var(--accent-soft); border-radius:7px; padding:4px; font-size:var(--fs-xs); }
.order { display:grid; grid-template-columns:26% minmax(0,1.15fr) minmax(0,1fr); align-items:center; gap:4px; border-left:3px solid var(--side); margin:4px 0; padding-left:6px; }
.order strong { font-size:var(--fs-xs); color:var(--side); }
.order span { text-align:center; color:var(--text-secondary); font-size:var(--fs-xs); }
.order .warning { grid-column:2/-1; }
.opening p { margin:5px 0; }
.turn-head,.focus-line { justify-content:space-between; }
.turn-head h3,.synergy h4 { margin:0; font-size:var(--fs-md); }
.combined,.synergy { padding:8px 10px; border-left:3px solid var(--arena-track); border-radius:4px; background:var(--arena-surface); margin-top:8px; }
.focus-line b { display:inline-block; font:italic 800 26px var(--arena-numbers); color:var(--accent-text); }
.focus-line span:last-child { text-align:right; }
.life { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; padding:12px 0; font-size:var(--fs-xs); text-align:center; }
.life>div { display:flex; flex-direction:column; justify-content:flex-end; }
.life>div>div { height:7px; border-radius:2px; background:var(--border); margin:6px 0; overflow:hidden; }
.life span { display:block; height:100%; background:var(--side); }
.step { display:grid; grid-template-columns:28px 1fr auto; align-items:baseline; padding:6px 0; gap:6px; border-top:1px solid var(--border); }
.step>b { text-align:center; background:var(--arena-surface); border-radius:5px; border-bottom:2px solid var(--side); }
.step>span { font:700 18px var(--arena-numbers); color:var(--text-secondary); }
.step strong { color:var(--side); }
.step small { margin-left:6px; }
.priority { color:var(--text-secondary); font-weight:700; }
.step a { display:inline-flex; align-items:center; margin-right:10px; font-size:var(--fs-xs); }
.simulate,.edit { display:none; }
@media(max-width:760px) {
  .opening { grid-template-columns:100%; }
  .opening:not(.showing) .output,.showing .setup { display:none; }
  .setup,.output { padding:8px; border:0; }
  .simulate,.edit { display:block; }
  .opening select { font-size:16px; }
  .choice { font-size:12px; }
  .order select { padding:0 2px; }
  .opening button.comparison { font-size:12px; }
  .order { grid-template-columns:22% minmax(0,1.2fr) minmax(0,1fr); padding-left:3px; }
  .turn-head { flex-wrap:wrap; gap:4px; }
  .turn-head h3 { font-size:14px; }
  .opening:not(.showing) { grid-template-rows:minmax(0,1fr) auto; }
  .opening .simulate { width:calc(100% - 16px); margin:5px 8px; }
  .showing .simulate { display:none; }
  .pitch img { height:46px; }
  .fill-moves { min-height:36px; }
}
@media(max-width:350px) {
  .pitch strong,.order strong { font-size:11px; letter-spacing:-.3px; }
  .pitch>div { padding-inline:1px; }
  .pitch strong { min-height:2.5em; }
  .order { grid-template-columns:26% minmax(0,1.2fr) minmax(0,1fr); }
}
</style>
