<script setup>
// 規則 Q&A：官方 FAQ 的搜尋與分類，加上對戰準備與回合流程。搜尋字與分類寫在網址上。
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PkButton from '../components/ui/PkButton.vue'
import RichText from '../components/RichText.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { db } from '../engine/index.js'
import { faqItems, setupText, FAQ_CATEGORIES, FAQ_SOURCE, SETUP_SOURCE } from '../game/faq.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const router = useRouter()

const items = computed(() =>
  faqItems(locale.value).map((item) => {
    const cards = item.cards.map((id) => db.moves.get(id)).filter(Boolean)
    return {
      ...item,
      cards,
      // 搜尋範圍：題目、答案、相關招式的名稱（目前語言與日文原名）
      haystack: [item.question, item.answer, ...cards.flatMap((m) => [text.moveLabel(m), m.nameJa, text.pokemonLabel(m.pokemon)])]
        .join('\n')
        .toLowerCase(),
    }
  }),
)
const setup = computed(() => setupText(locale.value))

const category = computed(() => (FAQ_CATEGORIES.includes(route.query.c) ? route.query.c : ''))
const keyword = ref(typeof route.query.q === 'string' ? route.query.q : '')
watch(keyword, (q) => {
  const next = q.trim() || undefined
  if (next !== route.query.q) router.replace({ query: { ...route.query, q: next } })
})
// 上一頁／下一頁或從別處帶著 ?q= 進來時，搜尋框跟著網址走
watch(
  () => route.query.q,
  (q) => {
    const next = typeof q === 'string' ? q : ''
    if (next !== keyword.value.trim()) keyword.value = next
  },
)
const setCategory = (c) => router.replace({ query: { ...route.query, c: c || undefined } })

const countOf = (c) => items.value.filter((i) => !c || i.category === c).length
const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return items.value.filter((i) => (!category.value || i.category === category.value) && (!q || i.haystack.includes(q)))
})

// ── 展開狀態：用 id 記錄，篩選條件改變後已展開的題目維持展開 ──
const open = ref(new Set())
const allOpen = computed(() => visible.value.length > 0 && visible.value.every((i) => open.value.has(i.id)))
function onToggle(id, isOpen) {
  const next = new Set(open.value)
  if (isOpen) next.add(id)
  else next.delete(id)
  open.value = next
}
function toggleAll() {
  open.value = allOpen.value ? new Set() : new Set(visible.value.map((i) => i.id))
}
</script>

<template>
  <div class="container rules">
    <header>
      <h1 class="rules__title">{{ t('rules.title') }}</h1>
      <p class="rules__desc">{{ t('rules.desc') }}</p>
      <p class="rules__links">
        <a class="rules__official" :href="FAQ_SOURCE" target="_blank" rel="noopener">{{ t('rules.officialFaqFull') }} ↗</a>
        <a class="rules__jump" href="#rules-setup">↓ {{ t('rules.toSetup') }}</a>
      </p>
    </header>

    <section class="rules__faq" aria-labelledby="rules-faq-title">
      <h2 id="rules-faq-title" class="sr-only">{{ t('rules.title') }}</h2>
      <div class="rules__bar">
        <label class="rules__search">
          <span class="sr-only">{{ t('rules.searchLabel') }}</span>
          <input v-model="keyword" type="search" :placeholder="t('rules.search')" autocomplete="off">
        </label>
        <PkButton size="sm" :disabled="!visible.length" @click="toggleAll">{{ allOpen ? t('rules.collapseAll') : t('rules.expandAll') }}</PkButton>
      </div>

      <div class="pk-filterbar"><div class="pk-filterbar__chips" role="group" :aria-label="t('rules.filterLabel')">
        <button type="button" class="rules__filter" :class="{ 'rules__filter--on': !category }" :aria-pressed="!category" @click="setCategory('')">
          {{ t('rules.all') }} <span class="rules__n">{{ countOf('') }}</span>
        </button>
        <button
          v-for="c in FAQ_CATEGORIES"
          :key="c"
          type="button"
          class="rules__filter"
          :class="{ 'rules__filter--on': category === c }"
          :aria-pressed="category === c"
          @click="setCategory(c)"
        >
          {{ t(`rules.${c}`) }} <span class="rules__n">{{ countOf(c) }}</span>
        </button>
        </div>
        <span class="pk-filterbar__count" role="status" aria-live="polite">{{ t('rules.count', { n: visible.length }) }}</span>
      </div>

      <p v-if="!visible.length" class="rules__empty">{{ t('rules.noResult') }}</p>
      <ul class="rules__list">
        <li v-for="item in visible" :key="item.id">
          <details class="qa" :open="open.has(item.id)" @toggle="onToggle(item.id, $event.target.open)">
            <summary class="qa__q">
              <span class="qa__mark" aria-hidden="true">Q</span>
              <span class="qa__text" :lang="item.translated ? undefined : 'ja'"><RichText :text="item.question" /></span>
              <span class="qa__cat">{{ t(`rules.${item.category}`) }}</span>
            </summary>
            <div class="qa__a">
              <p v-if="!item.translated" class="qa__note">{{ t('rules.untranslated') }}</p>
              <p class="qa__answer" :lang="item.translated ? undefined : 'ja'">
                <span class="qa__mark qa__mark--a" aria-hidden="true">A</span>
                <span class="sr-only">{{ t('rules.answer') }}{{ t('site.labelSep') }}</span>
                <span class="qa__text"><RichText :text="item.answer" /></span>
              </p>
              <p v-if="item.cards.length" class="qa__cards">
                <span class="qa__cards-label">{{ t('rules.related') }}</span>
                <RouterLink
                  v-for="m in item.cards"
                  :key="m.id"
                  :to="{ name: 'pokemon-moves', params: { locale, pokemon: m.pokemon } }"
                  class="qa__card"
                >
                  {{ text.pokemonLabel(m.pokemon) }}{{ t('site.detailSep') }}{{ text.moveLabel(m) }}
                </RouterLink>
              </p>
              <p class="qa__src">
                <a :href="item.official" target="_blank" rel="noopener">{{ t('rules.viewOfficial') }} ↗</a>
              </p>
            </div>
          </details>
        </li>
      </ul>
    </section>

    <section id="rules-setup" class="rules__flow" aria-labelledby="rules-setup-title">
      <h2 id="rules-setup-title" class="rules__h2">{{ t('rules.setupTitle') }}</h2>
      <ol class="rules__steps">
        <li v-for="(s, i) in setup.steps" :key="i">{{ s }}</li>
      </ol>
      <h2 class="rules__h2">{{ t('rules.turnTitle') }}</h2>
      <ol class="rules__steps">
        <li v-for="(s, i) in setup.turn" :key="i">{{ s }}</li>
      </ol>
    </section>

    <p class="rules__source">
      {{ t('rules.source') }}
      <a :href="FAQ_SOURCE" target="_blank" rel="noopener">{{ t('rules.officialFaq') }} ↗</a>
      <a :href="SETUP_SOURCE" target="_blank" rel="noopener">{{ t('rules.officialGuide') }} ↗</a>
    </p>
  </div>
</template>

<style scoped>
.rules { display: flex; flex-direction: column; gap: 20px; }
.rules__title { font-size: var(--fs-title); }
.rules__desc { margin-top: 4px; color: var(--text-secondary); }
.rules__links { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; margin-top: 8px; }
.rules__official { font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.rules__official:hover { text-decoration: underline; }
.rules__jump { display: inline-block; font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.rules__jump:hover { text-decoration: underline; }

.rules__faq { display: flex; flex-direction: column; gap: 12px; }
.rules__bar { display: flex; gap: 8px; }
.rules__search { flex: 1; min-width: 0; }
.rules__search input {
  width: 100%; height: 44px; padding: 0 14px; font: inherit; font-size: 16px; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.rules__search input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.rules__bar :deep(.pk-btn) { min-height: 44px; flex: none; }

.rules__filter {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px;
  font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary);
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 999px; cursor: pointer;
}
.rules__filter:hover { color: var(--text-primary); border-color: var(--border-light); }
.rules__filter:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.rules__filter--on { color: var(--text-primary); border-color: var(--accent); background: var(--accent-soft); }
.rules__n { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
.rules__empty { color: var(--text-secondary); }

.rules__list { display: flex; flex-direction: column; gap: 8px; list-style: none; }
.qa { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.qa[open] { border-color: var(--border-light); }
.qa__q { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; cursor: pointer; list-style: none; }
.qa__q::-webkit-details-marker { display: none; }
.qa__q:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-sm); }
.qa__mark {
  flex: none; display: inline-flex; align-items: center; justify-content: center; width: 1.6rem; height: 1.6rem;
  font-size: var(--fs-sm); font-weight: 800; color: var(--on-accent); background: var(--accent-strong); border-radius: 6px;
}
.qa__mark--a { color: var(--text-primary); background: var(--bg-secondary); border: 1px solid var(--border-light); }
.qa__text { flex: 1; min-width: 0; line-height: 1.7; overflow-wrap: anywhere; }
.qa__q .qa__text { font-weight: 600; }
.qa__cat { flex: none; padding: 1px 8px; font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); border: 1px solid var(--border); border-radius: 999px; }
.qa__a { display: flex; flex-direction: column; gap: 10px; padding: 0 14px 14px; }
.qa__answer { display: flex; align-items: flex-start; gap: 10px; color: var(--text-secondary); }
.qa__note { font-size: var(--fs-sm); color: var(--warning); }
.qa__cards { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-left: calc(1.6rem + 10px); font-size: var(--fs-sm); }
.qa__src { padding-left: calc(1.6rem + 10px); font-size: var(--fs-sm); }
.qa__src a { color: var(--text-muted); }
.qa__src a:hover { color: inherit; }
.qa__cards-label { font-weight: 700; color: var(--text-muted); }
.qa__card { padding: 2px 10px; text-decoration: none; border: 1px solid var(--border-light); border-radius: 999px; }
.qa__card:hover { border-color: var(--accent); background: var(--accent-soft); }

.rules__flow { padding: 18px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); scroll-margin-top: 120px; }
.rules__h2 { font-size: var(--fs-lg); }
.rules__h2:not(:first-child) { margin-top: 18px; }
.rules__steps { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; padding-left: 1.6em; line-height: 1.7; color: var(--text-secondary); }
.rules__source { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: var(--fs-sm); line-height: 1.7; color: var(--text-muted); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 480px) {
  .qa__cat { display: none; }
}
</style>
