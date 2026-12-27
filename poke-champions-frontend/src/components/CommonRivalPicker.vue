<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { normalizeBattleMode, METAROLL_SOURCE } from '../api/vgcMeta'
import { useCommonRivals } from '../composables/useCommonRivals'
import { useRivalSpreads } from '../composables/useRivalSpreads'
import BaseButton from './ui/BaseButton.vue'
import BattleModeSwitch from './ui/BattleModeSwitch.vue'
import PokemonPicker from './ui/PokemonPicker.vue'

const props = defineProps({
  roster: { type: Array, required: true },
  format: { type: String, required: true },
})
const emit = defineEmits(['select'])
const { t } = useI18n()
const mode = ref(null)
const { ranked, suggestions, ranks, source, loading, retry, noRank } =
  useCommonRivals(computed(() => props.roster), mode)

const profiles = useRivalSpreads(suggestions, mode)
function pending(p) {
  return profiles.has(p.apiName) ? '' : t('common.loading')
}
function open() {
  mode.value = ranked ? normalizeBattleMode(props.format) : 'double'
}
function choose(p) {
  const profile = profiles.get(p.apiName)
  if (!profile) return
  mode.value = null
  emit('select', p, profile)
}
</script>

<template>
  <BaseButton class="common-rivals" icon="trending_up" aria-haspopup="dialog" @click="open">
    {{ t('planner.commonRivals') }}
  </BaseButton>
  <PokemonPicker :open="!!mode" :title="t('planner.commonRivals')" :pokemon="suggestions" :disabled-reason="pending"
    @select="choose" @close="mode = null">
    <template #toolbar>
      <div class="rank-toolbar">
        <BattleModeSwitch v-if="ranked" v-model="mode" />
        <span v-else>{{ t('vgcMetaPage.modeDouble') }}</span>
        <small>{{ source }}</small>
      </div>
      <p v-if="mode === 'double'" class="spread-note">
        <a :href="METAROLL_SOURCE.url" target="_blank" rel="noopener noreferrer">{{ METAROLL_SOURCE.label }}</a>
        {{ t('planner.spreadSource') }}
      </p>
      <p v-else class="spread-note">{{ t('planner.noSpread') }}</p>
      <div v-if="noRank" class="rank-toolbar" role="status">
        {{ t('planner.rankUnavailable') }}
        <button type="button" @click="retry++">{{ t('quickCalc.retry') }}</button>
      </div>
    </template>
    <template #sub="{ pokemon }">
      <span v-if="ranked" class="full-rank">{{ t('teamBuilder.vgcMeta.rank', { rank: ranks.get(pokemon) }) }}</span>
      <span :class="{ 'compact-rank': ranked }">#{{ ranks.get(pokemon) }}</span>
    </template>
    <template #extra="{ pokemon }">
      <span v-if="profiles.has(pokemon.apiName)" class="speed">
        <small v-if="profiles.get(pokemon.apiName).nature">
          {{ t('pokemon.natures.' + profiles.get(pokemon.apiName).nature) }} · {{ t('planner.spreadPoints', { n: profiles.get(pokemon.apiName).build.sp[5] }) }}
        </small>
        <small v-else>{{ t('planner.noEv') }}</small>
        <b>{{ profiles.get(pokemon.apiName).speed }}</b>
      </span>
    </template>
    <template #empty>
      <span v-if="loading" role="status">{{ t('common.loading') }}</span>
      <span v-else-if="!noRank">{{ t('common.noResults') }}</span>
    </template>
  </PokemonPicker>
</template>

<style scoped>
.common-rivals.btn {
  min-height: 44px; max-width: 100%; gap: 5px; padding: 6px 10px;
  white-space: normal; background: var(--arena-base); border-color: var(--border);
}
.common-rivals.btn:hover { border-color: var(--arena-track); background: var(--accent-soft) }
.common-rivals :deep(.btn-icon) { color: var(--accent-text); font-size: 19px }
.rank-toolbar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 6px; padding: 10px 16px; border-bottom: 1px solid var(--border);
  font-size: var(--fs-sm);
}
.rank-toolbar small, .speed { color: var(--text-secondary); font-size: var(--fs-xs) }
.rank-toolbar button { min-height: 44px; color: var(--accent-text); font-weight: 700 }
.spread-note { margin: 0; padding: 8px 16px; color: var(--text-secondary); font-size: var(--fs-xs) }
.spread-note a { color: var(--accent-text); text-decoration: underline }
.speed { flex: none; margin-left: auto; text-align: right }
.compact-rank { display: none }
@media (max-width: 370px) {
  .full-rank { display: none }
  .compact-rank { display: inline }
  .speed { max-width: 92px }
}
.speed small { display: block; font-size: inherit }
.speed b { font: italic 800 20px var(--arena-numbers); color: var(--text-primary) }
</style>
