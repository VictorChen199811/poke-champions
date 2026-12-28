<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DamageMeter from './DamageMeter.vue'
import PokemonPicker from './ui/PokemonPicker.vue'
import { useQuickDamage } from '../composables/useQuickDamage'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { comparePokemonByFormId } from '../utils/pokemonSort'
import { describeKo, moveSlug, moveTypeName, normalizeTypesFromPokemon, hpBeforeHit } from '../utils/damageInputs'
import { calculateMatchup, fillOpponents } from '../utils/quickDamage'
import { METAROLL_SOURCE } from '../api/vgcMeta'
import { useLocalePath } from '../composables/useLocalePath'

const props = defineProps({
  batch: Boolean, field: { type: Object, required: true }, roster: { type: Array, required: true },
  members: { type: Array, required: true }, initialAttack: Object, initialTarget: Object, advancedSource: Object,
})
const emit = defineEmits(['edit', 'inspect'])
const { t } = useI18n()
const { localePath } = useLocalePath()
const attack = ref(props.initialAttack || null)
const team = ref(null)
const slots = ref([props.initialTarget || null, null, null, null, null, null])
const targets = computed(() => props.batch ? slots.value.slice() : [slots.value[0]])
const filled = computed(() => targets.value.filter(Boolean).length)
const picker = ref(null)
const roster = computed(() => [...props.roster].sort(comparePokemonByFormId))
const {
  suggestions, noRank, busy, partial, retry, current, choices, chosen, selected, shortlist, source,
} = useQuickDamage(props, attack, team, targets)

function name(p) {
  if (typeof p === 'string') return p
  return localizedName(p) || p?.apiName || p?.name || ''
}
function setAttack(p, member = null) {
  attack.value = p
  team.value = member
}
function setTarget(index, p) {
  // Keep batch slots distinct when replacing the first target in quick mode.
  const prev = slots.value[index]
  if (p && !props.batch) {
    const other = slots.value.findIndex(x => x?.apiName === p.apiName)
    if (other > 0) slots.value[other] = prev
  }
  slots.value[index] = p
}
function choose(p) {
  if (picker.value === -1) setAttack(p)
  else setTarget(picker.value, p)
  picker.value = null
}
function duplicate(p) {
  return props.batch && picker.value !== -1 && slots.value.some((x, i) => i !== picker.value && x?.apiName === p.apiName)
    ? t('quickCalc.duplicate') : ''
}
function swap() {
  const prev = attack.value
  setAttack(slots.value[0])
  setTarget(0, prev)
}
function fromTeam(index) {
  const member = props.members[index]
  if (!member?.pokemon) return
  setAttack(props.roster.find(p => p.apiName === member.pokemon.apiName) || member.pokemon, member)
}
const teamOptions = computed(() => props.members.map((member, i) => ({ member, i })).filter(x => x.member?.pokemon))
const shortcuts = computed(() => {
  if (attack.value && filled.value) return []
  return suggestions.value.filter(p => !attack.value || !targets.value.some(x => x?.apiName === p.apiName)).slice(0, 6)
})
function shortcut(p) {
  if (!attack.value) setAttack(p)
  else setTarget(0, p)
}

function makeRow(i, move) {
  const profile = current.value.targets[i]
  const saved = current.value.attacker.custom
  const custom = saved?.move === moveSlug(move) ? saved : null
  const result = calculateMatchup(current.value.attacker.box, profile.box, move, props.field, custom)
  const ko = describeKo(result, t)
  return { profile, move, result, ko, i, custom }
}
const rows = computed(() => {
  if (!current.value?.attacker || !selected.value || !filled.value) return []
  if (props.batch) return current.value.targets.flatMap((p, i) => p ? [makeRow(i, selected.value)] : [])
  return shortlist.value.map(move => makeRow(0, move))
})
const profiles = computed(() => current.value ? [current.value.attacker, ...current.value.targets].filter(Boolean) : [])
const details = ref(false)
function openResult(row, inspect = true) {
  const { attacker, learnset } = current.value
  const match = { attack: attacker.box, target: row.profile.box, move: row.move, learnset, custom: row.custom }
  if (!inspect || !row.result) return emit('edit', match)
  emit('inspect', { ...match, result: row.result, profiles: [attacker, row.profile] })
}
defineExpose({
  openSelection() {
    const row = rows.value.find(r => r.move === selected.value)
    if (!row) return false
    openResult(row, false)
    return true
  },
})
function pointText(box) {
  return Object.entries(box.statPoints).filter(([, v]) => v > 0).map(([k, v]) => t('pokemon.stats.' + k) + ' ' + v).join(' · ')
}
function outcome(row) {
  if (!row.result) return t('quickCalc.unknown')
  if (row.result.immune) return t(row.result.immuneReason === 'fail' ? 'damageCalc.immuneFail' : 'quickCalc.immune')
  if (!hpBeforeHit(row.result)) return t('damageCalc.rockKo')
  return row.ko?.text || t('quickCalc.unknown')
}
watch(() => props.batch, () => { picker.value = null })
</script>

<template>
  <section class="quick-panel" :aria-label="t(batch ? 'quickCalc.batch' : 'quickCalc.quick')">
    <div class="duel" :class="{ batch }">
      <button type="button" class="fighter atk" @click="picker = -1">
        <span class="portrait">
          <img fetchpriority="high" v-if="attack" :src="getPokemonImageUrl(attack)" alt="" />
          <span v-else class="material-symbols-rounded" translate="no" aria-hidden="true">add</span>
        </span>
        <span class="fighter-text">
          <span class="side"><span class="material-symbols-rounded" aria-hidden="true" translate="no">swords</span>{{ t('damageCalc.attacker') }}</span>
          <b>{{ attack ? name(attack) : t('damageCalc.selectPokemon') }}</b>
          <span v-if="attack" class="types">
            <span v-for="type in normalizeTypesFromPokemon(attack)" :key="type" class="type-badge" :class="type">{{ t('pokemon.types.' + type) }}</span>
          </span>
          <small v-if="team">{{ t(team.custom ? 'quickCalc.advanced' : 'quickCalc.team') }}</small>
        </span>
      </button>
      <button v-if="!batch" type="button" class="versus" :disabled="!attack && !slots[0]" :aria-label="t('damageCalc.swap')" :title="t('damageCalc.swap')" @click="swap">
        VS<span class="material-symbols-rounded" translate="no" aria-hidden="true">swap_horiz</span>
      </button>
      <span v-else class="versus" aria-hidden="true">VS</span>
      <button v-if="!batch" type="button" class="fighter def" @click="picker = 0">
        <span class="portrait">
          <img fetchpriority="high" v-if="slots[0]" :src="getPokemonImageUrl(slots[0])" alt="" />
          <span v-else class="material-symbols-rounded" translate="no" aria-hidden="true">add</span>
        </span>
        <span class="fighter-text">
          <span class="side"><span class="material-symbols-rounded" aria-hidden="true" translate="no">shield</span>{{ t('damageCalc.defender') }}</span>
          <b>{{ slots[0] ? name(slots[0]) : t('damageCalc.selectPokemon') }}</b>
          <span v-if="slots[0]" class="types">
            <span v-for="type in normalizeTypesFromPokemon(slots[0])" :key="type" class="type-badge" :class="type">{{ t('pokemon.types.' + type) }}</span>
          </span>
        </span>
      </button>
      <div v-else class="targets">
        <div class="line">
          <b>{{ t('damageCalc.defender') }} {{ filled }}/6</b>
          <button type="button" class="link" :disabled="!suggestions.length || filled === 6" @click="slots = fillOpponents(slots, suggestions)">
            {{ t('quickCalc.fill') }}
          </button>
          <button v-if="filled" type="button" class="link" @click="slots = Array(6).fill(null)">{{ t('common.clear') }}</button>
        </div>
        <div class="slots">
          <div v-for="(p, i) in slots" :key="i" class="slot">
            <button type="button" class="slot-pick" :aria-label="t('damageCalc.defender') + ' ' + (i+1) + ' ' + (p ? name(p) : t('damageCalc.selectPokemon'))" @click="picker = i">
              <img v-if="p" :src="getPokemonImageUrl(p)" alt="" />
              <span v-else class="material-symbols-rounded" aria-hidden="true" translate="no">add</span>
              <span>{{ p ? name(p) : '0' + (i+1) }}</span>
            </button>
            <button v-if="p" type="button" class="remove" :aria-label="t('common.remove') + ' ' + name(p)" @click="setTarget(i, null)">
              <span class="material-symbols-rounded" aria-hidden="true" translate="no">close</span>
            </button>
          </div>
        </div>
      </div>
    </div>
    <div v-if="teamOptions.length || advancedSource" class="team-options">
      <button v-if="advancedSource" class="link" type="button" @click="setAttack(advancedSource.pokemon, advancedSource)">
        {{ t('quickCalc.useAdvanced', { name: name(advancedSource.pokemon) }) }}
      </button>
      <select v-if="teamOptions.length" id="quick-team" :aria-label="t('quickCalc.pickTeam')" :value="members.indexOf(team)" @change="fromTeam(Number($event.target.value))">
        <option disabled value="-1">{{ t('quickCalc.pickTeam') }}</option>
        <option v-for="{ member, i } in teamOptions" :key="i" :value="i">{{ name(member.pokemon) }}</option>
      </select>
    </div>
    <section v-if="shortcuts.length" class="suggestions">
      <h2>{{ t('quickCalc.popular', { side: t(attack ? 'damageCalc.defender' : 'damageCalc.attacker') }) }}</h2>
      <div class="picks">
        <button v-for="p in shortcuts" :key="p.apiName" type="button" @click="shortcut(p)">
          <img :src="getPokemonImageUrl(p)" alt="" /><span>{{ name(p) }}</span>
        </button>
      </div>
    </section>
    <div v-if="attack && choices.length" class="move-bar">
      <div class="line">
        <h2>{{ t(!current.count ? 'quickCalc.byPower' : team?.custom ? 'quickCalc.advanced' : team ? 'quickCalc.teamMoves' : 'quickCalc.moves') }}</h2>
        <select class="move-select" :value="moveSlug(selected)" :aria-label="t('damageCalc.selectMove')" @change="chosen = $event.target.value">
          <option v-for="m in choices" :key="moveSlug(m)" :value="moveSlug(m)">{{ name(m) }}</option>
        </select>
      </div>
      <div class="moves">
        <button v-for="m in shortlist" :key="moveSlug(m)" type="button" :aria-pressed="selected === m" @click="chosen = moveSlug(m)">
          <span class="type-badge" :class="moveTypeName(m)">{{ t('pokemon.types.' + moveTypeName(m)) }}</span>
          {{ name(m) }}
        </button>
      </div>
    </div>

    <p v-if="busy" class="notice" role="status">{{ t('common.loading') }}</p>
    <p v-else-if="partial || noRank || (attack && !choices.length)" class="notice" role="status">
      {{ t(attack && !choices.length ? 'quickCalc.noMoves' : 'quickCalc.missing') }}
      <button class="link" type="button" @click="retry++">{{ t('quickCalc.retry') }}</button>
    </p>
    <section v-if="rows.length" class="results" aria-live="polite">
      <div class="line">
        <h2>{{ batch ? name(selected) : t('damageCalc.damageRange') }}</h2>
        <small>{{ t('quickCalc.editHint') }}</small>
      </div>
      <button v-for="row in rows" :key="row.i + moveSlug(row.move)" type="button" class="result" :class="{ marked: !batch && selected === row.move }" :aria-haspopup="row.result ? 'dialog' : undefined" @click="openResult(row)">
        <span class="result-name">
          <img v-if="batch" :src="getPokemonImageUrl(row.profile.box.pokemon)" alt="" />
          <span v-else class="type-badge" :class="row.result?.moveType">{{ t('pokemon.types.' + (row.result?.moveType || moveTypeName(row.move))) }}</span>
          <b>{{ batch ? name(row.profile.box.pokemon) : name(row.move) }}</b>
        </span>
        <span v-if="row.result" class="range">
          <strong>{{ row.result.pctMin }}–{{ row.result.pctMax }}%</strong>
          <small><template v-if="row.result.crit">{{ t('damageCalc.critTitle') }} · </template>{{ row.result.min }}–{{ row.result.max }} HP</small>
          <DamageMeter class="track" :result="row.result" />
        </span>
        <span class="outcome" :class="{ knockout: row.ko?.level === 'sure' && row.result.ko.hits === 1, chance: row.ko?.level === 'chance' }">{{ outcome(row) }}</span>
        <span class="material-symbols-rounded arrow" translate="no" aria-hidden="true">chevron_right</span>
      </button>
    </section>
    <p v-if="rows.length" class="footnote">{{ t('quickCalc.limits') }}</p>
    <details v-if="profiles.length" class="profiles" :open="details" @toggle="details = $event.target.open">
      <summary>{{ t('quickCalc.assumptions') }} · {{ profiles.some(p => p.source === 'estimate') ? t('quickCalc.estimate') : t('damageCalc.levelTag', { level: 50 }) }}</summary>
      <div v-for="(p,i) in profiles" :key="i" class="profile">
        <b>{{ name(p.box.pokemon) }}</b>
        <span>{{ t('quickCalc.' + p.source) }}</span>
        <span>{{ p.nature ? t('pokemon.natures.' + p.nature) : t('quickCalc.advanced') }} · {{ pointText(p.box) }}</span>
        <span>{{ name(p.ability) || t('quickCalc.noAbility') }} · {{ name(p.held) || t('damageCalc.itemNone') }}{{ p.box.item === 'other-item' ? ' · ' + t('quickCalc.unsupported') : '' }}</span>
      </div>
    </details>
    <p class="footnote">
      {{ t(team?.custom ? 'quickCalc.customNote' : 'quickCalc.note') }}
      <router-link :to="{ path: localePath('/meta'), query: { mode: field.format === 'singles' ? 'single' : 'double' } }">{{ source || t('vgcMetaPage.title') }}</router-link>
      <template v-if="field.format === 'doubles'"> · <a :href="METAROLL_SOURCE.url" target="_blank" rel="noopener noreferrer">MetaRoll</a></template>
    </p>
    <PokemonPicker :open="picker !== null" :title="t(picker === -1 ? 'damageCalc.attacker' : 'damageCalc.defender')" :pokemon="roster"
      :disabled-reason="duplicate" @select="choose" @close="picker = null" />
  </section>
</template>

<style scoped>
.quick-panel { margin-bottom: 24px; font-size: var(--fs-sm); }
button, select { color: var(--text-primary); background: transparent; font: inherit; font-weight: 700; cursor: pointer; }
button:disabled { opacity: .55; cursor: default; }
button:not(:disabled):hover { border-color: var(--accent-text); }
.duel {
  position: relative; display: grid; gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr));
  background: var(--arena-base); border-radius: var(--radius-md);
}
.fighter, .targets {
  position: relative; display: flex; align-items: center; justify-content: center; gap: 24px;
  padding: 20px 32px; min-height: 180px; border-radius: var(--radius-md);
  border: 1px solid var(--border-light); border-top: 4px solid var(--side);
  background: linear-gradient(114deg, color-mix(in srgb, var(--side) 16%, transparent) 0 33%, transparent 33% 35%, color-mix(in srgb, var(--side) 12%, transparent) 35% 36%, transparent 36%),
    var(--arena-dots), var(--arena-surface);
}
.atk { --side: var(--side-enemy-solid); }
.def, .targets { --side: var(--side-ally-solid); }
.def { flex-direction: row-reverse; background: linear-gradient(114deg, transparent 64%, color-mix(in srgb, var(--side) 12%, transparent) 64% 65%, transparent 65% 67%, color-mix(in srgb, var(--side) 16%, transparent) 67%), var(--arena-dots), var(--arena-surface); }
.portrait {
  display: grid; place-items: center; width: 116px; aspect-ratio: 1; border-radius: 50%; flex: none;
  border: 2px solid color-mix(in srgb, var(--side) 44%, transparent);
  background: linear-gradient(transparent 47%, var(--border-light) 47% 53%, transparent 53%), var(--arena-base);
}
.portrait img { width: 100%; height: 100%; object-fit: contain; }
.portrait span { font-size: 36px; color: var(--side); }
.fighter-text { display: grid; justify-items: start; gap: 4px; text-align: left; overflow-wrap: anywhere; }
.types { display: flex; gap: 4px; flex-wrap: wrap; }
.fighter-text b { font-size: var(--fs-xl); line-height: 1.25; font-weight: 900; }
.side { display: inline-flex; align-items: center; gap: 5px; color: var(--text-secondary); }
.side span { color: var(--side); font-size: 19px; }
.versus {
  position: absolute; z-index: 1; top: 50%; left: 50%; transform: translate(-50%, -50%) skew(-9deg);
  display: grid; place-content: center; background: var(--arena-base); border: 1px solid var(--border-light);
  height: 68px; width: 56px; border-radius: 10px; font: italic 900 30px/1 var(--arena-numbers);
}
.versus span { color: var(--accent-text); }
.line, .team-options { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.line > :first-child { margin-right: auto; }
.targets { padding: 10px 14px 16px 34px; display: block; background: var(--arena-surface); }
.link { min-height: 44px; color: var(--accent-text); }
.slots, .picks { display: grid; gap: 6px; grid-template-columns: repeat(6, minmax(0, 1fr)); }
.slot { position: relative; min-width: 0; }
.slot-pick, .picks button, .moves button {
  display: flex; align-items: center; justify-content: center; border-radius: var(--radius-sm);
  border: 1px solid var(--border-light); background: var(--arena-surface);
  gap: 6px; overflow-wrap: anywhere; min-height: 48px;
}
.slot-pick { background: var(--arena-base); width: 100%; height: 100%; flex-direction: column; font-size: var(--fs-xs); padding: 14px 2px 6px; min-height: 100px; }
.slot-pick img, .picks img { width: 52px; max-width: 100%; aspect-ratio: 1; object-fit: contain; }
.slot-pick .material-symbols-rounded { color: var(--info); }
.remove { position: absolute; top: -7px; right: -5px; width: 36px; height: 36px; display: grid; place-items: center; }
.remove span { font-size: 16px; background: var(--arena-surface); border-radius: 50%; padding: 3px; border: 1px solid var(--border-light); }
.team-options { margin-top: 12px; }
.suggestions, .move-bar, .results { margin-top: 20px; }
h2 { font-size: var(--fs-lg); line-height: 1.35; font-weight: 800; }
.picks, .moves { margin-top: 10px; }
.picks button { padding: 8px; }
.moves { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.moves button { padding: 8px; }
.moves button[aria-pressed=true] { background: var(--accent-soft); border-color: var(--accent-text); }
.type-badge { padding: 3px 8px; font-size: var(--fs-xs); flex: none; }
select { max-width: 100%; min-height: 44px; padding: 6px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-light); background: var(--arena-surface); }
small, .notice, .footnote { color: var(--text-secondary); font-size: var(--fs-sm); }
.notice, .footnote { margin-top: 16px; }
.footnote { line-height: 1.65; max-width: 85ch; font-size: var(--fs-xs); }
.footnote a { color: var(--accent-text); text-decoration: underline; }
.results .line { margin-bottom: 10px; }
.result {
  width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr) 22px;
  gap: 8px 18px; align-items: center; padding: 12px 16px; background: var(--arena-surface);
  border: 1px solid var(--border); border-radius: var(--radius-sm); margin-bottom: 6px; text-align: left;
}
.marked { box-shadow: inset 4px 0 var(--arena-track); }
.result-name { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.result-name img { width: 52px; height: 52px; object-fit: contain; }
.result-name b { font-size: var(--fs-md); }
.range { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; justify-content: space-between; }
.range strong { font: italic 800 26px/1 var(--arena-numbers); }
.range small { font-weight: 500; font-variant-numeric: tabular-nums; }
.track { width: 100%; height: 8px; }
.outcome { justify-self: end; text-align: right; color: var(--text-secondary); }
.knockout { color: var(--success); }
.chance { color: var(--warning); }
.arrow { color: var(--text-muted); }
.profiles { margin-top: 16px; border-block: 1px solid var(--border-light); }
summary { cursor: pointer; padding: 12px 0; font-weight: 700; }
.profile { display: grid; grid-template-columns: 1fr 1fr 2fr 2fr; padding: 12px; gap: 8px; border-top: 1px solid var(--border); overflow-wrap: anywhere; }
@media (max-width: 1000px) {
  .duel.batch { grid-template-columns: 1fr; }
  .batch .versus { display: none; }
  .targets { padding: 6px 10px 10px; }
  .batch .fighter { flex-direction: row; min-height: 90px; padding: 10px; }
  .batch .portrait { width: 70px; }
  .picks button { flex-direction: column; gap: 2px; }
  .fighter { gap: 12px; }
  .portrait { width: 84px; }
  .profile { grid-template-columns: 1fr 1fr; }
  .moves { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 680px) {
  .duel { gap: 8px; }
  .fighter { flex-direction: column; gap: 4px; padding: 8px; min-height: 148px; }
  .types { justify-content: center; }
  .fighter-text { justify-items: center; text-align: center; }
  .fighter-text b { font-size: var(--fs-md); }
  .portrait { width: 66px; }
  .versus { width: 44px; height: 54px; font-size: 22px; }
  .batch .fighter-text { justify-items: start; text-align: left; }
  .remove { width: 44px; height: 44px; top: -5px; right: -5px; }
  .slots, .picks { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slot-pick { min-height: 70px; gap: 1px; padding: 12px 3px 4px; }
  .slot-pick img { width: 44px; }
  .picks button { padding: 5px 3px; font-size: var(--fs-xs); }
  .moves button { padding: 6px; gap: 4px; flex-wrap: wrap; }
  .type-badge { font-size: 11px; padding: 3px 6px; }
  .move-select { max-width: 52%; }
  .line { gap: 4px 8px; }
  .line h2, .suggestions h2 { font-size: var(--fs-md); }
  .result { grid-template-columns: minmax(0, 1fr) auto 14px; padding: 10px; gap: 5px; }
  .result-name { gap: 6px; }
  .result-name b { font-size: var(--fs-sm); }
  .result-name img { width: 36px; height: 36px; }
  .range { display: contents; }
  .range strong { font-size: 22px; justify-self: end; }
  .track { grid-row: 2; grid-column: 1 / 3; height: 7px; }
  .range small { grid-row: 3; grid-column: 1; font-size: var(--fs-xs); }
  .outcome { grid-row: 3; grid-column: 2; font-size: var(--fs-xs); max-width: 43vw; }
  .arrow { grid-row: 1 / 4; grid-column: 3; font-size: 18px; }
  .profile { padding-inline: 0; }
}
@media (max-width: 359px) {
  .result-name img { width: 26px; height: 26px; }
  .result-name { gap: 4px; }
  .result-name b { font-size: var(--fs-xs); }
  .range strong { font-size: 20px; }
}
</style>
