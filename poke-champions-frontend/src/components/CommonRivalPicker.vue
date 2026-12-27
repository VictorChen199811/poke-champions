<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { METAROLL_SOURCE } from '../api/vgcMeta'
import { useSharedRivals } from '../composables/useCommonRivals'
import { useRivalSpreads } from '../composables/useRivalSpreads'
import BaseButton from './ui/BaseButton.vue'
import PokemonPicker from './ui/PokemonPicker.vue'

const props = defineProps({
  roster: { type: Array, required: true },
})
const emit = defineEmits(['select'])
const { t } = useI18n()
const open = ref(false)
const { ranked, suggestions, singleRanks, doubleRanks, source, loading, retry, missing } =
  useSharedRivals(computed(() => props.roster), open)
const profiles = useRivalSpreads(suggestions)
function pending(p) {
  return profiles.has(p.apiName) ? '' : t('common.loading')
}
function choose(p) {
  const profile = profiles.get(p.apiName)
  if (!profile) return
  open.value = false
  emit('select', p, profile)
}
</script>

<template>
  <BaseButton class="common-rivals" icon="trending_up" aria-haspopup="dialog" @click="open = true">
    {{ t('planner.commonRivals') }}
  </BaseButton>
  <PokemonPicker :open="open" :title="t('planner.commonRivals')" :pokemon="suggestions" :disabled-reason="pending"
    @select="choose" @close="open = false">
    <template #toolbar>
      <div class="rank-toolbar">
        <strong>{{ ranked ? t('planner.sharedRivals') : t('vgcMetaPage.modeDouble') }}</strong>
        <small>{{ source }}</small>
      </div>
      <p class="spread-note">
        <a :href="METAROLL_SOURCE.url" target="_blank" rel="noopener noreferrer">{{ METAROLL_SOURCE.label }}</a>
        {{ t('planner.spreadSource') }}
      </p>
      <div v-if="missing" class="rank-toolbar" role="status">
        <span v-if="missing === 'both'">{{ t('planner.rankUnavailable') }}</span>
        <span v-else>{{ t('planner.partialRanking', {
          mode: t(missing === 'single' ? 'vgcMetaPage.modeSingle' : 'vgcMetaPage.modeDouble'),
        }) }}</span>
        <button type="button" @click="retry">{{ t('quickCalc.retry') }}</button>
      </div>
    </template>
    <template #sub="{ pokemon }">
      <span class="ranks">
        <span v-if="doubleRanks.has(pokemon)">{{ t('vgcMetaPage.modeDouble') }} #{{ doubleRanks.get(pokemon) }}</span>
        <span v-if="singleRanks.has(pokemon)">{{ t('vgcMetaPage.modeSingle') }} #{{ singleRanks.get(pokemon) }}</span>
      </span>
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
      <span v-else-if="suggestions.length">{{ t('common.noResults') }}</span>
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
.ranks { display: flex; flex-wrap: wrap; column-gap: 8px }
.ranks span { white-space: nowrap }
@media (max-width: 370px) {
  .speed { max-width: 92px }
}
.speed small { display: block; font-size: inherit }
.speed b { font: italic 800 20px var(--arena-numbers); color: var(--text-primary) }
</style>
