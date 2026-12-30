<script setup>
import { trackEvent } from '../utils/analytics'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl as sprite } from '../utils/pokemonImage'
import { slugOf } from '../utils/battleMatchup'
import { isSupport, spreadMove } from '../utils/doublesTurn'
import { commanderSeats, compareSwitches, forecast, prepareRound, projectReserves, recommendOrders, remaining, reserveGroups, reserves, roundMoves, startSequence } from '../utils/doublesBattle'
import ReplaySave from './ReplaySave.vue'
import { saveWorkshop, speedQuery, turnEntry } from '../utils/tacticBranches'
import BranchReport from './BranchReport.vue'
import { damageQuery } from '../utils/checkupBattle'
import { roundLabels } from '../utils/roundLabels'

const props = defineProps({
  reopened:Object, team:Array, pools:Array, leads:Array, preferred:Array, rule:String, initialOrders:Array, initialRoll:Number, canPin:Boolean, canLock:Function,
})
const emit = defineEmits(['back','pin','saved'])
const { t } = useI18n()
const { localePath } = useLocalePath()
const label = p => localizedName(p) || p?.displayName || p?.apiName || p?.name || '—'
const name = p => label(p.box.pokemon)
const moveName = m => label(m)+(m?.suggested?' *':'')
const maxHp = u => u.profile.fighter.stats.hp
const title = n => t('rounds.turn',{n})
const side = k => t(k ? 'battleAdvisor.opponentTeam':'battleAdvisor.myTeam')
const { statusList,statusName,reason,effect } = roundLabels(t)
const groups = computed(() => props.reopened ? [[[]],[[]]] : props.pools.map((pool,k)=>reserveGroups(pool,props.leads[k],k ? [] : props.preferred,!k)))
const selected = ref([0,0])
const draft = computed(() => props.reopened?.backs || groups.value.map((list,k)=>list[selected.value[k]].map(i=>props.pools[k][i])))
const history = shallowRef([])
const other = shallowRef(null)
const fork = ref(-1)
const line = ref(0)
const routeName = computed(()=>line.value?'B':'A')
const comparing = ref(false)
const rankings = computed(() => projectReserves(props.team,props.pools[0],groups.value[0],draft.value[1],
  props.rule,suggested.value,conditions.value,roll.value))
const myBack = computed(() => groups.value[0][selected.value[0]])
function toggleRankings() {
  comparing.value = !comparing.value
  if (comparing.value) nextTick(() => {
    const list = rankingPanel.value
    const pane = commands.value
    if (pane && list) pane.scrollTop += list.getBoundingClientRect().top-pane.getBoundingClientRect().top-46
  })
}
function applyBack(index) {
  selected.value[0] = index
  edits.value = {}
  commands.value?.scrollTo(0,0)
  comparing.value = false
}
const choices = ref({})
const conditions = ref({})
const edits = shallowRef({})
const roll = ref(props.initialRoll)
const showing = ref(false)
const commands = ref(null)
const report = ref(null)
const rankingPanel = ref(null)
const fresh = computed(() => startSequence(props.team,draft.value,props.rule))
const prior = computed(() => history.value.at(-1)?.result.next || fresh.value)
const prepared = computed(() => prepareRound(prior.value,choices.value,conditions.value))
const state = computed(() => prepared.value.state)
const active = computed(() => state.value.units.slice(0,4))
const options = computed(() => active.value.map(u=>roundMoves(u.profile)))
const alive = computed(() => remaining(state.value))
const suggested = computed(() => {
  if (state.value.turn!==1 || props.reopened) return recommendOrders(state.value)
  if (props.initialOrders.every(o=>o.move)) return props.initialOrders
  const fallback = recommendOrders(state.value)
  return props.initialOrders.map((o,i)=>o.move ? o : fallback[i])
})
const hidden = computed(() => commanderSeats(state.value))
const orders = computed(() => suggested.value.map((o,i)=>hidden.value.has(i) ? {} : edits.value[i] ?? o))
const result = computed(() => forecast(state.value,orders.value,roll.value))
const after = computed(() => result.value.next.units.slice(0,4))
const advice = computed(() => compareSwitches(state.value,orders.value,roll.value,result.value))
const nickname = i => name(after.value[i].profile)
const status = i => active.value[i].status
const targets = i => (i<2?[2,3]:[0,1]).filter(j=>active.value[j].hp && !hidden.value.has(j))
const spread = i => spreadMove(orders.value[i].move,active.value[i].profile,state.value.field.terrain)
const available = i => reserves(state.value,i).filter(k=>orders.value[i^1]?.swap!==k)
const speedLink = computed(()=>({path:localePath('/speed-compare'),query:speedQuery(current.value)}))
const hitLink = hit => ({path:localePath('/damage-calc'),query:damageQuery(hit)})
function timers(frame) {
  const list = []
  for (const [k,n] of Object.entries(frame.clock)) if (n) list.push(effect(frame.field[k] || k)+' ×'+n)
  frame.sides.forEach((s,i)=>{
    for (const [k,n] of Object.entries(s)) if (n) list.push(side(i)+' '+effect(k)+' ×'+n)
  })
  return list
}
function setOrder(i,order) {
  edits.value = {...edits.value,[i]:order}
}
function orderKey(i) {
  const o = orders.value[i]
  return o.swap!=null ? 'swap'+o.swap : slugOf(o.move) || ''
}
function pick(i,value) {
  if (value.startsWith('swap')) return setOrder(i,{swap:Number(value.slice(4))})
  const move = options.value[i].find(m=>slugOf(m)===value)
  setOrder(i,{move,target:orders.value[i].target ?? targets(i)[0]})
}
function changeStatus(i,value) {
  conditions.value = {...conditions.value,[i]:{status:value || null,stopped:false}}
}
function replace(i,k) {
  const available = reserves(prior.value,i)
  const choicesForTeam = {...choices.value,[i]:k}
  if (!prior.value.units[i^1].hp) choicesForTeam[i^1] = available.find(n=>n!==k)
  choices.value = choicesForTeam
  const nextConditions = {...conditions.value}
  delete nextConditions[i]
  if (!prior.value.units[i^1].hp) delete nextConditions[i^1]
  conditions.value = nextConditions
  edits.value = {}
}
function toggle(on) {
  if (on && !showing.value && !props.reopened) trackEvent('tactic_run', { battle_format: 'doubles', action: 'simulate' })
  showing.value = on
  nextTick(()=>{
    const panel = on ? report.value : commands.value
    panel?.scrollTo(0,0)
    panel?.focus({preventScroll:true})
  })
}
function clearInput() {
  choices.value = {}
  conditions.value = {}
  edits.value = {}
}
const current = computed(()=>turnEntry(prior.value,prepared.value,orders.value,roll.value,result.value))
const series = computed(()=>[...history.value,current.value])
function snapshot() {
  return saveWorkshop(fresh.value,props.rule,series.value,other.value,fork.value,line.value)
}
function next() {
  if (result.value.finished) return
  comparing.value = false
  history.value = series.value
  clearInput()
  toggle(false)
}
function restore(path) {
  const frame=path.at(-1)
  history.value=path.slice(0,-1)
  choices.value={...frame.choices}
  conditions.value={...frame.conditions}
  edits.value={...frame.edits}
  roll.value=frame.roll
  comparing.value=false
}
function rewind(index) {
  if (index<0 || index<fork.value) return
  restore(history.value.slice(0,index+1))
  toggle(false)
}
function branch(index=history.value.length) {
  if (other.value) return
  const path=series.value
  other.value=path
  fork.value=index
  line.value=1
  restore(path.slice(0,index+1))
  toggle(false)
}
function switchLine() {
  const saved=other.value
  other.value=series.value
  line.value=1-line.value
  restore(saved)
  toggle(showing.value)
}
function keepLine() {
  other.value=null
  fork.value=-1
  line.value=0
}
function applyPlan(plan) {
  if (!other.value) branch()
  edits.value={...plan}
  toggle(true)
}
if (props.reopened) {
  other.value=props.reopened.other
  fork.value=props.reopened.fork
  line.value=props.reopened.line
  restore(props.reopened.series)
}
function reset() {
  keepLine()
  comparing.value = false
  history.value = []
  selected.value = [0,0]
  roll.value = props.initialRoll
  clearInput()
  toggle(false)
}
</script>

<template>
  <div class="sequence" :class="{showing}">
    <header class="toolbar">
      <button class="exit" @click="emit('back')">‹ {{ t(reopened?'replay.watch':'leads.tab') }}</button>
      <strong aria-live="polite">{{ other?routeName+' · ':'' }}{{ title(state.turn) }}</strong>
      <button class="undo" :disabled="!history.length || history.length<=fork" @click="rewind(history.length-1)">{{ t('rounds.undo') }}</button>
      <button class="restart" @click="reset">{{ t('rounds.reset') }}</button>
    </header>
    <div ref="commands" class="inputs" tabindex="-1">
      <div v-if="other" class="route-notice">
        <strong>{{ t('branch.editing',{line:routeName,n:fork+1}) }}</strong>
        <button class="change-route" @click="switchLine">{{ t('branch.switch',{line:line?'A':'B'}) }}</button>
      </div>
      <details v-if="history.length" class="history">
        <summary>{{ t('rounds.history',{n:history.length}) }}</summary>
        <div v-for="(h,i) in history" :key="i" class="history-turn">
          <button :disabled="i<fork" @click="rewind(i)">
            <strong>{{ title(i+1) }}</strong>
            <span>{{ h.result.alive.join(' VS ') }}</span>
            <span v-if="i>=fork">{{ t('rounds.retry') }} ›</span>
            <small>{{ h.result.next.units.slice(0,4).map(u=>name(u.profile)+' '+(u.hp || 'KO')).join(' · ') }}</small>
          </button>
          <button v-if="!other" class="fork-past" @click="branch(i)">{{ t('branch.from',{n:i+1}) }}</button>
        </div>
      </details>
      <div class="board">
        <div v-for="(u,i) in active" :key="i" :class="[i<2?'mine':'foe',{out:!u.hp}]">
          <img :src="sprite(u.profile.box.pokemon)" alt="">
          <strong>{{ name(u.profile) }}</strong>
          <b>{{ u.hp }}<small> / {{ maxHp(u) }}</small></b>
          <span v-if="u.status && u.hp">{{ statusName(u.status) }}</span>
        </div>
        <i>{{ alive.join(' : ') }}</i>
      </div>
      <div class="timers" v-if="timers(state).length">{{ timers(state).join(' · ') }}</div>
      <details :key="'bench'+state.turn" class="roster">
        <summary>{{ t('rounds.bench') }}
          <span class="bench-icons">
            <img v-for="(u,k) in state.units.slice(4)" :key="k" :src="sprite(u.profile.box.pokemon)"
              :class="[u.side?'foe':'mine',{out:!u.hp}]" :alt="name(u.profile)" :title="name(u.profile)">
          </span>
        </summary>
        <template v-if="!history.length && !other && !reopened">
          <label v-for="(list,k) in groups" :key="k">
            {{ side(k) }}
            <select v-model.number="selected[k]" class="reserves" :disabled="list.length<2" @change="edits={}">
              <option v-for="(g,n) in list" :key="n" :value="n">
                {{ !k && !n && preferred.length && preferred.every(x=>g.includes(x)) ? '★ ' : '' }}{{ g.map(j=>name(pools[k][j])).join(' + ') || '—' }}
              </option>
            </select>
          </label>
          <p>{{ t('rounds.basis') }}</p>
          <button v-if="groups[0].length>1" class="project" :aria-expanded="comparing" @click="toggleRankings">
            {{ t('rounds.project') }} {{ comparing?'▴':'▾' }}
          </button>
          <div v-if="comparing" ref="rankingPanel" class="rankings">
            <p>{{ t('rounds.method') }}</p>
            <div class="reserve-row"><b>{{ t('battleAdvisor.backTag') }}</b><b>{{ t('rounds.survive') }}</b><b>{{ t('leads.hpLeft') }}</b></div>
            <button v-for="row in rankings" :key="row.index" class="reserve-row" :aria-pressed="selected[0]===row.index" @click="applyBack(row.index)">
              <span>{{ groups[0][row.index].map(j=>name(pools[0][j])).join(' + ') }}</span>
              <template v-if="row.score!=null">
                <b>{{ row.alive.join(' : ') }}</b>
                <span>{{ row.hp.join('% / ') }}%</span>
              </template>
              <span v-else>—</span>
            </button>
          </div>
        </template>
        <p v-for="(u,k) in state.units.slice(4)" :key="k" :class="u.side?'foe':'mine'">
          <strong>{{ side(u.side) }} · {{ name(u.profile) }}</strong> {{ u.hp }}/{{ maxHp(u) }} HP
          {{ u.status ? statusName(u.status) : '' }} · {{ t('duel.'+u.profile.source) }}
        </p>
        <p v-if="state.units.length===4">{{ t('rounds.noBench') }}</p>
      </details>
      <label class="replacement" v-for="e in prepared.entries" :key="e.i">
        {{ t('rounds.replace',{name:name(e.from)}) }}
        <select :value="e.k" @change="replace(e.i,Number($event.target.value))">
          <option v-for="k in reserves(prior,e.i)" :key="k" :value="k">{{ name(prior.units[k].profile) }}</option>
        </select>
      </label>
      <div class="line"><h4>{{ t('rounds.orders') }}</h4><button class="suggest" @click="edits={}">{{ t('leads.reset') }}</button></div>
      <template v-for="(u,i) in active" :key="i">
        <div v-if="hidden.has(i)" class="command">{{ name(u.profile) }} · {{ t('battleAdvisor.position.commander') }}</div>
        <div v-else-if="u.hp" class="command" :class="i<2?'mine':'foe'">
          <strong>{{ name(u.profile) }}</strong>
          <select class="action" :aria-label="name(u.profile)+' '+t('rounds.orders')" :value="orderKey(i)" @change="pick(i,$event.target.value)">
            <option v-if="!options[i].length || !orders[i].move" value="" disabled>{{ t('leads.missing') }}</option>
            <option v-for="m in options[i]" :key="slugOf(m)" :value="slugOf(m)">{{ moveName(m) }}</option>
            <optgroup v-if="available(i).length" :label="t('rounds.switch')">
              <option v-for="k in available(i)" :key="k" :value="'swap'+k">⇄ {{ name(state.units[k].profile) }}</option>
            </optgroup>
          </select>
          <span v-if="orders[i].swap!=null">{{ t('rounds.switch') }}</span>
          <span v-else-if="!orders[i].move">—</span>
          <span v-else-if="isSupport(orders[i].move)">{{ t('leads.support') }}</span>
          <span v-else-if="spread(i)">{{ t('leads.spread') }}</span>
          <select v-else class="target" :aria-label="name(u.profile)+' '+t('leads.target')" :value="orders[i].target"
            @change="setOrder(i,{...orders[i],target:Number($event.target.value)})">
            <option v-for="j in targets(i)" :key="j" :value="j">{{ name(active[j].profile) }}</option>
          </select>
        </div>
      </template>
      <p v-if="active.some((u,i)=>u.hp && !options[i].length)" class="warning">{{ t('rounds.missing') }}</p>
      <details :key="state.turn" class="conditions">
        <summary>{{ t('damageCalc.statusTitle') }}</summary>
        <template v-for="(u,i) in active" :key="i">
          <label v-if="u.hp">{{ name(u.profile) }}
            <select class="status-choice" :value="status(i) || ''" @change="changeStatus(i,$event.target.value)">
              <option value="">{{ statusName(null) }}</option>
              <option v-for="key in statusList" :key="key" :value="key">{{ statusName(key) }}</option>
            </select>
          </label>
          <label v-if="u.hp && status(i)==='paralyze'" class="stop">
            <input type="checkbox" :checked="u.stopped" @change="conditions[i]={status:'paralyze',stopped:$event.target.checked}">{{ t('rounds.stopped') }}
          </label>
        </template>
        <p>{{ t('rounds.statusHint') }}</p>
      </details>
      <details v-if="advice.length" :key="'advice'+state.turn" class="advice">
        <summary>{{ t('rounds.compare') }}
          <span v-if="advice[0].improvement>0" class="best-swap">★ {{ name(active[advice[0].i].profile) }} → {{ name(state.units[advice[0].k].profile) }}</span>
        </summary>
        <p>{{ t('rounds.compareHint') }}</p>
        <button v-for="(a,n) in advice" :key="a.i+'-'+a.k" class="alternative" @click="setOrder(a.i,{swap:a.k})">
          <span>{{ !n && a.improvement>0 ? '★ ' : '' }}{{ name(active[a.i].profile) }} {{ a.stay }} HP → {{ name(state.units[a.k].profile) }} {{ a.incoming }} HP</span>
          <b>{{ a.alive.join(' : ') }}</b>
        </button>
      </details>
      <p>{{ t('rounds.rules') }}</p>
    </div>
    <div ref="report" class="report" tabindex="-1">
      <div class="line">
        <button class="edit" @click="toggle(false)">‹ {{ t('leads.edit') }}</button>
        <h4>{{ t('rounds.preview') }}</h4>
        <select class="roll" :aria-label="t('leads.roll')" v-model.number="roll">
          <option v-for="(k,i) in ['low','mid','high']" :key="k" :value="[0,7,15][i]">{{ t('leads.'+k) }}</option>
        </select>
      </div>
      <div class="line score">
        <b>{{ result.alive.join(' VS ') }}</b>
        <button class="jump-end" @click="report.scrollTop=report.scrollHeight">{{ t('rounds.end') }} ↓</button>
        <router-link class="speed-link" :to="speedLink" target="_blank" rel="noopener">{{ t('nav.speedCompare') }} ↗</router-link>
      </div>
      <BranchReport :series="series" :other="other" :fork="fork" :line="line"
        @fork="branch()" @switch="switchLine" @keep="keepLine" @apply="applyPlan">
        <ReplaySave :snapshot="snapshot" :result="current" :turn="state.turn" :line="other?routeName:''" @saved="emit('saved')" />
      </BranchReport>
      <div class="health">
        <div v-for="(u,i) in after" :key="i" :class="i<2?'mine':'foe'">
          <strong>{{ nickname(i) }}</strong>
          <div><span :style="{width:u.hp/maxHp(u)*100+'%'}"></span></div>
          <b>{{ result.before[i] }} → {{ u.hp || 'KO' }}</b>
          <small v-if="u.hp && u.status">{{ statusName(u.status) }}</small>
        </div>
      </div>
      <p v-for="e in [...prepared.entries,...result.swaps]" :key="e.k+'-'+e.forced" class="swap-entry">
        {{ t(e.forced ? 'rounds.replacement':'rounds.switch') }} · {{ name(e.from) }} → {{ name(e.to) }}
      </p>
      <div v-for="(row,n) in result.log" :key="row.i" class="event" :class="row.i<2?'mine':'foe'">
        <b>{{ n+1 }}</b>
        <div>
          <strong>{{ nickname(row.i) }}</strong> · {{ moveName(row.move) }}
          <p v-if="row.reason">{{ reason(row.reason) }}</p>
          <template v-for="h in row.hits" :key="h.j">
            <router-link v-if="h.hit" class="damage-link" :to="hitLink(h.hit)" target="_blank" rel="noopener">
              {{ nickname(h.j) }} · {{ h.reason ? reason(h.reason) : '−'+h.damage+' HP' }} {{ h.ko?'KO':'' }} ↗
            </router-link>
            <p v-else>{{ nickname(h.j) }} · {{ reason(h.reason) }}</p>
          </template>
        </div>
        <b>{{ row.speed }}</b>
      </div>
      <section class="settle">
        <template v-for="(list,k) in [result.actions,result.end]" :key="k">
          <h4 v-if="k || list.length">{{ t(k?'rounds.end':'rounds.during') }}</h4>
          <p v-for="(e,n) in list" :key="n">{{ nickname(e.i) }} · {{ effect(e.key) }}
            <b v-if="e.amount" :class="e.amount>0?'gain':'loss'">{{ e.amount>0?'+':'' }}{{ e.amount }} HP</b>
          </p>
        </template>
        <p v-for="e in result.expired" :key="e.name+e.k">{{ e.k!=null ? side(e.k) : '' }} {{ t('rounds.expired',{effect:effect(e.name)}) }}</p>
        <p v-if="!result.end.length && !result.expired.length">{{ t('rounds.neutral') }}</p>
        <p v-if="timers(result.next).length">{{ t('rounds.left') }} · {{ timers(result.next).join(' · ') }}</p>
      </section>
      <h4 v-if="result.finished" class="outcome">{{ t('rounds.'+(result.alive[0]?'win':result.alive[1]?'lose':'draw')) }}</h4>
      <button v-if="canLock?.(myBack)" class="pin-four" @click="emit('pin',myBack)">{{ t('rounds.apply') }}</button>
      <button v-else-if="canPin" class="pin-leads" @click="emit('pin',[])">{{ t('leads.pin') }}</button>
    </div>
    <footer>
      <button class="view-report" @click="toggle(true)">{{ t('rounds.view',{n:state.turn}) }} ›</button>
      <button v-if="result.finished" class="advance" @click="reset">{{ t('rounds.reset') }}</button>
      <button v-else class="advance" @click="next">{{ t('rounds.next',{n:state.turn+1}) }} ›</button>
    </footer>
  </div>
</template>

<style scoped>
.route-notice { display:flex; align-items:center; justify-content:space-between; background:var(--accent-soft); padding:0 8px; border-radius:7px; gap:4px; }
.history-turn { border-bottom:1px solid var(--border); }
.history-turn .fork-past { justify-content:center; color:var(--eff-resist); }
.sequence .toolbar { flex-wrap:wrap; }

.sequence {
  display:grid; grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);
  grid-template-rows:auto minmax(0,1fr) auto; min-height:0; flex:1;
  color:var(--text-primary); font-size:var(--fs-sm); overflow-wrap:anywhere;
}
.inputs,.report { min-height:0; overflow:auto; overscroll-behavior:contain; padding:12px; }
.inputs { grid-row:2/4; }
.report { background:var(--arena-base); border-left:1px solid var(--border); }
.toolbar,.line,.sequence label,.history button,.alternative,.settle p {
  display:flex; align-items:center; justify-content:space-between; gap:6px;
}
.toolbar { grid-column:1/-1; padding:3px 10px; border-bottom:1px solid var(--border); background:var(--arena-base); }
.toolbar strong { margin-right:auto; font-size:var(--fs-md); }
.sequence button,.sequence a,.sequence summary {
  background:none; border:0; font:inherit; font-weight:700; min-height:44px; cursor:pointer;
  color:var(--accent-text); text-decoration:none; padding:0 5px;
}
.sequence button:disabled { color:var(--text-muted); opacity:.6; cursor:default; }
.sequence :is(button:not(:disabled),summary,a):hover { text-decoration:underline; }
.sequence :focus-visible { outline:2px solid var(--accent-text); outline-offset:-2px; }
.sequence select {
  min-width:0; height:44px; padding:3px; background:var(--arena-surface); color:var(--text-primary);
  border:1px solid var(--border); border-radius:7px; font:inherit; text-overflow:ellipsis;
}
.sequence label { margin-bottom:5px; }
.sequence label select { width:65%; }
.sequence label.stop { justify-content:flex-end; min-height:36px; }
.stop input { width:20px; height:20px; accent-color:var(--arena-track); }
.sequence p,.sequence small,.command span,.health,.board strong,.board span {
  margin:4px 0; font-size:var(--fs-xs); color:var(--text-secondary); line-height:1.5;
}
.sequence h4 { margin:4px 0; font-size:var(--fs-sm); }
.sequence details { border-bottom:1px solid var(--border); padding:0 2px; }
.sequence summary { align-content:center; padding:10px 0; }
.bench-icons,.best-swap { float:right; display:flex; gap:4px; align-items:center; }
.bench-icons { margin-top:-6px; }
.bench-icons img { height:32px; width:32px; object-fit:contain; border-bottom:2px solid var(--side); }
.bench-icons img.out { opacity:.4; }
.best-swap { max-width:60%; color:var(--text-secondary); font-size:var(--fs-xs); }
.sequence summary { display:flow-root list-item; }
.sequence .jump-end { display:none; font-size:var(--fs-xs); }
.sequence summary::marker { color:var(--arena-track); }
.sequence .alternative,.history button { width:100%; border-top:1px solid var(--border); text-align:left; }
.history button { flex-wrap:wrap; padding:6px; }
.history small { width:100%; }
.alternative b { white-space:nowrap; color:var(--text-primary); }
.mine { --side:var(--eff-resist); }
.foe { --side:var(--eff-weak); }
.board,.health { position:relative; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); text-align:center; }
.board { background:var(--arena-dots),var(--arena-base); border-radius:9px; overflow:hidden; }
.board>div { padding:5px 3px; border-bottom:3px solid var(--side); background:linear-gradient(0deg,color-mix(in srgb,var(--side) 16%,transparent),transparent); }
.board img { width:100%; object-fit:contain; height:52px; }
.board strong,.board b,.board span,.health small { display:block; margin:0; color:var(--text-primary); }
.board b,.event>b,.score b { font:italic 800 22px var(--arena-numbers); color:var(--side); }
.board i { position:absolute; left:50%; top:25%; transform:translate(-50%,-50%) skew(-10deg); padding:2px 7px;
  color:white; background:var(--arena-track); font:italic 800 18px var(--arena-numbers); border-radius:3px; }
.board .out { opacity:.55; }
.timers,.sequence .swap-entry { padding:6px 8px; background:var(--accent-soft); border-radius:5px; font-size:var(--fs-xs); margin-top:5px; }
.replacement { padding:5px; border-left:3px solid var(--arena-track); }
.command { display:grid; align-items:center; grid-template-columns:24% minmax(0,1.25fr) minmax(0,1fr);
  gap:4px; padding-left:6px; border-left:3px solid var(--side); margin-bottom:5px; }
.command strong,.event strong,.roster strong { color:var(--side); font-size:var(--fs-xs); }
.command span { text-align:center; }
.score b { color:var(--text-primary); }
.sequence a { display:inline-flex; align-items:center; font-size:var(--fs-xs); padding:0; }
.health { gap:6px; padding-bottom:8px; }
.health>div { display:flex; flex-direction:column; justify-content:flex-end; }
.health>div>div { background:var(--border); height:6px; border-radius:2px; margin:4px 0; overflow:hidden; }
.health span { display:block; height:100%; background:var(--side); }
.health small,.board span { color:var(--eff-weak); font-weight:700; }
.event { display:grid; grid-template-columns:26px minmax(0,1fr) auto; gap:6px; padding:6px 0; align-items:baseline; border-top:1px solid var(--border); }
.event>b:first-child { text-align:center; background:var(--arena-surface); border-radius:5px; border-bottom:2px solid var(--side); }
.event>b:last-child { color:var(--text-secondary); font-size:18px; }
.event a { margin-right:8px; }
.settle { background:var(--arena-surface); padding:6px 10px; border-left:3px solid var(--arena-track); border-radius:5px; }
.settle b { white-space:nowrap; }
.gain { color:var(--success); }
.loss,.sequence .warning { color:var(--eff-weak); }
.sequence .outcome { font-size:var(--fs-md); text-align:center; }
.sequence .pin-leads,.sequence .pin-four,.sequence .project { width:100%; }
.sequence .pin-four,.sequence .project { background:var(--accent-soft); border-radius:6px; margin:6px 0; }
.rankings .reserve-row { display:grid; grid-template-columns:minmax(0,1fr) 22% 32%; gap:2px; width:100%; align-items:center;
  font-size:var(--fs-xs); text-align:center; padding:6px; border-bottom:1px solid var(--border); color:var(--text-primary); }
.reserve-row span:first-child { text-align:left; }
.reserve-row[aria-pressed=true] { background:var(--accent-soft); box-shadow:inset 3px 0 var(--arena-track); }
.sequence footer { grid-column:2; border-top:1px solid var(--border); padding:6px 10px; background:var(--arena-base); }
.sequence footer button { width:100%; background:var(--accent-strong); color:white; border-radius:7px; }
.view-report,.edit { display:none; }
@media(max-width:760px) {
  .sequence { grid-template-columns:100%; }
  .sequence footer { grid-column:1; }
  .inputs,.report { grid-row:2; padding:8px; border:0; }
  .toolbar { gap:2px; padding:0 4px; font-size:var(--fs-xs); }
  .toolbar strong { font-size:var(--fs-sm); }
  .sequence select { font-size:16px; padding:1px; }
  .command { padding-left:3px; gap:3px; }
  .board img { height:40px; }
  .board>div { padding:2px; }
  .board small { font-size:11px; }
  .view-report,.edit,.sequence .jump-end { display:block; }
  .sequence:not(.showing) .report,.sequence:not(.showing) .advance,.showing .inputs,.showing .view-report { display:none; }
  .report .line { flex-wrap:wrap; }
  .sequence .roll { max-width:46%; }
}
</style>
