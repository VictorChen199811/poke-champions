<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import { useSavedSets, setMatchesPokemon } from '../composables/useSavedSets'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { normalizeSearchKeyword, includesNormalized } from '../utils/searchNormalize'

/**
 * 從育成論挑一個套用到目前這格。目前這格已有寶可夢時，同一隻的育成論排在最前面。
 * isBlocked(pokemon)：已在隊伍其他格的同種寶可夢不能重複，那些育成論顯示但不能選。
 */
const props = defineProps({
  open: Boolean,
  pokemon: { type: Object, default: null },
  isBlocked: { type: Function, default: () => false },
})
const emit = defineEmits(['close', 'pick'])

const { t } = useI18n()
const { setsFor } = useSavedSets()
const search = ref('')

watch(() => props.open, (open) => { if (open) search.value = '' })

function title(set) {
  return set.name || localizedName(set.member.pokemon)
}

function moveLine(set) {
  return (set.member.moves || []).filter(Boolean).map((m) => localizedName(m) || m.name).join(' / ')
}

const rows = computed(() => {
  const keyword = normalizeSearchKeyword(search.value)
  return setsFor(props.pokemon).filter((set) => {
    if (!keyword) return true
    const p = set.member.pokemon
    return [set.name, set.note, p.chineseName, p.japaneseName, p.displayName, p.apiName]
      .some((text) => text && includesNormalized(text, keyword))
  })
})

function isDisabled(set) {
  return props.isBlocked(set.member.pokemon)
}
</script>

<template>
  <BaseModal :open="open" :title="t('savedSets.pickTitle')" max-width="520px" initial-focus="#saved-set-search" @close="emit('close')">
    <div class="sets-picker">
      <input
        id="saved-set-search"
        v-model="search"
        type="search"
        class="sets-search"
        :placeholder="t('savedSets.searchPlaceholder')"
        :aria-label="t('savedSets.searchPlaceholder')"
      />
      <p v-if="!rows.length" class="sets-empty">{{ t('savedSets.noMatch') }}</p>
      <ul v-else class="sets-list">
        <li v-for="set in rows" :key="set.id">
          <button type="button" class="set-row" :disabled="isDisabled(set)" @click="emit('pick', set)">
            <img :src="getPokemonImageUrl(set.member.pokemon)" alt="" />
            <span class="set-text">
              <span class="set-title">
                {{ title(set) }}
                <span v-if="pokemon && setMatchesPokemon(set, pokemon)" class="set-tag">{{ t('savedSets.sameSpecies') }}</span>
                <span v-else-if="isDisabled(set)" class="set-tag">{{ t('savedSets.inTeam') }}</span>
              </span>
              <span class="set-line">
                <template v-if="set.member.heldItem">{{ localizedName(set.member.heldItem) || set.member.heldItem.name }}</template>
                <template v-if="set.member.heldItem && set.member.ability"> · </template>
                <template v-if="set.member.ability">{{ localizedName(set.member.ability) || set.member.ability.name }}</template>
              </span>
              <span v-if="moveLine(set)" class="set-line">{{ moveLine(set) }}</span>
              <span v-if="set.note" class="set-note">{{ set.note }}</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </BaseModal>
</template>

<style scoped>
.sets-picker { display: flex; flex-direction: column; gap: 10px; padding: 14px 18px 18px; }
.sets-search { min-height: 44px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-glass); color: var(--text-primary); font: inherit; font-size: var(--fs-sm); }
.sets-empty { margin: 8px 0; font-size: var(--fs-sm); color: var(--text-secondary); text-align: center; }
.sets-list { display: flex; flex-direction: column; gap: 6px; max-height: min(60vh, 520px); overflow-y: auto; margin: 0; padding: 0; list-style: none; }
.set-row { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-card); color: var(--text-primary); font: inherit; text-align: left; cursor: pointer; }
.set-row:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-soft); }
.set-row:disabled { opacity: 0.5; cursor: not-allowed; }
.set-row img { width: 44px; height: 44px; object-fit: contain; flex-shrink: 0; }
.set-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.set-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-weight: 600; }
.set-tag { padding: 1px 6px; border-radius: var(--radius-xs); background: var(--bg-glass); font-size: var(--fs-xs); font-weight: 600; color: var(--accent-text); }
.set-line { font-size: var(--fs-sm); color: var(--text-secondary); }
.set-note { font-size: var(--fs-xs); color: var(--text-muted); white-space: pre-line; }
</style>
