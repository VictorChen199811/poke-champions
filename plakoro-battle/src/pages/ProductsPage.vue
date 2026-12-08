<script setup>
// 商品一覽：搜尋、分類篩選、排序，點商品看詳情。篩選條件與開啟中的商品都寫在網址上。
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ProductDetailModal from '../components/ProductDetailModal.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { dexById } from '../game/dex.js'
import { PRODUCTS, PRODUCT_CATEGORIES, productImage, isUpcoming, releaseKey } from '../game/products.js'
import { useProductName } from '../game/useProductName.js'
import { useProductFormat } from '../game/useProductFormat.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const router = useRouter()

const { productName, terms } = useProductName()

const { releaseText, priceText } = useProductFormat()

const items = computed(() =>
  PRODUCTS.map((p) => {
    const name = productName(p)
    const pokemon = [...new Set([...p.featured, ...p.pokemon])]
    return {
      ...p,
      name,
      allPokemon: pokemon,
      upcoming: isUpcoming(p),
      haystack: [name, p.nameJa, ...pokemon.flatMap((id) => [text.pokemonLabel(id), dexById.get(id)?.nameJa ?? ''])].join('\n').toLowerCase(),
    }
  }),
)

// ── 篩選、排序（寫在網址上）──
const SORTS = ['new', 'old', 'priceAsc', 'priceDesc']
const category = computed(() => (PRODUCT_CATEGORIES.includes(route.query.c) ? route.query.c : ''))
const sort = computed(() => (SORTS.includes(route.query.sort) ? route.query.sort : 'new'))
const keyword = ref(typeof route.query.q === 'string' ? route.query.q : '')
const setQuery = (patch) => router.replace({ query: { ...route.query, ...patch } })
watch(keyword, (q) => {
  const next = q.trim() || undefined
  if (next !== route.query.q) setQuery({ q: next })
})
watch(() => route.query.q, (q) => {
  const next = typeof q === 'string' ? q : ''
  if (next !== keyword.value.trim()) keyword.value = next
})

const countOf = (c) => items.value.filter((i) => !c || i.category === c).length
const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  const list = items.value.filter((i) => (!category.value || i.category === category.value) && (!q || i.haystack.includes(q)))
  const price = (p) => p.priceTaxIncluded ?? Infinity
  const by = {
    new: (a, b) => releaseKey(b).localeCompare(releaseKey(a)),
    old: (a, b) => releaseKey(a).localeCompare(releaseKey(b)),
    priceAsc: (a, b) => price(a) - price(b),
    priceDesc: (a, b) => (b.priceTaxIncluded ?? -1) - (a.priceTaxIncluded ?? -1),
  }[sort.value]
  // 同分時維持官方清單的順序
  return list.map((p, i) => [p, i]).sort((a, b) => by(a[0], b[0]) || a[1] - b[1]).map(([p]) => p)
})

// ── 詳情 ──
const opened = computed(() => items.value.find((p) => p.id === route.query.id) ?? null)
const open = (id) => router.push({ query: { ...route.query, id } })
const close = () => router.replace({ query: { ...route.query, id: undefined } })
</script>

<template>
  <div class="container prod">
    <header>
      <h1 class="prod__title">{{ t('products.title') }}</h1>
      <p class="prod__desc">{{ t('products.desc') }}</p>
    </header>

    <div class="prod__bar">
      <label class="prod__search">
        <span class="sr-only">{{ t('products.searchLabel') }}</span>
        <input v-model="keyword" type="search" :placeholder="t('products.search')" autocomplete="off">
      </label>
      <label class="prod__sort">
        <span class="sr-only">{{ t('products.sortLabel') }}</span>
        <select :value="sort" @change="setQuery({ sort: $event.target.value === 'new' ? undefined : $event.target.value })">
          <option value="new">{{ t('products.sortNew') }}</option>
          <option value="old">{{ t('products.sortOld') }}</option>
          <option value="priceAsc">{{ t('products.sortPriceAsc') }}</option>
          <option value="priceDesc">{{ t('products.sortPriceDesc') }}</option>
        </select>
      </label>
    </div>

    <div class="pk-filterbar"><div class="pk-filterbar__chips" role="group" :aria-label="t('products.filterLabel')">
      <button type="button" class="prod__filter" :class="{ 'prod__filter--on': !category }" :aria-pressed="!category" @click="setQuery({ c: undefined })">
        {{ t('products.all') }} <span class="prod__n">{{ countOf('') }}</span>
      </button>
      <button
        v-for="c in PRODUCT_CATEGORIES"
        :key="c"
        type="button"
        class="prod__filter"
        :class="{ 'prod__filter--on': category === c }"
        :aria-pressed="category === c"
        @click="setQuery({ c })"
      >
        {{ terms.categories[c] }} <span class="prod__n">{{ countOf(c) }}</span>
      </button>
      </div>
      <span class="pk-filterbar__count" role="status" aria-live="polite">{{ t('products.count', { n: visible.length }) }}</span>
    </div>

    <p v-if="!visible.length" class="prod__desc">{{ t('products.noResult') }}</p>
    <ul class="prod__grid">
      <li v-for="p in visible" :key="p.id">
        <button type="button" class="prod__card" @click="open(p.id)">
          <span class="prod__figure"><img v-if="productImage(p)" :src="productImage(p)" alt="" loading="lazy" width="320" height="320"></span>
          <span class="prod__tags">
            <span class="prod__tag" :class="`prod__tag--${p.category}`">{{ terms.categories[p.category] }}</span>
            <span v-if="p.upcoming" class="prod__tag prod__tag--soon">{{ t('products.upcoming') }}</span>
          </span>
          <span class="prod__name">{{ p.name }}</span>
          <span class="prod__price">{{ priceText(p) }}</span>
          <span class="prod__date">{{ releaseText(p) }}</span>
        </button>
      </li>
    </ul>

    <ProductDetailModal :product-id="opened?.id ?? null" @close="close" />
  </div>
</template>

<style scoped>
.prod { display: flex; flex-direction: column; gap: 16px; }
.prod__title { font-size: var(--fs-title); }
.prod__desc { margin-top: 4px; color: var(--text-secondary); }

.prod__bar { display: flex; flex-wrap: wrap; gap: 8px; }
.prod__search { flex: 1 1 220px; min-width: 0; }
.prod__search input, .prod__sort select {
  width: 100%; height: 44px; padding: 0 12px; font: inherit; font-size: 16px; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.prod__sort { flex: 0 1 220px; }
.prod__search input:focus-visible, .prod__sort select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.prod__filter {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px;
  font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary);
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 999px; cursor: pointer;
}
.prod__filter:hover { color: var(--text-primary); border-color: var(--border-light); }
.prod__filter:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.prod__filter--on { color: var(--text-primary); border-color: var(--accent); background: var(--accent-soft); }
.prod__n { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }

.prod__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; list-style: none; }
/* 手機排兩欄，一屏能看到四項商品而不是一項 */
@media (max-width: 480px) {
  .prod__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .prod__card { padding: 8px; }
  .prod__name { font-size: var(--fs-md); }
  .prod__price { font-size: var(--fs-md); }
}
.prod__card {
  display: flex; flex-direction: column; gap: 6px; width: 100%; height: 100%; padding: 10px; text-align: left;
  font: inherit; color: var(--text-primary); background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer;
}
.prod__card:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.prod__card:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
/* 商品照多半是白底，固定用白色底板，深色主題下才不會出現白色方塊邊緣 */
.prod__figure { display: block; aspect-ratio: 1; overflow: hidden; background: #fff; border-radius: var(--radius-sm); }
.prod__figure img { width: 100%; height: 100%; object-fit: contain; }
.prod__tags { display: flex; flex-wrap: wrap; gap: 4px; }
.prod__tag { padding: 1px 8px; font-size: var(--fs-xs); font-weight: 700; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.prod__tag--start { color: var(--info); border-color: currentColor; }
.prod__tag--explore { color: var(--success); border-color: currentColor; }
.prod__tag--evolution, .prod__tag--tera { color: var(--accent-text); border-color: currentColor; }
.prod__tag--soon { color: var(--warning); border-color: currentColor; }
.prod__name { flex: 1; font-weight: 700; line-height: 1.4; }
.prod__price { font-weight: 800; font-variant-numeric: tabular-nums; }
.prod__date { font-size: var(--fs-sm); color: var(--text-secondary); }

.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
