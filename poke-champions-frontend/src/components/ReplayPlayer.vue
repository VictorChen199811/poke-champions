<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl as sprite } from '../utils/pokemonImage'
import { roundLabels } from '../utils/roundLabels'

const props = defineProps({initial:{type:Number,default:0},trace:{type:Object,required:true}})
const { t } = useI18n()
const { effect,reason,statusName } = roundLabels(t)
const index = ref(props.initial)
const total = computed(()=>props.trace.turns.length)
const turn = computed(()=>props.trace.turns[index.value])
const active = computed(()=>turn.value.active.map(id=>props.trace.roster[id]))
const name = p => localizedName(p) || p.apiName || '—'
const side = i => t(i?'battleAdvisor.opponentTeam':'battleAdvisor.myTeam')
const playing = ref(false)
let timer
function stop() {
  clearInterval(timer)
  playing.value=false
}
function seek(n) {
  stop()
  index.value=n
}
function step(event,delta) {
  const controls=event.currentTarget.parentElement
  seek(index.value+delta)
  // Keep keyboard focus inside the dialog when a boundary disables this button.
  if (!index.value || index.value===total.value-1) controls.querySelector('.play').focus({preventScroll:true})
}
function toggle() {
  if (playing.value) return stop()
  if (index.value===total.value-1) index.value=0
  playing.value=true
  timer=setInterval(()=>{
    index.value++
    if (index.value===total.value-1) stop()
  },4000)
}
watch(()=>props.trace,()=>seek(0))
onBeforeUnmount(stop)
</script>

<template>
  <section class="replay-player">
    <header class="board">
      <strong>{{ side(0) }}</strong>
      <b translate="no">{{ turn.alive[0] }} <small>VS</small> {{ turn.alive[1] }}</b>
      <strong>{{ side(1) }}</strong>
    </header>
    <div class="timeline">
      <span aria-live="polite">{{ t('rounds.turn',{n:index+1}) }} / {{ total }}</span>
      <input type="range" min="0" :max="total-1" :value="index" :disabled="total===1"
        :aria-label="t('replay.seek')" :aria-valuetext="t('rounds.turn',{n:index+1})" @input="seek(+$event.target.value)">
      <div v-if="total>1" class="transport">
        <button class="prev" :disabled="!index" :aria-label="t('replay.prev')" @click="step($event,-1)">
          <span class="material-symbols-rounded" translate="no">skip_previous</span>
        </button>
        <button class="play" @click="toggle">
          <span class="material-symbols-rounded" translate="no" aria-hidden="true">{{ playing?'pause':'play_arrow' }}</span>
          {{ t(playing?'replay.pause':'replay.play') }}
        </button>
        <button class="next" :disabled="index===total-1" :aria-label="t('replay.next')" @click="step($event,1)">
          <span class="material-symbols-rounded" translate="no">skip_next</span>
        </button>
      </div>
    </div>
    <slot name="tools" :index="index" :stop="stop" />
    <div class="slots">
      <article v-for="(p,i) in active" :key="i" :class="{foe:i>1}">
        <img :src="sprite(p)" alt="" :class="{down:!turn.hp[i]}">
        <strong>{{ name(p) }}</strong>
        <div class="hp"><div :style="{width:turn.hp[i]/p.hp*100+'%'}"></div></div>
        <b>{{ turn.before[i] }} → {{ turn.hp[i] || 'KO' }}</b>
        <small v-if="turn.hp[i] && turn.status[i]">{{ statusName(turn.status[i]) }}</small>
      </article>
    </div>
    <div class="caption">
      <strong>{{ t('replay.order') }}</strong>
      <span>{{ t('leads.roll') }} · {{ t('leads.'+(turn.roll===0?'low':turn.roll===15?'high':'mid')) }}</span>
    </div>
    <template v-for="(id,i) in turn.start" :key="i">
      <p v-if="id!==turn.ready[i]">{{ t('rounds.replacement') }} · {{ name(trace.roster[id]) }} → {{ name(trace.roster[turn.ready[i]]) }}</p>
    </template>
    <template v-for="(id,i) in turn.ready" :key="i">
      <p v-if="id!==turn.active[i]">{{ t('rounds.switch') }} · {{ name(trace.roster[id]) }} → {{ name(active[i]) }}</p>
    </template>
    <div v-for="(a,n) in turn.actions" :key="n" class="action-row" :class="{foe:a.i>1}">
      <b>{{ n+1 }}</b>
      <div>
        <strong>{{ name(active[a.i]) }}</strong> · {{ name(a.move) }}{{ a.suggested?' *':'' }}
        <p v-if="a.reason">{{ reason(a.reason) }}</p>
        <p v-for="(h,k) in a.hits" :key="k">→ {{ name(active[h.j]) }} · {{ h.reason?reason(h.reason):'−'+h.damage+' HP' }} <b v-if="h.ko">KO</b></p>
      </div>
      <small translate="no">SPE {{ a.speed }}</small>
    </div>
    <template v-for="end in [false,true]" :key="String(end)">
      <strong v-if="end || turn.effects.some(e=>!e.end)" class="caption">{{ t(end?'rounds.end':'rounds.during') }}</strong>
      <p v-for="(e,n) in turn.effects.filter(e=>e.end===end)" :key="n">
        {{ name(active[e.i]) }} · {{ effect(e.key) }} <b v-if="e.amount">{{ e.amount>0?'+':'' }}{{ e.amount }} HP</b>
      </p>
    </template>
    <p v-if="!turn.effects.some(e=>e.end) && !turn.fields.length">{{ t('rounds.neutral') }}</p>
    <p v-for="(f,n) in turn.fields" :key="n">{{ f.side<0?'':side(f.side) }} {{ f.left?effect(f.key)+' ×'+f.left:t('rounds.expired',{effect:effect(f.key)}) }}</p>
    <details>
      <summary>{{ t('replay.lineup') }}</summary>
      <div v-for="k in [0,1]" :key="k" class="roster">
        <strong>{{ side(k) }}</strong>
        <div v-for="(p,i) in trace.roster.filter(p=>p.side===k)" :key="i">
          <img :src="sprite(p)" alt="">
          <span>{{ name(p) }}</span>
        </div>
      </div>
    </details>
    <footer>
      <p v-if="turn.actions.some(a=>a.suggested)">{{ t('replay.estimate') }}</p>
      {{ t('replay.note') }}
    </footer>
  </section>
</template>

<style scoped>
.replay-player { --team:var(--eff-resist); color:var(--text-primary); font-size:var(--fs-sm); overflow-wrap:anywhere; line-height:1.45; }
.foe { --team:var(--eff-weak); }
.board,.slots { display:grid; gap:5px; text-align:center; }
.board { background:var(--arena-dots),var(--arena-base); grid-template-columns:1fr auto 1fr; align-items:center; padding:6px; border-radius:10px; }
.board strong:first-child { color:var(--eff-resist); }
.board strong:last-child { color:var(--eff-weak); }
.board b { font:800 italic 32px/1.15 var(--arena-numbers); }
.board small { font-size:18px; color:var(--text-secondary); }
.timeline,.transport,.caption,.action-row { display:flex; align-items:center; gap:8px; }
.timeline { flex-wrap:wrap; font-weight:700; padding-bottom:8px; }
.timeline input { min-width:68px; flex:1; accent-color:var(--arena-track); height:44px; cursor:pointer; }
.transport { justify-content:center; }
button { display:flex; justify-content:center; align-items:center; font:inherit; min-height:44px; min-width:44px; border:1px solid var(--border); border-radius:9px; background:var(--arena-base); color:inherit; cursor:pointer; }
button:disabled { opacity:.4; cursor:default; }
.play { padding:0 14px; color:white; background:var(--accent-strong); border:0; }
.slots { grid-template-columns:repeat(4,minmax(0,1fr)); }
article { background:var(--arena-base); border-radius:8px; padding:4px; border-top:3px solid var(--team); display:flex; flex-direction:column; align-items:center; }
article img { width:min(100%,68px); aspect-ratio:1; object-fit:contain; }
.down { filter:grayscale(1); opacity:.5; }
.hp { background:var(--border); border-radius:3px; overflow:hidden; margin:5px 0; height:6px; width:94%; }
.hp div { height:100%; background:var(--team); }
.caption { margin:12px 0 5px; justify-content:space-between; flex-wrap:wrap; }
.caption span,.action-row small,footer { color:var(--text-secondary); font-size:var(--fs-xs); }
.action-row { border-top:1px solid var(--border-light); padding:6px 0; align-items:baseline; }
.action-row>b { color:var(--team); font:800 italic 20px var(--arena-numbers); width:22px; flex-shrink:0; text-align:center; }
.action-row strong { color:var(--team); }
.action-row small { white-space:nowrap; margin-left:auto; }
p { margin:0; }
details { border-top:1px solid var(--border); margin-top:10px; }
summary { color:var(--accent-text); cursor:pointer; font-weight:700; line-height:44px; }
.roster { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; padding-bottom:10px; }
.roster strong { grid-column:1/-1; }
.roster div { display:grid; justify-items:center; font-size:var(--fs-xs); text-align:center; }
.roster img { width:44px; height:44px; object-fit:contain; }
@media(max-width:640px) {
  .transport { width:100%; }
  .play { flex:1; }
  .slots { font-size:12px; gap:3px; }
  article { padding:3px 1px; }
  .timeline { row-gap:0; }
  .action-row { gap:3px; }
}
</style>
