<script setup>
/**
 * 共用寶可夢選擇器（從 TeamBuilder 抽出）：
 * 搜尋框維持焦點，↑↓ 移動、Enter 選取（combobox + listbox），名稱搜尋做 NFKC 正規化，
 * 不可選的項目（例如同種規則）仍顯示但標示原因。
 */
import { computed, nextTick, ref, watch, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './BaseModal.vue'
import { getPokemonImageUrl } from '../../utils/pokemonImage'
import { localizedName } from '../../utils/localizedName'
import { normalizeSearchKeyword, includesNormalized } from '../../utils/searchNormalize'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  pokemon: { type: Array, default: () => [] },
  /** (p) => 不可選的原因字串；可選時回傳空字串／false */
  disabledReason: { type: Function, default: null },
  /** 顯示在搜尋框下方的規則提示（例如同種規則） */
  hint: { type: String, default: '' },
})
const emit = defineEmits(['select', 'close', 'update:open'])
const { t } = useI18n()

const uid = useId()
const listId = `pokemon-picker-list-${uid}`
const optionId = (i) => `pokemon-picker-${uid}-opt-${i}`

const search = ref('')
const activeIndex = ref(0)

const filtered = computed(() => {
  const q = normalizeSearchKeyword(search.value)
  if (!q) return props.pokemon
  return props.pokemon.filter((p) =>
    includesNormalized(p.displayName, q) ||
    includesNormalized(p.chineseName, q) ||
    includesNormalized(p.japaneseName, q) ||
    includesNormalized(p.apiName, q),
  )
})

watch(() => props.open, (open) => {
  if (open) {
    search.value = ''
    activeIndex.value = 0
  }
})
const list = ref(null)
watch([search, () => props.pokemon], () => {
  activeIndex.value = 0
  if (list.value) list.value.scrollTop = 0
})

function reasonOf(p) {
  return props.disabledReason ? props.disabledReason(p) || '' : ''
}

function close() {
  emit('update:open', false)
  emit('close')
}

function choose(p) {
  if (!p || reasonOf(p)) return
  emit('select', p)
}

function onSearchKeydown(e) {
  const n = filtered.value.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!n) return
    const step = e.key === 'ArrowDown' ? 1 : -1
    activeIndex.value = (activeIndex.value + step + n) % n
    nextTick(() => document.getElementById(optionId(activeIndex.value))?.scrollIntoView({ block: 'nearest' }))
  } else if (e.key === 'Enter') {
    e.preventDefault()
    choose(filtered.value[activeIndex.value])
  }
}
</script>

<template>
  <BaseModal :open="open" :title="title || t('common.selectPokemon')" initial-focus=".picker-search" @close="close">
    <slot name="toolbar" />
    <input
      v-model="search"
      class="picker-search"
      type="search"
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      :aria-controls="listId"
      :aria-activedescendant="filtered.length ? optionId(activeIndex) : undefined"
      :aria-label="t('common.searchPokemon')"
      :placeholder="t('common.searchPokemon')"
      @keydown="onSearchKeydown"
    />
    <p v-if="hint" class="picker-rule-hint">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
      {{ hint }}
    </p>
    <div ref="list" :id="listId" class="picker-list" role="listbox" :aria-label="title || t('common.selectPokemon')">
      <div
        v-for="(p, i) in filtered"
        :id="optionId(i)"
        :key="p.apiName"
        role="option"
        :aria-selected="i === activeIndex"
        :aria-disabled="reasonOf(p) ? 'true' : undefined"
        class="picker-item"
        :class="{ 'is-active': i === activeIndex, 'is-disabled': !!reasonOf(p) }"
        @mouseenter="activeIndex = i"
        @click="choose(p)"
      >
        <img :src="getPokemonImageUrl(p)" class="picker-img" alt="" loading="lazy" />
        <span class="picker-info">
          <span class="picker-name">{{ localizedName(p) }}</span>
          <span class="picker-sub"><slot name="sub" :pokemon="p">{{ p.displayName }}</slot></span>
        </span>
        <slot name="extra" :pokemon="p" />
        <span v-if="reasonOf(p)" class="picker-reason">{{ reasonOf(p) }}</span>
      </div>
      <p v-if="!filtered.length" class="picker-empty"><slot name="empty">{{ t('common.noResults') }}</slot></p>
    </div>
    <p class="sr-only" aria-live="polite">{{ t('common.resultCount', { count: filtered.length }) }}</p>
  </BaseModal>
</template>

<style scoped>
.picker-search {
  width: 100%;
  min-height: 48px;
  padding: 10px 16px;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: var(--bg-glass);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--fs-md);
}
.picker-search:focus-visible { outline: 2px solid var(--text-primary); outline-offset: -2px; }
.picker-rule-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
}
.picker-rule-hint .material-symbols-rounded { font-size: 16px; }
.picker-list {
  /* 固定高度：彈窗高度若隨結果數縮短，搜尋框會跟著往下跳 */
  flex: 0 1 auto;
  height: 60vh;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 0;
}
.picker-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 52px;
  padding: 6px 16px;
  cursor: pointer;
}
.picker-item:hover,
.picker-item.is-active { background: var(--bg-glass); }
/* 鍵盤目前所在的項目不只靠底色，左側加一條強調線 */
.picker-item.is-active { box-shadow: inset 3px 0 0 var(--text-primary); }
.picker-item.is-disabled { cursor: not-allowed; opacity: 0.55; }
.picker-img { width: 40px; height: 40px; object-fit: contain; flex-shrink: 0; }
.picker-info { display: flex; flex-direction: column; min-width: 0; }
.picker-name { font-weight: 600; font-size: var(--fs-sm); }
.picker-sub { font-size: var(--fs-xs); color: var(--text-secondary); }
.picker-reason { margin-left: auto; font-size: var(--fs-xs); color: var(--text-secondary); white-space: nowrap; }
.picker-empty { margin: 0; padding: 24px; text-align: center; color: var(--text-secondary); }
</style>
