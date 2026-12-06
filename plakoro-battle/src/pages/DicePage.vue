<script setup>
// 骰子圖鑑：所有角色骰，依來源、屬性、材質篩選；點骰子看大圖與收錄商品。條件與開啟中的骰子寫在網址上。
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PkModal from '../components/ui/PkModal.vue'
import PkButton from '../components/ui/PkButton.vue'
import EnergyPip from '../components/EnergyPip.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'
import { dexById } from '../game/dex.js'
import { DICE, DICE_SOURCES, DICE_FINISHES, DICE_TYPES, diceImage } from '../game/dice.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const { productName, terms } = useProductName()
const route = useRoute()
const router = useRouter()

/** 來源分組的名稱：探險盒組各自一組，其餘依商品分類 */
function sourceLabel(group) {
  if (group.startsWith('eb')) return t('product.explore', { no: group.slice(2) })
  if (group === 'dxStart') return t('product.dxStart', { no: '01' })
  return terms.value.categories[group]
}

const items = computed(() =>
  DICE.map((d) => {
    const name = text.pokemonLabel(d.pokemon)
    return { ...d, name, type: dexById.get(d.pokemon).type, haystack: `${name}\n${dexById.get(d.pokemon).nameJa}`.toLowerCase() }
  }),
)

// ── 篩選（寫在網址上）──
const pick = (value, allowed) => (allowed.includes(value) ? value : '')
const source = computed(() => pick(route.query.src, DICE_SOURCES))
const type = computed(() => pick(route.query.type, DICE_TYPES))
const finish = computed(() => pick(route.query.finish, DICE_FINISHES))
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

const matches = (d, skip) => {
  const q = keyword.value.trim().toLowerCase()
  return (skip === 'source' || !source.value || d.group === source.value)
    && (skip === 'type' || !type.value || d.type === type.value)
    && (skip === 'finish' || !finish.value || d.finish === finish.value)
    && (!q || d.haystack.includes(q))
}
const visible = computed(() => items.value.filter((d) => matches(d)))
// 每個篩選鈕上的數字：套用「其他」條件後，選這一項會剩幾顆
const countFor = (dimension, key, value) => items.value.filter((d) => matches(d, dimension) && (!value || d[key] === value)).length

// ── 詳情 ──
const opened = computed(() => items.value.find((d) => d.id === route.query.id) ?? null)
const open = (id) => router.push({ query: { ...route.query, id } })
const close = () => router.replace({ query: { ...route.query, id: undefined } })
const dieTitle = (d) => `${d.name}${d.variant ? ` ${t('dice.variant', { v: d.variant })}` : ''}`
</script>

<template>
  <div class="container dice">
    <header>
      <h1 class="dice__title">{{ t('dice.title') }}</h1>
      <p class="dice__desc">{{ t('dice.desc') }}</p>
    </header>

    <label class="dice__search">
      <span class="sr-only">{{ t('dice.searchLabel') }}</span>
      <input v-model="keyword" type="search" :placeholder="t('dice.search')" autocomplete="off">
    </label>

    <div class="dice__filters" role="group" :aria-label="t('dice.sourceLabel')">
      <button type="button" class="dice__filter" :class="{ 'dice__filter--on': !source }" :aria-pressed="!source" @click="setQuery({ src: undefined })">
        {{ t('dice.all') }} <span class="dice__n">{{ countFor('source') }}</span>
      </button>
      <button
        v-for="g in DICE_SOURCES"
        :key="g"
        type="button"
        class="dice__filter"
        :class="{ 'dice__filter--on': source === g }"
        :aria-pressed="source === g"
        @click="setQuery({ src: g })"
      >
        {{ sourceLabel(g) }} <span class="dice__n">{{ countFor('source', 'group', g) }}</span>
      </button>
    </div>

    <div class="dice__filters" role="group" :aria-label="t('dice.typeLabel')">
      <button type="button" class="dice__filter" :class="{ 'dice__filter--on': !type }" :aria-pressed="!type" @click="setQuery({ type: undefined })">
        {{ t('dice.allTypes') }} <span class="dice__n">{{ countFor('type') }}</span>
      </button>
      <button
        v-for="ty in DICE_TYPES"
        :key="ty"
        type="button"
        class="dice__filter"
        :class="{ 'dice__filter--on': type === ty }"
        :aria-pressed="type === ty"
        :aria-label="`${text.typeLabel(ty)} ${countFor('type', 'type', ty)}`"
        @click="setQuery({ type: ty })"
      >
        <EnergyPip :type="ty" size="sm" /> <span class="dice__n">{{ countFor('type', 'type', ty) }}</span>
      </button>
    </div>

    <div class="dice__filters" role="group" :aria-label="t('dice.finishLabel')">
      <button type="button" class="dice__filter" :class="{ 'dice__filter--on': !finish }" :aria-pressed="!finish" @click="setQuery({ finish: undefined })">
        {{ t('dice.allFinishes') }} <span class="dice__n">{{ countFor('finish') }}</span>
      </button>
      <button
        v-for="f in DICE_FINISHES"
        :key="f"
        type="button"
        class="dice__filter"
        :class="{ 'dice__filter--on': finish === f }"
        :aria-pressed="finish === f"
        @click="setQuery({ finish: f })"
      >
        {{ t(`dice.finish.${f}`) }} <span class="dice__n">{{ countFor('finish', 'finish', f) }}</span>
      </button>
      <span class="dice__count" role="status" aria-live="polite">{{ t('dice.count', { n: visible.length }) }}</span>
    </div>

    <p v-if="!visible.length" class="dice__desc">{{ t('dice.noResult') }}</p>
    <ul class="dice__grid">
      <li v-for="d in visible" :key="d.id">
        <button type="button" class="dice__card" @click="open(d.id)">
          <span class="dice__figure"><img :src="diceImage(d.thumb)" alt="" loading="lazy" width="360" height="360"></span>
          <span class="dice__name"><EnergyPip :type="d.type" size="sm" />{{ d.name }}</span>
          <span class="dice__tags">
            <span v-if="d.variant" class="dice__tag">{{ t('dice.variant', { v: d.variant }) }}</span>
            <span class="dice__tag" :class="`dice__tag--${d.finish}`">{{ t(`dice.finish.${d.finish}`) }}</span>
          </span>
          <span class="dice__src">{{ productName(d.product) }}</span>
        </button>
      </li>
    </ul>

    <PkModal :open="!!opened" :title="opened ? dieTitle(opened) : ''" @close="close">
      <template v-if="opened">
        <div class="dd">
          <img class="dd__img" :src="diceImage(opened.image)" :alt="`${dieTitle(opened)}（${t(`dice.finish.${opened.finish}`)}）`" width="1000" height="1000">
          <dl class="dd__meta">
            <div><dt>{{ t('dice.finishTitle') }}</dt><dd>{{ t(`dice.finish.${opened.finish}`) }}</dd></div>
            <div v-if="opened.variant"><dt>{{ t('dice.variantTitle') }}</dt><dd>{{ t('dice.variant', { v: opened.variant }) }}</dd></div>
            <div>
              <dt>{{ t('dice.source') }}</dt>
              <dd>{{ productName(opened.product) }}<span v-if="opened.group.startsWith('eb')" class="dd__note">{{ t('dice.random') }}</span></dd>
            </div>
          </dl>
          <p class="dd__links">
            <RouterLink :to="{ name: 'products', params: { locale }, query: { id: opened.product } }">{{ t('dice.viewProduct') }} →</RouterLink>
            <RouterLink :to="{ name: 'pokemon-moves', params: { locale, pokemon: opened.pokemon } }">{{ t('dice.viewMoves') }} →</RouterLink>
          </p>
          <div class="dd__actions"><PkButton @click="close">{{ t('site.close') }}</PkButton></div>
        </div>
      </template>
    </PkModal>
  </div>
</template>

<style scoped>
.dice { display: flex; flex-direction: column; gap: 12px; }
.dice__title { font-size: 1.7rem; }
.dice__desc { margin-top: 4px; color: var(--text-secondary); }
.dice__search input {
  width: 100%; height: 44px; padding: 0 12px; font: inherit; font-size: 16px; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.dice__search input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.dice__filters { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.dice__filter {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px;
  font: inherit; font-size: 0.85rem; font-weight: 700; color: var(--text-secondary);
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 999px; cursor: pointer;
}
.dice__filter:hover { color: var(--text-primary); border-color: var(--border-light); }
.dice__filter:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.dice__filter--on { color: var(--text-primary); border-color: var(--accent); background: var(--accent-soft); }
.dice__n { font-size: 0.75rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.dice__count { margin-left: auto; font-size: 0.8rem; color: var(--text-muted); }

.dice__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin-top: 4px; list-style: none; }
.dice__card {
  display: flex; flex-direction: column; gap: 5px; width: 100%; height: 100%; padding: 8px; text-align: left;
  font: inherit; color: var(--text-primary); background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer;
}
.dice__card:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.dice__card:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
/* 骰子照是白底，固定用白色底板 */
.dice__figure { display: block; aspect-ratio: 1; overflow: hidden; background: #fff; border-radius: var(--radius-sm); }
.dice__figure img { width: 100%; height: 100%; object-fit: contain; }
.dice__name { display: inline-flex; align-items: center; gap: 5px; font-weight: 800; }
.dice__tags { display: flex; flex-wrap: wrap; gap: 4px; }
.dice__tag { padding: 1px 8px; font-size: 0.7rem; font-weight: 700; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.dice__tag--clear { color: var(--info); border-color: currentColor; }
.dice__tag--glitter { color: var(--warning); border-color: currentColor; }
.dice__src { font-size: 0.75rem; color: var(--text-muted); }

.dd { display: flex; flex-direction: column; gap: 12px; }
.dd__img { width: 100%; height: auto; max-height: 420px; object-fit: contain; background: #fff; border-radius: var(--radius-sm); }
.dd__meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.dd__meta > div { padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); }
.dd__meta dt { font-size: 0.72rem; font-weight: 700; color: var(--text-muted); }
.dd__meta dd { font-weight: 700; }
.dd__note { margin-left: 8px; font-size: 0.72rem; font-weight: 600; color: var(--text-muted); }
.dd__links { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 0.9rem; font-weight: 700; }
.dd__links a { text-decoration: none; }
.dd__links a:hover { text-decoration: underline; }
.dd__actions { display: flex; justify-content: flex-end; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
