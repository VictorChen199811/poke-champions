<script setup>
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { calculateTrial, trials } from './trial.js'
import sample from './sample.json'

const { t, locale } = useI18n()
const version = __DAMAGE_VERSION__
const index = ref(0)
const options = reactive({ doubles: true, critical: false, items: true })
const current = computed(() => calculateTrial(sample, index.value, options))
const result = computed(() => current.value.result)
const label = key => t('offlineDamage.' + key)
const name = row => row?.[{ en: 'displayName', ja: 'japaneseName', 'zh-TW': 'chineseName' }[locale.value]] || label('unavailable')
</script>

<template>
  <section class="damage-trial">
    <p class="revision">{{ t('typesPage.version', { version }) }}</p>
    <label class="preset">
      {{ label('preset') }}
      <select v-model="index">
        <option v-for="(trial, i) in trials" :key="i" :value="i">
          {{ i + 1 }}. {{ name(sample.pokemon?.[trial.attacker.pokemon]) }} → {{ name(sample.pokemon?.[trial.defender.pokemon]) }}
        </option>
      </select>
    </label>

    <p v-if="current.error" role="alert">
      {{ t('offlineDamage.missing', { part: label(current.error === 'types' ? 'typeData' : current.error) }) }}
    </p>
    <template v-else>
      <div class="sides">
        <div v-for="side in ['attacker', 'defender']" :key="side">
          <small>{{ label(side) }}</small>
          <strong>{{ name(current[side].pokemon) }}</strong>
          <span>{{ name(sample.abilities[current[side].ability]) }}</span>
          <span v-if="options.items">{{ name(sample.items[current[side].item]) }}</span>
        </div>
      </div>
      <div class="conditions">
        <label v-for="key in ['doubles', 'critical', 'items']" :key="key">
          <input v-model="options[key]" :name="key" type="checkbox">
          {{ label(key) }}
        </label>
      </div>
      <div class="output">
        <div class="move">
          <span class="type-badge" :class="result.moveType">{{ t('pokemon.types.' + result.moveType) }}</span>
          <strong>{{ name(current.move) }}</strong>
        </div>
        <div role="status">
          <small>{{ label('range') }} · {{ label('defender') }} {{ result.hp }} HP</small>
          <div class="range">
            <strong>{{ result.immune ? label('immune') : result.min + '–' + result.max + ' HP' }}</strong>
            <span>{{ result.immune ? '0%' : result.pctMin + '–' + result.pctMax + '%' }}</span>
          </div>
        </div>
        <h2>{{ label('rolls') }}</h2>
        <ol class="rolls">
          <li v-for="(roll, i) in result.rolls" :key="i">{{ roll }}</li>
        </ol>
      </div>
      <p>{{ label('conditions') }}</p>
    </template>
  </section>
</template>

<style scoped>
.damage-trial {
  max-width: 620px;
  margin-inline: auto;
  font-size: var(--fs-sm);
  color: var(--text-secondary);
}
.revision, small { font-size: var(--fs-xs); }
.preset { display: block; margin: 14px 0; }
select {
  display: block; width: 100%; min-height: 48px; margin-top: 5px; padding-inline: 10px;
  background: var(--bg-card); color: var(--text-primary); border: 1px solid var(--border-light);
  border-radius: 10px; font-size: 16px; text-overflow: ellipsis;
}
.sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sides > div { display: grid; align-content: start; gap: 2px; overflow-wrap: anywhere; }
.sides strong, .move strong { color: var(--text-primary); font-size: var(--fs-md); }
.conditions, .range, .move { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.conditions { margin-block: 8px; gap: 0 12px; }
.conditions label { display: flex; align-items: center; gap: 5px; min-height: 44px; cursor: pointer; }
input { width: 17px; height: 17px; accent-color: #ffc942; }
.output {
  padding: 16px; margin-bottom: 12px; border-radius: var(--radius-md);
  border: 1px solid var(--border); background: var(--bg-card); font-variant-numeric: tabular-nums;
}
.move { margin-bottom: 12px; }
.range { color: var(--text-primary); }
.range strong { font-size: var(--fs-xl); color: #ffc942; }
h2 { margin: 14px 0 6px; font-size: var(--fs-sm); }
.rolls { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; list-style: none; }
.rolls li {
  background: var(--bg-glass); border-radius: 5px; color: var(--text-primary);
  line-height: 2.2; text-align: center; font-size: var(--fs-xs);
}
[role=alert] { color: #ffc942; }
@media (max-width: 359px) {
  .rolls { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
</style>
