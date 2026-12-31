<script setup>
/**
 * 連續加入對手：輸入名稱按 Enter 就填入下一個空格，焦點留在輸入框。
 * 沒輸入時列出目前賽制的熱門寶可夢；一次貼上多隻時交給父層解析。
 */
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { searchMatchRank } from '../utils/searchNormalize'
import { isNameList } from '../utils/opponentInput'

const props = defineProps({
  pokemon: { type: Array, default: () => [] },
  /** 已選的全國圖鑑編號（同種規則） */
  takenDex: { type: Set, default: () => new Set() },
  /** (pokemon) => 熱門排名；沒有排名時回傳 Infinity */
  rankOf: { type: Function, default: () => Infinity },
  full: { type: Boolean, default: false },
  canAnalyze: Boolean,
})
const emit = defineEmits(['add', 'paste', 'results'])
const { t } = useI18n()

const LIMIT = 8
const uid = useId()
const listId = `quick-add-${uid}`
const optionId = (i) => `${listId}-${i}`
const input = ref(null)
const finishButton = ref(null)
const root = ref(null)
const list = ref(null)
const query = ref('')
const open = ref(false)
const active = ref(0)

const options = computed(() => {
  const available = props.pokemon.filter((p) => !props.takenDex.has(Number(p.nationalDexNumber)))
  const q = query.value.trim()
  const ranked = available
    .map((p, order) => ({
      p, order, pop: props.rankOf(p),
      match: q ? searchMatchRank([p.chineseName, p.japaneseName, p.displayName, p.apiName].filter(Boolean), q) : 0,
    }))
    .filter((x) => (q ? x.match >= 0 : Number.isFinite(x.pop)))
  ranked.sort((a, b) => a.match - b.match || (a.pop === b.pop ? 0 : a.pop - b.pop) || a.order - b.order)
  return ranked.slice(0, LIMIT).map((x) => x.p)
})
const expanded = computed(() => open.value && !props.full && (options.value.length > 0 || query.value.trim() !== ''))
watch([query, () => props.takenDex], () => {
  active.value = 0
  if (list.value) list.value.scrollTop = 0
})

function finish() {
  open.value = false
  input.value?.blur()
  if (props.canAnalyze) emit('results')
}

watch(() => props.full, full => {
  if (full) {
    query.value = ''
    open.value = false
    input.value?.blur()
  }
})

// Keep the input and a few suggestions above the software keyboard. Only
// reposition when opening or resizing, never while scrolling through results.
function fitSuggestions() {
  if (!expanded.value || !root.value) return
  const viewport = window.visualViewport
  const height = viewport?.height ?? window.innerHeight
  root.value.style.setProperty('--list-height', Math.max(96, height - 204) + 'px')
  if (document.activeElement !== input.value) return
  const rect = root.value.getBoundingClientRect()
  const top = (viewport?.offsetTop ?? 0) + 64
  const bottom = top + height - 136
  const delta = Math.min(rect.top - top, Math.max(0, rect.bottom - bottom))
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' })
}

watch(open, (shown, _, cleanup) => {
  if (!shown) return
  // Collapsing on blur moves the next target between pointerdown and click.
  function outside(event) {
    if (!root.value?.contains(event.target)) open.value = false
  }
  document.addEventListener('click', outside, true)
  window.visualViewport?.addEventListener('resize', fitSuggestions)
  cleanup(() => {
    document.removeEventListener('click', outside, true)
    window.visualViewport?.removeEventListener('resize', fitSuggestions)
  })
})
watch(expanded, fitSuggestions, { flush: 'post' })

function onInput(e) {
  // 不用 v-model：中日文輸入法組字時也要即時更新清單
  query.value = e.target.value
  open.value = true
}

function choose(p) {
  if (!p || props.full) return
  emit('add', p)
  query.value = ''
  open.value = true
  input.value?.focus()
}

function onKeydown(e) {
  // 組字中的 Enter 是確認文字，不是選取
  if (e.isComposing || e.keyCode === 229) return
  const n = options.value.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    open.value = true
    if (!n) return
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
    nextTick(() => document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' }))
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (expanded.value) choose(options.value[active.value])
  } else if (e.key === 'Escape' && open.value) {
    e.stopPropagation()
    open.value = false
  } else if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
    // WebKit can skip native buttons during tab navigation, leaving the list open.
    if (!e.shiftKey && expanded.value && finishButton.value) {
      e.preventDefault()
      finishButton.value.focus()
    } else {
      open.value = false
    }
  }
}

function onPaste(e) {
  const text = e.clipboardData?.getData('text') || ''
  if (!isNameList(text)) return
  e.preventDefault()
  query.value = ''
  open.value = false
  input.value?.blur()
  emit('paste', text)
}
</script>

<template>
  <div class="quick-add" ref="root">
    <span translate="no" class="material-symbols-rounded quick-icon" aria-hidden="true">search</span>
    <input
      ref="input"
      :value="query"
      type="text"
      role="combobox"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      enterkeyhint="done"
      aria-autocomplete="list"
      :aria-expanded="expanded"
      :aria-controls="listId"
      :aria-activedescendant="expanded && options.length ? optionId(active) : undefined"
      :aria-label="t('battleAdvisor.quickAddLabel')"
      :placeholder="t(full ? 'battleAdvisor.quickAddFull' : 'battleAdvisor.quickAddPlaceholder')"
      :disabled="full"
      @input="onInput"
      @focus="open = true"
      @click="open = true"
      @keydown="onKeydown"
      @paste="onPaste"
    />
    <button v-if="expanded" ref="finishButton" class="finish" type="button" @click="finish"
      @keydown.tab.exact="open = false" @keydown.esc="input?.focus(); open = false">
      {{ t(canAnalyze ? 'battleAdvisor.quickResults' : 'common.close') }}
    </button>
    <!-- mousedown.prevent：點選項時輸入框不失焦，才能連續選 -->
    <div v-show="expanded" ref="list" :id="listId" class="quick-list" role="listbox" :aria-label="t('battleAdvisor.quickAddLabel')" @mousedown.prevent>
      <p v-if="!query.trim()" class="quick-title" role="presentation">{{ t('battleAdvisor.popular') }}</p>
      <div
        v-for="(p, i) in options"
        :id="optionId(i)"
        :key="p.apiName"
        role="option"
        class="quick-option"
        :class="{ active: i === active }"
        :aria-selected="i === active"
        @mouseenter="active = i"
        @click="choose(p)"
      >
        <img :src="getPokemonImageUrl(p)" alt="" />
        <span>{{ localizedName(p) || p.displayName }}</span>
      </div>
      <p v-if="!options.length" class="quick-title">{{ t('common.noResults') }}</p>
    </div>
  </div>
</template>

<style scoped>
.quick-add {
  position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px; margin-bottom: 12px;
}
.finish {
  min-width: 44px; min-height: 46px; padding-inline: 12px; border-radius: var(--radius-sm);
  background: var(--accent-strong); color: var(--on-accent); border: 0;
  font: inherit; font-size: var(--fs-sm); font-weight: 700; cursor: pointer;
}
.quick-icon { position: absolute; top: 12px; left: 14px; color: var(--text-secondary); font-size: 20px; pointer-events: none; }
input {
  width: 100%;
  min-width: 0;
  min-height: 46px;
  padding: 10px 14px 10px 42px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-primary);
  color: var(--text-primary);
  font: inherit;
  /* 小於 16px 時 iOS 會自動放大畫面 */
  font-size: 16px;
}
input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
input:disabled { opacity: 0.7; cursor: not-allowed; }
.quick-list {
  grid-column: 1 / -1;
  max-height: min(222px, var(--list-height, 36dvh));
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
}
.quick-title { margin: 0; padding: 8px 10px; color: var(--text-secondary); font-size: var(--fs-xs); }
.quick-option { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 10px; border-radius: var(--radius-sm); color: var(--text-primary); cursor: pointer; }
/* 不只靠底色：目前項目左側加強調線 */
.quick-option.active { background: var(--bg-glass); box-shadow: inset 3px 0 0 var(--accent); }
.quick-option img { width: 36px; height: 36px; object-fit: contain; }
.quick-option span { overflow-wrap: anywhere; }
</style>
