<script setup>
// 晶片搜尋器：選 1～2 種能量，排出哪款商品附的最多。選擇與排序寫在網址上。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import EnergyPip from '../components/EnergyPip.vue'
import EnergyFace from '../components/EnergyFace.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'
import ProductDetailModal from '../components/ProductDetailModal.vue'
import { ENERGY_TYPES } from '../engine/index.js'
import { PRODUCTS, productImage } from '../game/products.js'
import { countType, comboCount, typeTotals, CHIP_PRODUCT_IDS, CHIP_ENTRIES, RANDOM_PACK_IDS } from '../game/chips.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const { productName, terms } = useProductName()
const route = useRoute()
const router = useRouter()
const isDev = import.meta.env.DEV

const byId = new Map(PRODUCTS.map((p) => [p.id, p]))
const entries = CHIP_ENTRIES.filter((e) => byId.has(e.productId)).map((e) => ({ ...e, product: byId.get(e.productId) }))
/**
 * 列表上的一列：一般商品一款一列。探險盒組是盒內隨機一隻，六隻合成一列
 *（variants 是每一隻各自附的晶片），細節點開商品詳情看。
 */
const rows = [
  ...entries.filter((e) => !e.pokemon),
  ...RANDOM_PACK_IDS.filter((id) => byId.has(id)).map((id) => {
    const variants = entries.filter((e) => e.productId === id)
    return { id, productId: id, product: byId.get(id), pack: true, variants, chips: { verified: variants.every((v) => v.chips.verified), sameAs: null, photo: null } }
  }),
]
const entryName = (e) => productName(e.product)
// 不是周邊、又沒有晶片資料的商品：探險盒組的晶片是隨機的，其餘是還沒建檔
const withoutData = PRODUCTS.filter((p) => p.category !== 'goods' && !CHIP_PRODUCT_IDS.includes(p.id) && !RANDOM_PACK_IDS.includes(p.id))

// ── 選擇（寫在網址上，例如 ?t=electric,steel）──
const selected = computed(() => {
  const raw = typeof route.query.t === 'string' ? route.query.t.split(',') : []
  return [...new Set(raw.filter((x) => ENERGY_TYPES.includes(x)))].slice(0, 2)
})
const SORTS = ['combo', 'total', 'fixed', 'single']
const sort = computed(() => (SORTS.includes(route.query.sort) ? route.query.sort : selected.value.length === 2 ? 'combo' : 'total'))
const setQuery = (patch) => router.replace({ query: { ...route.query, ...patch } })
function toggle(type) {
  const cur = selected.value
  const next = cur.includes(type) ? cur.filter((x) => x !== type) : cur.length < 2 ? [...cur, type] : cur
  setQuery({ t: next.length ? next.join(',') : undefined, sort: undefined })
}

/** 每種能量在所有已建檔商品裡的總數（顯示在選擇鈕上） */
const grandTotals = Object.fromEntries(ENERGY_TYPES.map((type) => [type, entries.reduce((n, e) => n + countType(e.chips, type).total, 0)]))

const results = computed(() => {
  const types = selected.value
  if (!types.length) return []
  const key = sort.value
  const score = (chips) => {
    const counts = types.map((type) => ({ type, ...countType(chips, type) }))
    return {
      counts,
      total: counts.reduce((n, c) => n + c.total, 0),
      fixed: counts.reduce((n, c) => n + c.fixed, 0),
      single: counts.reduce((n, c) => n + c.single, 0),
      combo: types.length === 2 ? comboCount(chips, types[0], types[1]) : comboCount(chips, types[0], types[0]),
    }
  }
  const list = rows
    .map((e) => {
      if (!e.pack) return { ...e, ...score(e.chips) }
      // 隨機盒：只留有這種能量的那幾隻，用其中最多的一隻來排名
      const variants = e.variants
        .map((v) => ({ pokemon: v.pokemon, ...score(v.chips) }))
        .filter((v) => v.total > 0)
        .sort((a, b) => b[key] - a[key] || b.total - a.total)
      const best = variants[0]
      return { ...e, variants, counts: [], total: best?.total ?? 0, fixed: 0, single: best?.single ?? 0, combo: best?.combo ?? 0 }
    })
    .filter((r) => r.total > 0)
  // 主要排序相同時依總數，再相同就維持商品清單的順序
  return list.map((r, i) => [r, i]).sort((a, b) => b[0][key] - a[0][key] || b[0].total - a[0].total || a[1] - b[1]).map(([r]) => r)
})

// ── 商品詳情：留在這一頁用彈窗打開（?id=），不跳到商品一覽 ──
const openedId = computed(() => (typeof route.query.id === 'string' && byId.has(route.query.id) ? route.query.id : null))
const openDetail = (id) => router.push({ query: { ...route.query, id } })
const closeDetail = () => router.replace({ query: { ...route.query, id: undefined } })

const sameAsList = (ids) => ids.map(productName).join(locale.value === 'en' ? ', ' : '、')
const partsPhoto = (chips) => (chips.photo ? `${import.meta.env.BASE_URL}images/products/${chips.photo}` : null)
const metaLine = (p) => [terms.value.categories[p.category], p.priceTaxIncluded != null ? t('products.yen', { n: p.priceTaxIncluded.toLocaleString(locale.value) }) : null].filter(Boolean).join(' · ')
</script>

<template>
  <div class="container chips">
    <header>
      <h1 class="chips__title">{{ t('chips.title') }}</h1>
      <p class="chips__desc">{{ t('chips.desc') }}</p>
      <p class="chips__note">{{ t('chips.structure') }}</p>
    </header>

    <section class="chips__pick" aria-labelledby="chips-pick-title">
      <h2 id="chips-pick-title" class="chips__h2">{{ t('chips.pick') }}</h2>
      <div class="chips__types">
        <button
          v-for="type in ENERGY_TYPES"
          :key="type"
          type="button"
          class="chips__type"
          :class="{ 'chips__type--on': selected.includes(type) }"
          :aria-pressed="selected.includes(type)"
          :disabled="!selected.includes(type) && selected.length >= 2"
          @click="toggle(type)"
        >
          <EnergyPip :type="type" size="lg" />
          <span class="chips__type-name">{{ text.typeLabel(type) }}</span>
          <span class="chips__type-n">{{ grandTotals[type] }}</span>
        </button>
      </div>
    </section>

    <!-- 還沒選類型：列出已建檔的商品與各自最多的能量 -->
    <section v-if="!selected.length" aria-labelledby="chips-all-title">
      <h2 id="chips-all-title" class="chips__h2">{{ t('chips.pickHint') }}</h2>
      <ul class="chips__list">
        <li v-for="e in rows" :key="e.id" class="chips__row">
          <span class="chips__thumb">
            <img :src="productImage(e.product)" alt="" loading="lazy" width="72" height="72">
          </span>
          <div class="chips__body">
            <p class="chips__name"><button type="button" class="chips__link" @click="openDetail(e.product.id)">{{ entryName(e) }}</button><span v-if="!e.chips.verified" class="chips__flag">{{ t('chips.unverified') }}</span></p>
            <p class="chips__meta">{{ metaLine(e.product) }}</p>
            <p v-if="e.pack" class="chips__pack">{{ t('chips.packRandom', { n: e.variants.length }) }}</p>
            <p v-else class="chips__tops">
              <span v-for="[type, n] in typeTotals(e.chips).slice(0, 4)" :key="type" class="chips__top"><EnergyPip :type="type" size="sm" />{{ n }}</span>
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section v-else aria-labelledby="chips-result-title">
      <div class="chips__resultbar">
        <h2 id="chips-result-title" class="chips__h2" role="status" aria-live="polite">
          <EnergyPip v-for="type in selected" :key="type" :type="type" size="sm" />
          {{ t('chips.found', { n: results.length }) }}
        </h2>
        <label class="chips__sort">
          <span class="sr-only">{{ t('chips.sortLabel') }}</span>
          <select :value="sort" @change="setQuery({ sort: $event.target.value })">
            <option value="combo">{{ t('chips.sortCombo') }}</option>
            <option value="total">{{ t('chips.sortTotal') }}</option>
            <option value="fixed">{{ t('chips.sortFixed') }}</option>
            <option value="single">{{ t('chips.sortSingle') }}</option>
          </select>
        </label>
        <button type="button" class="chips__clear" @click="setQuery({ t: undefined, sort: undefined })">{{ t('chips.clear') }} ✕</button>
      </div>

      <ol class="chips__list">
        <li v-for="(r, i) in results" :key="r.id" class="chips__row">
          <span class="chips__rank" aria-hidden="true">{{ i + 1 }}</span>
          <span class="chips__thumb">
            <img :src="productImage(r.product)" alt="" loading="lazy" width="72" height="72">
          </span>
          <div class="chips__body">
            <p class="chips__name"><button type="button" class="chips__link" @click="openDetail(r.product.id)">{{ entryName(r) }}</button><span v-if="!r.chips.verified" class="chips__flag">{{ t('chips.unverified') }}</span></p>
            <p class="chips__meta">{{ metaLine(r.product) }}</p>
            <template v-if="r.pack">
              <p class="chips__pack">{{ t('chips.packDepends') }}</p>
              <ul class="chips__variants">
                <li v-for="v in r.variants" :key="v.pokemon">
                  <span class="chips__variant-name">{{ text.pokemonLabel(v.pokemon) }}</span>
                  <span v-for="c in v.counts" :key="c.type" class="chips__top"><EnergyPip :type="c.type" size="sm" />{{ c.total }}</span>
                  <span v-if="v.combo" class="chips__variant-combo"><EnergyFace :energies="selected.length === 2 ? selected : [selected[0], selected[0]]" size="sm" />× {{ v.combo }}</span>
                </li>
              </ul>
            </template>
            <template v-else>
            <p v-if="r.chips.sameAs" class="chips__meta">{{ t('chips.sameAs', { list: sameAsList(r.chips.sameAs) }) }}</p>
            <p class="chips__combo">
              <EnergyFace :energies="selected.length === 2 ? selected : [selected[0], selected[0]]" size="sm" />
              {{ t('chips.combo', { n: r.combo }) }}
            </p>
            <div class="chips__counts">
              <div v-for="c in r.counts" :key="c.type" class="chips__count">
                <p class="chips__count-head"><EnergyPip :type="c.type" size="sm" /> {{ t('chips.total', { n: c.total }) }}</p>
                <dl>
                  <div><dt>{{ t('chips.fixed') }}</dt><dd>× {{ c.fixed }}</dd></div>
                  <div><dt>{{ t('chips.single') }}</dt><dd>× {{ c.single }}</dd></div>
                  <div><dt>{{ t('chips.doubleBoth') }}</dt><dd>× {{ c.doubleBoth }}</dd></div>
                  <div><dt>{{ t('chips.doubleHalf') }}</dt><dd>× {{ c.doubleHalf }}</dd></div>
                </dl>
              </div>
            </div>
            <a v-if="partsPhoto(r.chips)" class="chips__photo" :href="partsPhoto(r.chips)" target="_blank" rel="noopener">{{ t('chips.photo') }} ↗</a>
            </template>
          </div>
        </li>
      </ol>
    </section>

    <section v-if="withoutData.length" aria-labelledby="chips-none-title">
      <h2 id="chips-none-title" class="chips__h2">{{ t('chips.noDataTitle') }}</h2>
      <ul class="chips__none">
        <li v-for="p in withoutData" :key="p.id">
          <button type="button" class="chips__textlink" @click="openDetail(p.id)">{{ productName(p) }}</button>
          <span class="chips__meta">{{ p.category === 'explore' ? t('chips.random') : t('chips.unknown') }}</span>
        </li>
      </ul>
    </section>

    <ProductDetailModal :product-id="openedId" :finder-link="false" @close="closeDetail" />

    <p class="chips__source">{{ t('chips.source') }}</p>
    <RouterLink v-if="isDev" :to="{ name: 'chip-review', params: { locale } }" class="chips__review">{{ t('chips.review') }} →</RouterLink>
  </div>
</template>

<style scoped>
.chips { display: flex; flex-direction: column; gap: 18px; }
.chips__title { font-size: var(--fs-title); }
.chips__desc { margin-top: 4px; color: var(--text-secondary); }
.chips__note { margin-top: 8px; padding: 10px 12px; font-size: var(--fs-md); line-height: 1.7; color: var(--text-secondary); background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.chips__h2 { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 10px; font-size: var(--fs-base); }

.chips__types { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.chips__type {
  display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 10px 4px;
  font: inherit; color: var(--text-primary); background: var(--bg-card); border: 2px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
}
.chips__type:hover:not(:disabled) { border-color: var(--border-light); background: var(--bg-card-hover); }
.chips__type:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.chips__type:disabled { opacity: 0.4; cursor: not-allowed; }
.chips__type--on { border-color: var(--accent); background: var(--accent-soft); }
.chips__type-name { font-size: var(--fs-sm); font-weight: 700; }
.chips__type-n { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }

.chips__resultbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
.chips__resultbar .chips__h2 { flex: 1; margin: 0; }
.chips__sort select { height: 40px; padding: 0 8px; font: inherit; font-size: 16px; color: var(--text-primary); background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm); }
.chips__clear { min-height: 40px; padding: 0 12px; font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary); background: transparent; border: 1px solid var(--border-light); border-radius: var(--radius-sm); cursor: pointer; }
.chips__sort select:focus-visible, .chips__clear:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.chips__list { display: flex; flex-direction: column; gap: 8px; list-style: none; }
/* 整列都可以點：商品名稱的連結延伸蓋住整張卡，點進去看商品詳情與能量構成 */
.chips__row { position: relative; transition: border-color 0.15s, background 0.15s; }
.chips__row:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.chips__link { padding: 0; font: inherit; font-weight: inherit; color: inherit; text-align: left; background: none; border: 0; cursor: pointer; }
.chips__textlink { padding: 0; font: inherit; color: var(--accent-text); text-decoration: underline; background: none; border: 0; cursor: pointer; }
.chips__textlink:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.chips__link::after { content: ''; position: absolute; inset: 0; border-radius: var(--radius); }
.chips__link:focus-visible { outline: none; }
.chips__link:focus-visible::after { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.chips__photo { position: relative; z-index: 1; }
.chips__row { display: flex; gap: 12px; padding: 12px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.chips__rank { flex: none; width: 1.8rem; font-size: var(--fs-lg); font-weight: 800; color: var(--accent-text); text-align: center; font-variant-numeric: tabular-nums; }
.chips__thumb { flex: none; width: 72px; height: 72px; overflow: hidden; background: #fff; border-radius: var(--radius-sm); }
.chips__thumb img { width: 100%; height: 100%; object-fit: contain; }
.chips__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.chips__name { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-weight: 800; }
.chips__flag { padding: 1px 8px; font-size: var(--fs-xs); font-weight: 700; color: var(--warning); border: 1px solid currentColor; border-radius: 999px; }
.chips__meta { font-size: var(--fs-sm); color: var(--text-muted); }
.chips__pack { font-size: var(--fs-sm); color: var(--text-secondary); }
.chips__variants { display: flex; flex-direction: column; gap: 4px; list-style: none; }
.chips__variants li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 4px 10px; font-size: var(--fs-md); background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); }
.chips__variant-name { min-width: 5em; font-weight: 700; }
.chips__variant-combo { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-variant-numeric: tabular-nums; }
.chips__tops { display: flex; flex-wrap: wrap; gap: 10px; }
.chips__top { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-variant-numeric: tabular-nums; }
.chips__combo { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-md); font-weight: 700; }
.chips__counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; }
.chips__count { padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); }
.chips__count-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; font-weight: 800; }
.chips__count dl > div { display: flex; justify-content: space-between; gap: 8px; font-size: var(--fs-sm); color: var(--text-secondary); }
.chips__count dd { font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text-primary); }
.chips__photo { align-self: flex-start; font-size: var(--fs-sm); }

.chips__none { display: flex; flex-direction: column; gap: 6px; list-style: none; }
.chips__none li { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; padding: 8px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); }
.chips__source { font-size: var(--fs-sm); line-height: 1.7; color: var(--text-muted); }
.chips__review { align-self: flex-start; font-size: var(--fs-md); font-weight: 700; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
