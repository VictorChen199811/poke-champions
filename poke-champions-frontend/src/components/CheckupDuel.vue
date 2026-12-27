<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { damageQuery } from '../utils/checkupBattle'
import { formatKoPercent } from '../utils/damageCalc'
import { STAT_KEYS } from '../composables/useTeamStore'

const props = defineProps({ duel:{ type:Object, required:true }, compact:Boolean })
const { t,te } = useI18n()
const { localePath } = useLocalePath()
const label = obj => localizedName(obj) || obj?.name || obj?.apiName || obj || '—'
const moveLabel = move => label(move) + (move?.suggested ? ' *' : '')
const loadout = profile => [profile.member.ability,profile.member.heldItem].map(label).join(' · ')
const order = computed(() => props.duel.order === 0 ? 'tie' : props.duel.order > 0 ? 'faster' : 'slower')
const speedLink = computed(() => ({ path:localePath('/speed-compare'),query:{
  ally:props.duel.own.box.pokemon.apiName, foes:props.duel.foe.box.pokemon.apiName,
  matchup:[props.duel.speed,props.duel.rival,props.duel.rule].join(','),
} }))
const lines = computed(() => ['attack','incoming'].map(key => {
  const hit = props.duel[key]
  if (!hit) return { key }
  const r = hit.result
  const outcome = r.immune ? t('duel.immune') : hit.endure ? t('duel.endure') :
    hit.chance === 1 ? t('duel.ko') : hit.chance > 0 ? t('duel.roll',{p:formatKoPercent(hit.chance)}) :
      key === 'incoming' ? t('duel.tank') : ''
  return { key,hit,r,outcome,link:{path:localePath('/damage-calc'),query:damageQuery(hit)} }
}))
function profileLine(p) {
  const nature = te('pokemon.natures.' + p.nature) ? t('pokemon.natures.' + p.nature) : p.nature
  const spread = STAT_KEYS.filter(k => p.box.statPoints[k]).map(k => t('pokemon.stats.'+k) + ' ' + p.box.statPoints[k])
  return [nature,...spread].join(' · ')
}
</script>

<template>
  <div class="duel" :class="{compact}">
    <div v-if="!compact" class="rivals">
      <div v-for="(profile,i) in [duel.own,duel.foe]" :key="i" class="rival">
        <img :src="getPokemonImageUrl(profile.box.pokemon)" alt="">
        <strong>{{ label(profile.box.pokemon) }}</strong>
        <small>{{ loadout(profile) }}</small>
      </div>
      <i aria-hidden="true">VS</i>
    </div>
    <div v-else class="loadout">{{ label(duel.own.box.pokemon) }} · {{ loadout(duel.own) }}</div>
    <router-link :to="speedLink" class="speeds" :class="order" :title="t('nav.speedCompare')">
      <b>{{ duel.speed }}</b>
      <span><span translate="no" class="material-symbols-rounded" aria-hidden="true">speed</span>
        {{ t('duel.' + order) }} ↗</span>
      <b>{{ duel.rival }}</b>
    </router-link>
    <div v-for="line in lines" :key="line.key" class="hit" :class="line.key">
      <router-link v-if="line.hit" :to="line.link" class="damage-link" :title="t('nav.damageCalc')">
        <div class="hit-label">
          <span>{{ t('duel.' + line.key) }} · {{ moveLabel(line.hit.move) }}<template v-if="line.r.nHits > 1"> ×{{ line.r.nHits }}</template></span>
          <b>{{ line.r.pctMin }}–{{ line.r.pctMax }}% ↗</b>
        </div>
        <div class="track" aria-hidden="true">
          <span :style="{ width:Math.min(100,line.r.pctMax)+'%' }"></span>
          <b :style="{ width:Math.min(100,line.r.pctMin)+'%' }"></b>
        </div>
        <div class="hit-detail">
          <span>{{ line.r.min }}–{{ line.r.max }} / {{ line.r.hp }} HP</span>
          <b>{{ line.outcome }}</b>
        </div>
      </router-link>
      <p v-else class="unavailable">{{ t('duel.' + line.key) }} · {{ t('duel.noMove') }}</p>
    </div>
    <details>
      <summary>{{ t('duel.sets') }}</summary>
      <div v-for="(profile,i) in [duel.own,duel.foe]" :key="i" class="set">
        <strong>{{ label(profile.box.pokemon) }} · {{ t('duel.' + profile.source) }}</strong>
        <div>{{ loadout(profile) }}</div>
        <div>{{ profileLine(profile) }}</div>
        <div>{{ profile.member.moves.map(moveLabel).join(' · ') || '—' }}</div>
      </div>
    </details>
  </div>
</template>

<style scoped>
.duel { color:var(--text-primary); line-height:1.42; overflow-wrap:anywhere; }
.rivals { display:grid; grid-template-columns:1fr 1fr; position:relative; background:var(--arena-dots),var(--arena-base); border-radius:10px 10px 0 0; }
.rival { display:flex; flex-direction:column; align-items:center; text-align:center; padding:8px 6px; min-width:0; }
.rival img { width:70px; height:66px; object-fit:contain; }
.rival small,.loadout { color:var(--text-secondary); font-size:var(--fs-xs); }
.rivals i { position:absolute; left:50%; top:38%; transform:translate(-50%,-50%) skew(-12deg); background:var(--arena-track); color:#fff; font:italic 800 22px/28px var(--arena-numbers); padding:0 7px; border-radius:4px; }
.duel a { text-decoration:none; color:inherit; }
.duel :focus-visible { outline:2px solid var(--accent-text); outline-offset:-2px; }
.duel a:hover,summary:hover { background:var(--accent-soft); }
.speeds { display:grid; grid-template-columns:1fr auto 1fr; min-height:44px; align-items:center; text-align:center; background:var(--arena-base); border-bottom:2px solid var(--border); }
.speeds span { display:flex; align-items:center; gap:4px; font-weight:700; }
.speeds b { font:italic 800 26px/1 var(--arena-numbers); }
.speeds.faster b:first-child,.speeds.slower b:last-child { color:var(--eff-resist); }
.hit { --gauge:var(--eff-resist); }
.hit.incoming { --gauge:var(--eff-weak); }
.damage-link { display:block; padding:10px 3px 6px; }
.hit-label,.hit-detail { display:flex; align-items:baseline; justify-content:space-between; gap:6px; font-variant-numeric:tabular-nums; }
.hit-label b { white-space:nowrap; color:var(--gauge); }
.hit-detail,.set,.unavailable { font-size:var(--fs-xs); color:var(--text-secondary); }
.hit-detail b { color:var(--text-primary); text-align:right; }
.track { position:relative; overflow:hidden; height:8px; background:var(--border); border-radius:4px; margin:5px 0; }
.track span,.track b { background:var(--gauge); position:absolute; inset:0 auto 0 0; }
.track span { opacity:.46; }
.track::after { content:''; position:absolute; inset:0; background:repeating-linear-gradient(90deg,transparent 0 calc(25% - 2px),var(--arena-surface) calc(25% - 2px) 25%); }
.unavailable { padding:12px 4px; }
summary { line-height:44px; min-height:44px; color:var(--accent-text); cursor:pointer; font-weight:700; }
.set { margin:0 0 10px; }
.set strong { color:var(--text-primary); }
.compact { font-size:var(--fs-xs); margin-top:6px; }
.compact .speeds { margin-top:5px; border-radius:6px; border:0; }
.compact .speeds b { font-size:22px; }
.compact .track { height:5px; }
.compact .damage-link { padding:5px 2px; }
@media(max-width:390px) {
  .hit-label,.hit-detail { font-size:12px; }
  .rival img { width:60px; height:54px; }
}
</style>
