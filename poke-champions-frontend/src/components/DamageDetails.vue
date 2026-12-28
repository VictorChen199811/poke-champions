<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { damageVariants, describeKo, computeStat, hpBeforeHit } from '../utils/damageInputs'
import { TERRAINS, WEATHERS, STATUS_CONDITIONS } from '../utils/damageCalc'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import DamageMeter from './DamageMeter.vue'

const props = defineProps({
  scenario: { type: Object, required: true },
  result: { type: Object, required: true },
  sides: { type: Array, required: true },
  move: { type: String, required: true },
  immuneText: String,
})
const { t } = useI18n()
const variants = computed(() => damageVariants(props.scenario, props.result))
const standard = computed(() => variants.value[0])
const rows = computed(() => variants.value.map(r => ({
  r, ko: describeKo(r, t)?.text,
  overflow: Math.max(0, Math.round((r.max - hpBeforeHit(r)) / r.hp * 1000) / 10),
  label: variantLabel(r),
})))

function variantLabel(r) {
  if (r.fixed) return 'fixedDamage'
  if (!r.crit) return 'normalHit'
  return variants.value.length === 1 ? 'alwaysCrit' : 'critTitle'
}

function condition(list, id) {
  const entry = list.find(x => x.id === id)
  return entry ? t('damageCalc.' + entry.label) : ''
}
const modifiers = computed(() => {
  const r = standard.value
  const { field, doubles } = props.scenario
  if (r.fixed || r.immune) return []
  return [
    r.stab > 1 && t('damageCalc.metaStab') + ' ×' + r.stab,
    t('damageCalc.metaType') + ' ×' + r.typeMult,
    condition(WEATHERS, field.weather), condition(TERRAINS, field.terrain),
    r.screenApplied && t('damageCalc.metaScreen') + (doubles ? ' ×2/3' : ' ×0.5'),
    r.spread && t('damageCalc.spread'),
    doubles && field.helpingHand && t('damageCalc.helpingHand'),
    doubles && field.friendGuard && t('damageCalc.friendGuard'),
    r.typeBoostActivated && t('damageCalc.metaTypeBoost') + ' ×1.2',
    r.berryActivated && t('damageCalc.metaBerry') + (props.scenario.defender.ability === 'ripen' ? ' ×0.25' : ' ×0.5'),
    r.burnApplied && t('damageCalc.metaBurn') + ' ×0.5',
  ].filter(Boolean)
})

const stats = computed(() => {
  const r = standard.value
  const slug = props.scenario.move.slug
  const atk = slug === 'body-press' ? 'defense' : r.isPhysical ? 'attack' : 'specialAttack'
  const def = r.usesDefense ? 'defense' : 'specialDefense'
  return props.sides.map(({ box, ability, item, source }, i) => {
    const lines = []
    const add = (key, value) => lines.push([t('damageCalc.' + key), value])
    function stat(key, effective, rank) {
      const label = t('pokemon.stats.' + key)
      const value = computeStat(box, key)
      const boost = box.natureBoost[key]
      lines.push([label, value])
      lines.push([t('damageCalc.statPoints', { stat: label }), box.statPoints[key] || 0])
      add('natureShort', t('damageCalc.' + (boost > 0 ? 'natureMultUp' : boost < 0 ? 'natureMultDown' : 'natureMultNeutral')))
      if (rank) add('rank', rank > 0 ? '+' + rank : rank)
      if (effective !== value) add('effectiveStat', effective)
    }
    add('hpPoints', box.statPoints.hp || 0)
    if (!r.immune && !r.fixed) {
      if (slug === 'foul-play') {
        if (i) stat('attack', r.A, box.atkRank)
      } else if (!i) stat(atk, r.A, box.rank)
      if (i) stat(def, r.D, box.rank)
    }
    if (!i && box.hpPct < 100) add('currentHp', r.atkCurHp + ' / ' + props.scenario.attacker.stats.hp)
    if (box.status) add('statusTitle', condition(STATUS_CONDITIONS, box.status))
    add('atkAbilityTitle', i && r.defAbilityIgnored ? t('damageCalc.condAbilityIgnored', { name: ability }) : ability)
    add('itemTitle', item)
    return { lines, source }
  })
})
</script>

<template>
  <div class="breakdown">
    <div class="pair">
      <div v-for="({ box }, i) in sides" :key="i" class="fighter">
        <img :src="getPokemonImageUrl(box.pokemon)" alt="" />
        <div>
          <div class="role">{{ t(i ? 'damageCalc.defender' : 'damageCalc.attacker') }}</div>
          <strong>{{ localizedName(box.pokemon) || box.pokemon.apiName }}</strong>
          <div class="types">
            <span v-for="type in (i ? scenario.defender : scenario.attacker).types" :key="type" class="type-badge" :class="type">{{ t('pokemon.types.' + type) }}</span>
          </div>
        </div>
      </div>
    </div>
    <div class="move">
      <span class="type-badge" :class="result.moveType">{{ t('pokemon.types.' + result.moveType) }}</span>
      <strong>{{ move }}</strong>
      <span>{{ t(result.isPhysical ? 'damageCalc.categoryPhysical' : 'damageCalc.categorySpecial') }}</span>
      <span v-if="result.power" class="power">{{ t('damageCalc.metaPower') }} <b>{{ result.power }}</b></span>
      <span v-if="result.nHits > 1">{{ result.parentalBond ? t('damageCalc.parentalBondHits') : t('damageCalc.hitN', { n: result.nHits }) }}</span>
    </div>
    <div class="totals">
      <b>{{ t('damageCalc.resultTitle') }}</b>
      <span>{{ t('damageCalc.metaHp') }} <b>{{ result.curHp }} / {{ result.hp }}</b></span>
    </div>
    <p v-if="result.immune" class="immune">{{ immuneText }}</p>
    <p v-else-if="!hpBeforeHit(result)" class="immune">{{ t('damageCalc.rockKo') }}</p>
    <template v-else>
      <p v-if="result.srDmg">{{ t('damageCalc.srResult', { dmg: result.srDmg, pct: result.srPct }) }}</p>
      <div v-for="{ r, ko, label, overflow } in rows" :key="label" class="variant" :class="{ critical: r.crit }">
        <div class="range">
          <b>{{ t('damageCalc.' + label) }}</b>
          <strong>{{ r.min === r.max ? r.min : r.min + '–' + r.max }} <small>HP</small></strong>
          <span>{{ r.pctMin === r.pctMax ? r.pctMin : r.pctMin + '–' + r.pctMax }}%</span>
        </div>
        <DamageMeter :result="r" />
        <div class="outcome">
          <span v-if="overflow">{{ t('damageCalc.overflowPct', { pct: overflow }) }}</span>
          <b v-if="ko">{{ ko }}</b>
        </div>
        <p v-if="r.nHits > 1">{{ t('damageCalc.perHit') }} {{ r.hitRolls.map(h => h[0] + '–' + h[15]).join(' / ') }}</p>
        <p v-if="r.crit && (r.A !== standard.A || r.D !== standard.D)">{{ t('damageCalc.metaAtk') }} {{ r.A }} · {{ t('damageCalc.metaDef') }} {{ r.D }}</p>
      </div>
      <p v-if="!result.fixed && !result.crit && rows.length === 1">{{ t('damageCalc.critBlocked') }}</p>
    </template>
    <div class="pair builds">
      <section v-for="({ lines, source }, i) in stats" :key="i">
        <h3>{{ t(i ? 'damageCalc.defender' : 'damageCalc.attacker') }} <small v-if="source">{{ t('quickCalc.' + source) }}</small></h3>
        <dl>
          <div v-for="([label, value], j) in lines" :key="j"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
        </dl>
      </section>
    </div>
    <section v-if="modifiers.length" class="modifiers">
      <h3>{{ t('damageCalc.activeConditions') }}</h3>
      <span v-for="text in modifiers" :key="text">{{ text }}</span>
      <p v-if="standard.screenApplied && rows.length > 1">{{ t('damageCalc.critScreen') }}</p>
    </section>
  </div>
</template>

<style scoped>
.breakdown {
  color: var(--text-secondary); background: var(--arena-surface);
  font-size: var(--fs-sm); font-variant-numeric: tabular-nums; line-height: 1.45;
  padding: 18px 20px; overflow-wrap: anywhere;
}
b, strong, h3, dd { color: var(--text-primary); }
strong { font-size: var(--fs-lg); font-weight: 800; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.fighter, .types, .move, .range, .totals, .outcome, dl div, .modifiers { display: flex; align-items: center; gap: 4px 8px; flex-wrap: wrap; }
.fighter { flex-wrap: nowrap; }
.fighter img { width: 68px; height: 68px; object-fit: contain; }
.role, h3 { font-size: var(--fs-sm); font-weight: 750; color: var(--side-enemy); }
.pair > :last-child :is(.role, h3) { color: var(--side-ally); }
.types { margin-top: 4px; gap: 4px; }
.type-badge { min-width: 42px; justify-content: center; padding: 2px 8px; border-radius: 5px; letter-spacing: normal; }
.move { margin-block: 16px; background: var(--bg-glass); padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border-light); }
.power { margin-left: auto; }
.totals, dl div { justify-content: space-between; }
.totals > b { font-size: var(--fs-md); }
.variant { margin-top: 10px; }
.range { align-items: baseline; margin-bottom: 6px; }
.range strong { margin-left: auto; font-size: var(--fs-xl); line-height: 1.1; }
.range small { font-size: var(--fs-xs); font-weight: 600; }
.range span { font-weight: 650; }
.outcome { margin-top: 4px; font-size: var(--fs-xs); }
.outcome b { margin-left: auto; color: var(--success); font-size: var(--fs-sm); }
.critical .outcome b { color: var(--warning); }
.builds, .modifiers { border-top: 1px solid var(--border-light); padding-top: 12px; margin-top: 14px; }
.builds { gap: 0; }
.builds section:first-child { padding-right: 14px; }
.builds section + section { padding-left: 14px; border-left: 1px solid var(--border-light); }
small { color: var(--text-secondary); font-weight: 500; }
dl div { margin-top: 4px; align-items: baseline; }
dd { margin-left: auto; font-weight: 650; text-align: right; }
.modifiers h3 { color: var(--text-secondary); font-size: var(--fs-xs); }
.modifiers span { background: var(--bg-secondary); padding: 3px 7px; font-size: var(--fs-xs); border-radius: 5px; }
p { font-size: var(--fs-xs); margin-top: 4px; }
.immune { font-size: var(--fs-md); color: var(--text-primary); }
@media(max-width: 520px) {
  .breakdown { padding: 14px; }
  .range { column-gap: 6px; }
  .pair:not(.builds) { gap: 8px; }
  .fighter { gap: 3px; }
  .fighter img { width: 13vw; height: 15vw; }
  .role, .type-badge { font-size: var(--fs-xs); }
  .type-badge { padding: 2px 5px; min-width: 32px; }
  strong { font-size: var(--fs-md); }
  .move { padding: 8px; margin-block: 12px; }
  .builds section:first-child { padding-right: 10px; }
  .builds section + section { padding-left: 10px; }
  dl div { gap: 2px 4px; }
}
@media(max-width: 365px) {
  .breakdown { padding: 10px; font-size: 13px; }
  .fighter { flex-direction: column; align-items: center; text-align: center; }
  .types { justify-content: center; }
  .range strong { font-size: var(--fs-lg); }
  .range small { display: none; }
}
</style>
