<script setup>
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { useSquadAnalysis } from '../composables/useSquadAnalysis'
import { localizedName } from '../utils/localizedName'
import { getPokemonImageUrl as sprite } from '../utils/pokemonImage'
import { isMegaPokemon } from '../utils/battleRules'
import { speciesKey } from '../utils/teamCheckup'
import { toAdvisorQuery } from '../utils/opponentInput'
import CheckupDuel from './CheckupDuel.vue'
import PokemonPicker from './ui/PokemonPicker.vue'

const DoublesLab = defineAsyncComponent(() => import('./DoublesLab.vue'))
const props = defineProps({
  members:Array, opponent:Array, title:String, meta:Object, roster:Array, mode:String,
  loading:Boolean, retry:Number, rule:String, builder:Boolean,
})
const emit = defineEmits(['retry','update:rule','counter'])
const { t } = useI18n()
const { localePath } = useLocalePath()
const { own, columns, lineup, batch, plans, pinned, busy, failed, fill, custom, change } = useSquadAnalysis(props)
const view = ref('grid')
const leadSeed = ref([])
const inSequence = ref(false)
function openLeads(ids = []) {
  leadSeed.value = ids.slice(0,2)
  view.value = 'leads'
  mobileDetail.value = false
}
function useLeads(ids) {
  pinned.value = ids
  view.value = 'picks'
}
watch(() => props.mode,() => {
  if (view.value === 'leads') view.value = 'grid'
  leadSeed.value = []
})
const metric = ref('edge')
const style = ref('balanced')
const sort = ref('risk')
const gapsOnly = ref(false)
const gaps = computed(() => batch.value.filter(col => col.best && ['awful','bad','even'].includes(col.best.verdict)))
const picker = ref(null)
const focus = shallowRef(null)
const mobileDetail = ref(false)
const area = ref(null)
const detail = ref(null)
const last = ref(null)
const available = computed(() => props.roster.filter(p => !isMegaPokemon(p)))
const hasFreeMoves = computed(() => [...props.members,...(props.opponent || [])].some(m => (m.moves || []).filter(Boolean).length < 4))
const plan = computed(() => plans.value.find(p => p.key === style.value) || plans.value[0])
const ordered = computed(() => {
  const rows = gapsOnly.value ? gaps.value : batch.value
  return sort.value === 'rank' ? rows : [...rows].sort((a,b) => (a.best?.score ?? 2) - (b.best?.score ?? 2))
})
const results = computed(() => view.value === 'batch' ? ordered.value : columns.value)
const selected = computed(() => {
  const answer = view.value === 'picks' ? plan.value?.answers[0] : null
  const col = results.value.find(c => c.entry === focus.value?.entry) ||
    answer?.opponent || results.value[0]
  if (!col) return {}
  const row = focus.value?.row ?? answer?.row.index ?? col.best?.index ?? 0
  return { col, row, cell:col.cells[row] }
})
const scored = computed(() => columns.value.filter(c => c.best).length)
const name = p => localizedName(p) || p?.apiName || '—'
const foe = col => col.foe?.box.pokemon || col.entry.pokemon
const ally = i => own.value[i]?.box.pokemon || props.members[i].pokemon
const label = c => c.verdict === 'unknown' ? t('squad.unknown') : t('battleAdvisor.verdict.'+c.verdict)
const lead = r => plan.value.leads.includes(r) ? 'leadTag' : 'backTag'
const advisor = computed(() => ({ path:localePath('/battle-advisor'),
  query:toAdvisorQuery({ format:props.mode+'s',opponents:lineup.value.map(e => e.pokemon) }),
  // Private navigation state only. Share links contain no information about our roster.
  state:pinned.value.length ? { openingLeads:pinned.value.map(i => ally(i).apiName) } : undefined,
}))
function addTarget(event) {
  const entry = selected.value.col.entry
  change(Number(event.target.value),entry.pokemon)
  view.value = 'grid'
}
const canCounter = computed(() => props.meta.leaders.some(e => e.id === selected.value.col?.entry.id))
const symbols = { great:'▲', good:'△', even:'=', bad:'▽', awful:'▼', unknown:'?' }
function cellText(c) {
  if (metric.value === 'edge') return symbols[c.verdict]
  if (!c.duel) return '—'
  if (metric.value === 'order') return c.duel.order === 0 ? '=' : c.duel.order > 0 ? '↑' : '↓'
  const hit = c.duel[metric.value]
  return hit ? Math.round(hit.result.pctMin) : '—'
}
function disabled(p) {
  return lineup.value.some((e,i) => i !== picker.value && speciesKey(e.pokemon) === speciesKey(p))
    ? t('battleAdvisor.alreadyPicked') : ''
}
function choose(p) {
  change(picker.value,p)
  picker.value = null
}
function reset() {
  focus.value = null
  mobileDetail.value = false
  area.value?.scrollTo(0,0)
}
watch([view,style,lineup,() => props.mode,fill,sort,gapsOnly],reset)
watch([() => props.mode,fill,() => props.rule],() => { gapsOnly.value = false })
function inspect(col,row,event) {
  focus.value = { entry:col.entry,row }
  detail.value?.scrollTo(0,0)
  if (window.matchMedia('(max-width:760px)').matches && event) {
    last.value = event.currentTarget
    mobileDetail.value = true
    nextTick(() => { detail.value?.scrollTo(0,0); detail.value?.focus() })
  }
}
function back() {
  mobileDetail.value = false
  nextTick(() => last.value?.focus())
}
</script>

<template>
  <div class="squad">
    <div class="controls">
      <div class="switch">
        <button v-for="key in ['grid','batch','picks']" :key="key" :class="'view-'+key"
          :aria-pressed="view===key" @click="view=key; mobileDetail=false">{{ t('squad.'+key) }}</button>
        <button v-if="mode==='double'" class="view-leads" :aria-pressed="view==='leads'"
          @click="openLeads(pinned)">{{ t('leads.tab') }}</button>
      </div>
      <select :disabled="inSequence" class="squad-rule" :value="rule" :aria-label="t('duel.speed')" @change="emit('update:rule',$event.target.value)">
        <option v-for="k in ['normal','wind','room']" :key="k" :value="k">{{ t('duel.'+k) }}</option>
      </select>
    </div>
    <p v-if="busy" class="status" role="status">{{ t('duel.loading') }}</p>
    <DoublesLab v-else-if="view==='leads'" :own="own" :columns="columns" :rule="rule"
      :seed="leadSeed" :locked="pinned" :plan-key="style" @sequence="inSequence = $event" :can-fill="hasFreeMoves" v-model:fill="fill" @pin="useLeads" @grid="view='grid'" />
    <div v-else class="split" :class="{inspecting:mobileDetail}">
      <div ref="area" class="analysis">
        <p v-if="failed || (!meta.leaders.length && (view==='batch' || !lineup.length))" class="warn">
          {{ t('squad.failed') }} <button @click="emit('retry')">{{ t('teamShare.listPage.retry') }}</button>
        </p>
        <label v-if="hasFreeMoves" class="fill">
          <input v-model="fill" type="checkbox"> {{ t('squad.fill') }}
        </label>
        <template v-if="view==='grid'">
          <div class="heading">
            <h3 class="score">{{ members.length }} <i>VS</i> {{ lineup.length }}</h3>
            <select v-model="metric" class="metric" :aria-label="t('squad.metric')">
              <option v-for="key in ['edge','attack','incoming','order']" :key="key" :value="key">{{ t('squad.'+key) }}</option>
            </select>
          </div>
          <p class="source">{{ custom ? t('squad.custom') : opponent?.length ? title : t('squad.default') }}</p>
          <div class="matrix">
            <span class="axis">VS</span>
            <button v-for="i in 6" :key="'foe'+i" class="head" :class="{current:selected.col===columns[i-1] && !!selected.col}"
              :disabled="i>lineup.length+1" :aria-label="t('battleAdvisor.pickOpponent',{n:i})+' '+name(lineup[i-1]?.pokemon)"
              :title="name(lineup[i-1]?.pokemon)" @click="picker=i-1">
              <img v-if="lineup[i-1]" :src="sprite(columns[i-1] ? foe(columns[i-1]) : lineup[i-1].pokemon)" :alt="name(lineup[i-1].pokemon)">
              <span v-else>+</span>
            </button>
            <template v-for="(m,i) in members" :key="m.slotIdx">
              <span class="side" :class="{current:selected.row===i}" :title="name(ally(i))"><img :src="sprite(ally(i))" :alt="name(ally(i))"></span>
              <button v-for="(col,j) in columns" :key="j" class="cell" :class="col.cells[i].verdict"
                :disabled="!col.cells[i].duel" :aria-pressed="selected.col===col && selected.row===i"
                :aria-label="[name(ally(i)),name(foe(col)),label(col.cells[i]),cellText(col.cells[i])].join(' ')"
                @click="inspect(col,i,$event)">{{ cellText(col.cells[i]) }}</button>
              <span v-for="k in 6-columns.length" :key="'empty'+k" class="empty"></span>
            </template>
          </div>
          <div class="legend">
            <span v-for="k in ['great','good','even','bad','awful','unknown']" :key="k" :class="k">
              {{ symbols[k] }} {{ k==='unknown' ? t('squad.unknown') : t('battleAdvisor.verdict.'+k) }}
            </span>
          </div>
          <p>{{ t('squad.hint') }}</p>
          <div class="links">
            <button v-if="custom" class="restore" @click="custom=null">{{ t('squad.reset') }}</button>
            <button v-if="lineup.length" @click="change(lineup.length-1,null)">{{ t('squad.remove') }}</button>
            <router-link :to="{path:localePath('/teams'),query:{format:mode+'s'}}">{{ t('squad.explore') }} ↗</router-link>
          </div>
        </template>
        <template v-else-if="view==='batch'">
          <div class="heading">
            <h3>{{ t('squad.top',{n:batch.length}) }}</h3>
            <select v-model="sort" class="sort" :aria-label="t('squad.sort')">
              <option value="risk">{{ t('squad.risk') }}</option>
              <option value="rank">{{ t('squad.rank') }}</option>
            </select>
          </div>
          <label class="fill" v-if="batch.length">
            <input v-model="gapsOnly" type="checkbox" class="gap-filter" :disabled="!gaps.length && !gapsOnly">
            {{ t('squad.gaps',{n:gaps.length}) }}
          </label>
          <p v-if="sort==='risk'">{{ t('squad.batchHint') }}</p>
          <div class="batch-row labels">
            <span>{{ t('duel.enemy') }}</span>
            <span v-for="k in ['faster','ko','tank']" :key="k">{{ t('duel.'+k) }}</span>
            <span>{{ t('squad.answer') }}</span>
          </div>
          <button v-for="col in ordered" :key="col.entry.id" class="batch-row result"
            :aria-pressed="selected.col===col" :disabled="!col.foe" @click="inspect(col,col.best?.index ?? 0,$event)">
            <span class="target"><img :src="sprite(foe(col))" alt=""><span>{{ col.entry.rank ? '#'+col.entry.rank : '' }} {{ name(foe(col)) }}</span></span>
            <span v-for="k in ['faster','ko','tank']" :key="k">{{ col.stats[k].total ? col.stats[k].count+'/'+col.stats[k].total : '—' }}</span>
            <span v-if="col.best" :class="col.best.verdict"><img :src="sprite(ally(col.best.index))" :alt="name(ally(col.best.index))"></span>
            <span v-else>?</span>
          </button>
        </template>
        <template v-else>
          <h3>{{ t('battleAdvisor.title') }} · {{ t('battleAdvisor.'+mode+'s') }}</h3>
          <button v-if="pinned.length" class="unpin" @click="pinned=[]">{{ t(pinned.length===4?'rounds.unlock':'leads.unlock') }}</button>
          <p v-if="!plan" class="warn">{{ t('squad.need',{n:mode==='double'?4:3}) }}</p>
          <template v-else>
            <div class="switch plans">
              <button v-for="p in plans" :key="p.key" :aria-pressed="p===plan" @click="style=p.key">
                {{ t('battleAdvisor.plans.'+p.key) }}
              </button>
            </div>
            <p>{{ pinned.length===4 ? t('rounds.locked') : t('battleAdvisor.planDesc.'+plan.key) }}</p>
            <div class="draft">
              <div v-for="r in plan.picks" :key="r.index" class="pick-slot" :class="lead(r)">
                <b>{{ t('battleAdvisor.'+lead(r)) }}</b>
                <img :src="sprite(ally(r.index))" alt="">
                <strong>{{ name(ally(r.index)) }}</strong>
              </div>
            </div>
            <button v-if="mode==='double'" class="test-lead" @click="openLeads(plan.leads.map(r => r.index))">
              {{ t('leads.preview') }} ↗
            </button>
            <p v-for="(hit,i) in plan.friendlyFire" :key="i" class="warn">
              {{ t('battleAdvisor.friendlyFire',{user:name(ally(hit.user.index)),move:name(hit.move),ally:name(ally(hit.ally.index)),pct:hit.pct}) }}
            </p>
            <h4>{{ t('squad.cover',{n:scored,total:lineup.length}) }}</h4>
            <button v-for="a in plan.answers" :key="a.opponent.entry.pokemon.apiName" class="answer"
              :aria-pressed="selected.col===a.opponent" @click="inspect(a.opponent,a.row.index,$event)">
              <span class="target"><img :src="sprite(foe(a.opponent))" alt="">{{ name(foe(a.opponent)) }}</span>
              <span :class="a.duel.verdict">{{ label(a.duel) }}</span>
              <span class="target"><img :src="sprite(ally(a.row.index))" alt="">{{ name(ally(a.row.index)) }}</span>
            </button>
          </template>
          <p>{{ t('squad.method') }}</p>
          <router-link v-if="builder && lineup.length" class="advisor" :to="advisor">{{ t('squad.advisor') }} ↗</router-link>
        </template>
        <p class="note">{{ t('squad.rules') }}</p>
      </div>
      <div v-if="selected.col" ref="detail" class="detail" tabindex="-1">
        <button class="return" @click="back">‹ {{ t('squad.'+view) }}</button>
        <div v-if="view==='batch'" class="friends">
          <button v-for="(m,i) in members" :key="m.slotIdx" :aria-pressed="selected.row===i"
            @click="inspect(selected.col,i)"><img :src="sprite(ally(i))" :alt="name(ally(i))"></button>
        </div>
        <p v-if="!selected.cell?.duel">{{ t('duel.noSet') }}</p>
        <template v-else>
          <div class="verdict" :class="selected.cell.verdict">
            {{ symbols[selected.cell.verdict] }} {{ label(selected.cell) }}
            <span>{{ t('squad.'+(selected.cell.verdict==='unknown'?'missing':selected.cell.verdict)) }}</span>
          </div>
          <CheckupDuel :duel="selected.cell.duel" />
          <select v-if="view==='batch' && !disabled(selected.col.entry.pokemon)" class="send-target"
            :aria-label="t('squad.send')" @change="addTarget">
            <option value="" selected disabled>{{ t('squad.send') }}</option>
            <option v-for="i in Math.min(6,lineup.length+1)" :key="i" :value="i-1">
              {{ i }} · {{ lineup[i-1] ? name(lineup[i-1].pokemon) : t('checkup.empty') }}
            </option>
          </select>
          <div class="links">
            <button v-if="canCounter" class="counter" @click="emit('counter',selected.col.entry.id)">{{ t('squad.counter') }}</button>
            <router-link :to="{path:localePath('/teams'),query:{format:mode+'s',pokemon:selected.col.entry.pokemon.apiName}}">
              {{ t('checkup.examples') }} ↗
            </router-link>
          </div>
          <p class="note">{{ t('duel.rules') }}</p>
        </template>
      </div>
    </div>
    <PokemonPicker v-if="picker!==null" open :pokemon="available" :disabled-reason="disabled"
      :title="t('battleAdvisor.pickOpponent',{n:picker+1})" @close="picker=null" @select="choose" />
  </div>
</template>

<style scoped>
.squad { display:flex; flex-direction:column; min-height:0; overflow-wrap:anywhere; }
.controls,.heading,.links,.switch,.friends,.fill,.target,.legend,.verdict { display:flex; align-items:center; gap:6px; }
.controls,.heading,.links { justify-content:space-between; }
.controls { padding:7px 14px; background:var(--arena-base); border-bottom:1px solid var(--border); }
.switch { padding:3px; gap:2px; border-radius:9px; background:var(--arena-surface); border:1px solid var(--border); }
.squad button,.squad a { font:inherit; color:var(--accent-text); font-weight:700; min-height:44px; border:0; padding:0 8px; background:none; cursor:pointer; text-decoration:none; }
.squad a { display:inline-flex; align-items:center; }
.squad button:disabled { opacity:.55; cursor:default; }
.squad button:hover:not(:disabled),.squad a:hover { background-color:var(--accent-soft); }
.squad button:focus-visible,.squad a:focus-visible { outline:2px solid var(--accent-text); outline-offset:-2px; }
.squad select { color:var(--text-primary); background:var(--arena-surface); min-height:44px; max-width:55%; border:1px solid var(--border); font:inherit; border-radius:8px; padding:0 6px; }
.switch button { flex:1; border-radius:6px; color:var(--text-secondary); white-space:nowrap; padding:0 14px; }
.switch button[aria-pressed=true],.switch button[aria-pressed=true]:hover:not(:disabled) { color:white; background:var(--accent-strong); }
.detail .send-target { max-width:100%; width:100%; margin-top:8px; }
.split { display:grid; grid-template-columns:54% 46%; min-height:0; }
.analysis,.detail { min-width:0; overflow:auto; padding:12px 16px; overscroll-behavior:contain; }
.detail { background:var(--arena-base); border-left:1px solid var(--border); }
.detail:focus { outline:none; }
.return { display:none; }
.squad p { color:var(--text-secondary); margin:6px 0; line-height:1.55; }
.squad .warn { color:var(--eff-weak); }
.status { padding:18px; }
.note,.fill,.source { font-size:var(--fs-xs); }
.fill { min-height:40px; cursor:pointer; }
.fill input { accent-color:var(--accent-strong); width:18px; height:18px; }
.heading .score { font:italic 800 27px/1 var(--arena-numbers); margin:0; }
.heading i,.axis { color:var(--accent-text); }
.heading h3,.analysis>h3 { font-weight:700; line-height:1.4; font-family:inherit; font-size:var(--fs-md); font-style:normal; }
.matrix { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:3px; background:var(--arena-dots),var(--arena-base); border-radius:10px; padding:5px; }
.squad img { width:100%; height:46px; object-fit:contain; }
.squad .axis,.squad .head,.side,.squad .cell { display:grid; place-items:center; min-width:0; border-radius:6px; padding:0; font:italic 800 21px/1 var(--arena-numbers); }
.matrix .current { background:var(--accent-soft); box-shadow:inset 0 -3px var(--arena-track); }
.matrix .side.current { box-shadow:inset 3px 0 var(--arena-track); }
.squad .cell { font-size:18px; min-height:46px; font-style:normal; }
.matrix img { font:11px/1.15 sans-serif; overflow:hidden; }
.squad .cell[aria-pressed=true] { box-shadow:inset 0 0 0 2px var(--text-primary); }
.squad .great,.squad .good { color:var(--eff-resist); background-color:color-mix(in srgb,var(--eff-resist) 13%,var(--arena-base)); }
.squad .awful,.squad .bad { color:var(--eff-weak); background-color:color-mix(in srgb,var(--eff-weak) 13%,var(--arena-base)); }
.squad .awful,.squad .great { background-color:color-mix(in srgb,currentColor 25%,var(--arena-base)); }
.squad .even,.squad .unknown,.empty { background-color:var(--arena-surface); color:var(--text-secondary); }
.squad .unknown { color:var(--text-muted,var(--text-secondary)); }
.legend { flex-wrap:wrap; gap:4px; margin:8px 0; font-weight:700; font-size:var(--fs-xs); }
.legend span,.answer>span:nth-child(2) { padding:3px 5px; border-radius:4px; }
.links { flex-wrap:wrap; }
.verdict { margin-bottom:8px; padding:9px; font-weight:700; border-radius:6px; }
.verdict span { flex:1; text-align:right; font-size:var(--fs-xs); }
.friends { margin-bottom:8px; }
.friends button { flex:1; min-width:0; border-radius:6px; padding:0; }
.friends button[aria-pressed=true],.analysis .result[aria-pressed=true],.analysis .answer[aria-pressed=true] { background:var(--accent-soft); box-shadow:inset 3px 0 var(--arena-track); }
.squad .batch-row,.squad .answer { display:grid; align-items:center; text-align:center; grid-template-columns:minmax(0,2.8fr) repeat(4,minmax(0,1fr)); padding:4px; color:var(--text-primary); border-bottom:1px solid var(--border); width:100%; }
.squad .labels { min-height:34px; font-size:var(--fs-xs); background:var(--arena-surface); color:var(--text-secondary); position:sticky; top:-12px; }
.target { text-align:left; line-height:1.3; }
.batch-row img,.answer img { width:36px; height:38px; flex:none; }
.result>span:last-child { border-radius:6px; }
.squad .answer { grid-template-columns:1fr auto 1fr; gap:6px; }
.draft { display:flex; gap:4px; margin-top:12px; }
.pick-slot { flex:1; text-align:center; min-width:0; font-size:var(--fs-xs); padding-bottom:8px; border-radius:7px; background:var(--arena-base); overflow:hidden; }
.pick-slot b { display:block; background:var(--border); padding:4px; }
.leadTag b { color:white; background:var(--accent-strong); }
.draft img { height:64px; }
h4 { margin:16px 0 6px; }
.squad .test-lead,.squad .unpin { width:100%; background:var(--accent-soft); border-radius:6px; margin-top:6px; }
.squad .advisor { background:var(--accent-soft); border-radius:8px; width:100%; justify-content:center; }
@media(max-width:760px) {
  .controls { padding:6px; gap:5px; }
  .switch { flex:1; min-width:0; }
  .switch button { font-size:12px; padding:0 3px; white-space:normal; line-height:1.2; }
  .squad select { font-size:16px; max-width:65%; }
  .controls .squad-rule { max-width:27%; padding:0 2px; font-size:14px; }
  .split { grid-template-columns:100%; }
  .split:not(.inspecting) .detail,.inspecting .analysis { display:none; }
  .detail,.analysis { padding:8px; border:0; }
  .squad .labels { top:-8px; }

  .squad .answer { gap:2px; }
  .return { display:block; }
  .matrix { gap:2px; padding:2px; }
  .matrix img { height:40px; }
  .squad .cell { min-height:44px; font-size:16px; }
  .legend { gap:3px; }
  .legend span { padding:3px; }
  .batch-row,.answer,.legend { font-size:12px; }
  .target { gap:3px; }
  .batch-row img,.answer img { width:30px; }
  .draft img { height:50px; }
}
@media(max-width:370px) {
  .answer .target { flex-direction:column; text-align:center; }
  .legend { font-size:11px; }
}
</style>
