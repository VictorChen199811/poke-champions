<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { localizedName } from '../utils/localizedName'
import { damageQuery } from '../utils/checkupBattle'
import { speedQuery } from '../utils/tacticBranches'
import { outcome, rankOrders } from '../utils/tacticAdvice'
import { roundLabels } from '../utils/roundLabels'
import { isSupport, spreadMove } from '../utils/doublesTurn'

const props=defineProps({series:Array,other:Array,fork:Number,line:Number})
const emit=defineEmits(['fork','switch','keep','apply'])
const { t }=useI18n()
const { localePath }=useLocalePath()
const { effect,reason,statusName }=roundLabels(t)
const current=computed(()=>props.series.at(-1))
const turn=ref(0)
const discard=ref(false)
const expanded=ref(true)
const names=['A','B']
const paths=computed(()=>props.line?[props.other,props.series]:[props.series,props.other])
const frames=computed(()=>paths.value.map(path=>{
  const frame=path?.[turn.value]
  return frame && {...frame,...outcome(frame.result)}
}))
const name=u=>localizedName(u.profile.box.pokemon) || u.profile.box.pokemon.apiName
const move=m=>(localizedName(m) || m?.name || '—')+(m?.suggested?' *':'')
function describe(state,order,i) {
  if (!state.units[i].hp) return 'KO'
  if (order.swap!=null) return '⇄ '+name(state.units[order.swap])
  const targeted=order.move && !isSupport(order.move) && !spreadMove(order.move,state.units[i].profile,state.field.terrain)
  return move(order.move)+(targeted && order.target!=null?' → '+name(state.units[order.target]):'')
}
const delta=computed(()=>{
  const [a,b]=frames.value
  if (!a || !b) return ''
  const diff=(key,k)=>b[key][k]-a[key][k]
  const sign=n=>(n>0?'+':'')+n
  return t('branch.delta',{mine:sign(diff('alive',0)),foe:sign(diff('alive',1)),hp:sign(diff('hp',0)),enemy:sign(diff('hp',1))})
})
const ranked=shallowRef(null)
const working=ref(false)
const error=ref(false)
let task
function clear() {
  task?.abort()
  ranked.value=null
  working.value=error.value=false
}
watch([current,()=>props.other],()=>{
  clear()
  discard.value=false
  turn.value=props.series.length-1
}, {immediate:true})
onBeforeUnmount(clear)
async function suggest() {
  if (ranked.value || working.value) return clear()
  const {state,edits,roll}=current.value
  task=new AbortController()
  const signal=task.signal
  working.value=true
  try {
    const data=await rankOrders(state,edits,roll,signal)
    if (!signal.aborted) ranked.value=data
  } catch {
    if (!signal.aborted) error.value=true
  } finally {
    if (!signal.aborted) working.value=false
  }
}
function benefit(r) {
  const base=ranked.value.baseline
  if (r.current) return t('branch.stay')
  if (r.worst<base.worst || (r.worst===base.worst && r.sum<base.sum)) return t('branch.risk')
  if (r.minAlive>base.minAlive) return t('branch.survive',{n:r.minAlive-base.minAlive})
  if (r.maxFoes<base.maxFoes) return t('branch.ko',{n:base.maxFoes-r.maxFoes})
  if (r.worst>base.worst) return t('branch.floor')
  if (r.worst===base.worst && r.sum>base.sum) return t('branch.average')
  return t('branch.equal')
}
</script>

<template>
  <div class="branch-report">
    <div class="tools">
      <button v-if="!other" class="fork" @click="emit('fork')">
        <span class="material-symbols-rounded" translate="no" aria-hidden="true">account_tree</span>{{ t('branch.new') }}
      </button>
      <button v-else class="compare" :aria-expanded="expanded" @click="expanded=!expanded">
        {{ t('branch.compare') }} {{ expanded?'▴':'▾' }}
      </button>
      <button class="coach" :aria-expanded="!!ranked" @click="suggest">
        <span class="material-symbols-rounded" translate="no" aria-hidden="true">lightbulb</span>
        {{ t(working?'common.loading':'branch.coach') }}
      </button>
    </div>
    <slot />
    <p v-if="error" role="alert">{{ t('branch.error') }}</p>
    <section v-if="ranked" class="plans" aria-live="polite">
      <strong>{{ t('branch.evaluated',{n:ranked.count,turn:current.state.turn}) }}</strong>
      <details class="method">
        <summary>{{ t('branch.how') }}</summary>
        <p>{{ t('branch.method') }}</p>
      </details>
      <div class="baseline">{{ t('branch.stay') }} · {{ ranked.baseline.sample.alive.join(' VS ') }} · HP {{ ranked.baseline.sample.hp.join('% / ') }}%</div>
      <p v-if="current.state.units.slice(2,4).some(u=>u.hp && !u.profile.fighter.moves.length)" class="warn">{{ t('branch.incomplete') }}</p>
      <article v-for="(r,n) in ranked.best" :key="n">
        <div class="rank"><b>#{{ n+1 }}</b> <strong>{{ benefit(r) }}</strong></div>
        <div v-for="i in [0,1]" :key="i" class="choice">
          <strong>{{ name(current.state.units[i]) }}</strong>
          <span>{{ describe(current.state,r.plan[i],i) }}</span>
        </div>
        <p>{{ t('branch.worst',{a:r.minAlive,b:r.maxFoes}) }}</p>
        <p>{{ t('branch.preview') }} · {{ r.sample.alive.join(' VS ') }} · HP {{ r.sample.hp.join('% / ') }}%</p>
        <p v-if="r.sample.fallen.length" class="fallen">{{ t('branch.fallen') }} · {{ r.sample.fallen.map(u=>t(u.side?'branch.foe':'branch.ally')+' '+name(u)).join(' / ') }}</p>
        <details class="samples">
          <summary>{{ t('branch.samples') }}</summary>
          <div v-for="(s,k) in r.samples" :key="k" class="sample">
            <strong>{{ t('leads.'+['low','mid','high'][k]) }}</strong>
            <b>{{ s.alive.join(' VS ') }}</b>
            <span>HP {{ s.hp.join('% / ') }}%</span>
          </div>
        </details>
        <button v-if="!r.current" class="apply-plan" @click="emit('apply',r.plan)">
          {{ t(other?'branch.use':'branch.try',{line:names[line]}) }}
        </button>
      </article>
    </section>
    <section v-if="other && expanded" class="versus">
      <div class="stepper">
        <button :disabled="turn<=fork" :aria-label="t('replay.prev')" @click="turn--">‹</button>
        <strong>{{ t('rounds.turn',{n:turn+1}) }}</strong>
        <button :disabled="turn+1>=Math.max(series.length,other.length)" :aria-label="t('replay.next')" @click="turn++">›</button>
      </div>
      <div class="columns">
        <div v-for="(f,k) in frames" :key="k" class="column" :class="{alt:k===1}">
          <button class="route" :aria-pressed="line===k" @click="line!==k && emit('switch')">
            <b>{{ names[k] }}</b>
            {{ t(line===k?'branch.active':'branch.edit',{n:paths[k].length}) }}
          </button>
          <template v-if="f">
            <div class="score">{{ f.alive.join(' VS ') }}</div>
            <div v-for="(pct,j) in f.hp" :key="j" class="bar">
              <span>{{ t(j?'branch.foe':'branch.ally') }}</span><strong>{{ pct }}%</strong>
              <div><div :style="{width:pct+'%'}"></div></div>
            </div>
            <small>{{ t('leads.'+(f.roll===0?'low':f.roll===15?'high':'mid')) }}</small>
            <div v-for="i in [0,1]" :key="i" class="decision">
              <strong>{{ name(f.state.units[i]) }}</strong>
              <div>{{ describe(f.state,f.edits[i],i) }}</div>
            </div>
          </template>
          <p v-else>{{ t(paths[k].at(-1).result.finished?'branch.ended':'branch.pending') }}</p>
        </div>
      </div>
      <p>{{ t('branch.hp') }}</p>
      <p v-if="delta" class="delta">{{ delta }}</p>
      <p v-if="frames[0] && frames[1] && frames[0].roll!==frames[1].roll" class="warn">{{ t('branch.roll') }}</p>
      <details>
        <summary>{{ t('branch.detail') }}</summary>
        <div class="columns">
          <div v-for="(f,k) in frames" :key="k" class="column" :class="{alt:k===1}">
            <template v-if="f">
              <router-link class="route-speed" :to="{path:localePath('/speed-compare'),query:speedQuery(f)}" target="_blank" rel="noopener">
                {{ names[k] }} · {{ t('nav.speedCompare') }} ↗
              </router-link>
              <p v-for="s in f.result.swaps" :key="s.i">⇄ {{ name(f.result.next.units[s.i]) }}</p>
              <div v-for="(a,n) in f.result.log" :key="a.i" class="decision">
                <strong>{{ n+1 }} · {{ name(f.result.next.units[a.i]) }}</strong>
                <div>{{ move(a.move) }} · SPE {{ a.speed }}</div>
                <p v-if="a.reason">{{ reason(a.reason) }}</p>
                <template v-for="h in a.hits" :key="h.j">
                  <router-link v-if="h.hit" class="route-damage" :to="{path:localePath('/damage-calc'),query:damageQuery(h.hit)}" target="_blank" rel="noopener">
                    {{ name(f.result.next.units[h.j]) }} −{{ h.damage }} HP {{ h.ko?'KO':'' }} ↗
                  </router-link>
                  <p v-else>{{ name(f.result.next.units[h.j]) }} · {{ reason(h.reason) }}</p>
                </template>
              </div>
              <strong>{{ t('rounds.end') }}</strong>
              <p v-for="(u,i) in f.result.next.units.slice(0,4)" :key="i">{{ name(u) }} · {{ u.hp || 'KO' }} {{ u.hp && u.status?statusName(u.status):'' }}</p>
              <p v-for="(field,j) in f.trace.fields" :key="j">
                {{ field.side<0?'':t(field.side?'branch.foe':'branch.ally') }} {{ effect(field.key) }} ×{{ field.left }}
              </p>
            </template>
          </div>
        </div>
      </details>
      <button v-if="!discard" class="keep" @click="discard=true">{{ t('branch.keep',{line:names[line]}) }}</button>
      <div v-else>
        <p>{{ t('branch.discard',{line:names[1-line]}) }}</p>
        <div class="tools">
          <button @click="discard=false">{{ t('common.cancel') }}</button>
          <button @click="emit('keep')">{{ t('common.confirm') }}</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.branch-report { margin-bottom:7px; color:var(--text-primary); font-size:var(--fs-sm); line-height:1.4; overflow-wrap:anywhere; }
.tools,.columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
button,a,summary { min-height:44px; cursor:pointer; font:inherit; font-weight:700; color:var(--accent-text); }
button,a { display:flex; align-items:center; justify-content:center; gap:4px; padding:4px; border-radius:7px; border:0; background:transparent; }
button:disabled { opacity:.4; cursor:default; }
.tools button,.apply-plan { background:var(--arena-surface); border:1px solid var(--border); }
.tools .fork,.tools .compare,.apply-plan { background:var(--accent-soft); border-color:transparent; }
.tools .coach { color:var(--eff-resist); }
.material-symbols-rounded { font-size:18px; }
.versus,.plans { margin-top:6px; padding:8px; background:var(--arena-surface); border-radius:9px; }
p,small { margin:4px 0; font-size:var(--fs-xs); color:var(--text-secondary); }
.warn { color:var(--eff-weak); }
.stepper,.bar,.rank,.choice { display:flex; align-items:center; gap:6px; justify-content:space-between; }
.stepper button { width:44px; font-size:24px; }
.column { --tone:var(--eff-resist); background:var(--arena-base); border-radius:8px; padding:6px; border-top:3px solid var(--tone); }
.alt { --tone:var(--eff-weak); }
.route { width:100%; padding:3px; color:var(--tone); font-size:var(--fs-xs); }
.route[aria-pressed=true] { box-shadow:inset 0 0 0 1px var(--tone); }
.route b,.score,.rank b { font:italic 800 23px/1 var(--arena-numbers); }
.score { font-size:28px; text-align:center; margin:9px 0; }
.bar { flex-wrap:wrap; gap:2px; font-size:var(--fs-xs); margin-bottom:6px; }
.bar>div { width:100%; border-radius:4px; height:5px; background:var(--border); overflow:hidden; }
.bar>div>div { height:100%; background:var(--tone); }
.decision,article { border-top:1px solid var(--border); padding:6px 0; margin-top:5px; }
.decision { font-size:var(--fs-xs); }
.decision strong { color:var(--tone); }
.delta { color:var(--text-primary); font-weight:700; }
summary { display:flex; align-items:center; justify-content:space-between; }
summary::after { content:'＋'; }
details[open] summary::after { content:'−'; }
a,.keep { font-size:var(--fs-xs); }
.keep,.apply-plan { width:100%; }
.samples,.baseline,.method { font-size:var(--fs-xs); }
.sample { display:flex; gap:6px; flex-wrap:wrap; justify-content:space-between; padding:4px 0; }
.baseline { background:var(--arena-base); padding:7px; border-left:3px solid var(--eff-resist); border-radius:5px; }
.fallen { color:var(--text-primary); }
.rank { justify-content:flex-start; margin-bottom:5px; }
.rank b { color:var(--accent-text); flex:none; white-space:nowrap; }
.choice { font-size:var(--fs-xs); }
.choice span { text-align:right; }
</style>
