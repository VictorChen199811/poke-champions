<script setup>
// 商品詳情彈窗：價格、發售日、登場寶可夢、內容物、能量構成。商品一覽與晶片搜尋器共用，在原本的頁面上直接打開。
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PkModal from './ui/PkModal.vue'
import PkButton from './ui/PkButton.vue'
import EnergyPip from './EnergyPip.vue'
import EnergyFace from './EnergyFace.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'
import { useProductFormat } from '../game/useProductFormat.js'
import { dexById } from '../game/dex.js'
import { PRODUCTS, productImages, isUpcoming } from '../game/products.js'
import { CHIP_ENTRIES } from '../game/chips.js'
import { DICE, diceImage } from '../game/dice.js'
import cards from '../data/cards.json'

const props = defineProps({
  /** 要顯示的商品；null 表示關閉 */
  productId: { type: String, default: null },
  /** 能量構成底下要不要放「到晶片搜尋器」的連結（已經在晶片搜尋器時不用） */
  finderLink: { type: Boolean, default: true },
})
const emit = defineEmits(['close'])

const { t, locale } = useI18n()
const text = usePlakoroText()
const { productName, terms } = useProductName()
const { releaseText, priceText } = useProductFormat()

const opened = computed(() => {
  const p = PRODUCTS.find((x) => x.id === props.productId)
  return p ? { ...p, name: productName(p), allPokemon: [...new Set([...p.featured, ...p.pokemon])], upcoming: isUpcoming(p) } : null
})

// 商品照片：有多張時下面排一列縮圖，點縮圖換上面那張大圖
const images = computed(() => (opened.value ? productImages(opened.value) : []))
const shown = ref(0)
watch(() => props.productId, () => (shown.value = 0))

/** 開啟中的商品的能量構成：一般商品一筆；探險盒組是每隻寶可夢各一筆；沒有資料就是空的 */
const energy = computed(() => (opened.value ? CHIP_ENTRIES.filter((e) => e.productId === opened.value.id) : []))
const energyRows = (chips) => [
  { key: 'fixed', label: t('chips.fixed'), faces: [...chips.convex, ...chips.concave].map((x) => [x]) },
  { key: 'single', label: t('products.energySingle'), faces: chips.single.map((x) => [x]) },
  { key: 'double', label: t('products.energyDouble'), faces: chips.double },
].filter((r) => r.faces.length)

// ── 探險盒組：一盒隨機一隻，把每一隻那盒會有什麼分開列出來 ──
const isRandomBox = computed(() => opened.value?.category === 'explore')
const FINISH_ORDER = ['standard', 'clear', 'glitter']
const boxes = computed(() => {
  if (!isRandomBox.value) return []
  const p = opened.value
  return p.pokemon.map((id) => ({
    id,
    type: dexById.get(id)?.type,
    // 角色骰的款式：原色、透明、亮粉各有 A、B 兩款
    dice: DICE.filter((d) => d.product === p.id && d.pokemon === id)
      .sort((a, b) => FINISH_ORDER.indexOf(a.finish) - FINISH_ORDER.indexOf(b.finish) || String(a.variant).localeCompare(String(b.variant))),
    moveCards: cards.moves.filter((m) => m.pokemon === id && m.products.includes(p.id)).length,
    chips: energy.value.find((e) => e.pokemon === id)?.chips ?? null,
  }))
})
const dieCaption = (d) => [d.variant ? t('dice.variant', { v: d.variant }) : null, t(`dice.finish.${d.finish}`)].filter(Boolean).join(t('site.detailSep'))

const contentLabel = (c) => {
  const base = terms.value.items[c.item] ?? c.nameJa
  if (!c.pokemon) return base
  const detail = `${text.pokemonLabel(c.pokemon)}${c.finish ? `・${terms.value.finish[c.finish] ?? c.finish}` : ''}`
  return locale.value === 'en' ? `${base} (${detail.replace('・', ', ')})` : `${base}（${detail}）`
}
</script>

<template>
  <PkModal :open="!!opened" :title="opened?.name ?? ''" @close="emit('close')">
    <template v-if="opened">
      <div class="pd">
        <div v-if="images.length" class="pd__gallery">
        <a class="pd__img" :href="images[shown]" target="_blank" rel="noopener" :title="t('products.imageOpen')">
          <img :src="images[shown]" :alt="t('products.imageAlt', { name: opened.name, n: shown + 1, total: images.length })" width="480" height="480">
        </a>
        <div v-if="images.length > 1" class="pd__thumbs" role="group" :aria-label="t('products.imagesLabel')">
          <button
            v-for="(src, i) in images"
            :key="src"
            type="button"
            class="pd__thumb"
            :class="{ 'pd__thumb--on': i === shown }"
            :aria-pressed="i === shown"
            :aria-label="t('products.imageN', { n: i + 1, total: images.length })"
            @click="shown = i"
          >
            <img :src="src" alt="" loading="lazy" width="72" height="72">
          </button>
        </div>
      </div>
        <p class="prod__tags">
          <span class="prod__tag" :class="`prod__tag--${opened.category}`">{{ terms.categories[opened.category] }}</span>
          <span v-for="tag in opened.tagsJa" :key="tag" class="prod__tag">{{ terms.tags[tag] ?? tag }}</span>
          <span v-if="opened.category === 'explore'" class="prod__tag">{{ t('products.random') }}</span>
          <span v-if="opened.upcoming" class="prod__tag prod__tag--soon">{{ t('products.upcoming') }}</span>
        </p>
        <p v-if="locale !== 'ja'" class="pd__ja" lang="ja">{{ opened.nameJa }}</p>
        <p v-if="isRandomBox" class="pd__random" role="note">
          <strong>{{ t('products.randomTitle') }}</strong>
          {{ t('products.randomNotice', { n: opened.pokemon.length }) }}
        </p>
        <dl class="pd__meta">
          <div><dt>{{ terms.labels.price }}</dt><dd>{{ priceText(opened) }}</dd></div>
          <div><dt>{{ terms.labels.releaseDate }}</dt><dd>{{ releaseText(opened) }}</dd></div>
        </dl>

        <section v-if="opened.allPokemon.length && !isRandomBox">
          <h3 class="pd__h3">{{ opened.pokemon.length ? t('products.pokemonTitle') : t('products.featuredTitle') }}</h3>
          <ul class="pd__mons">
            <li v-for="id in opened.allPokemon" :key="id">
              <RouterLink :to="{ name: 'pokemon-moves', params: { locale, pokemon: id } }" class="pd__mon">
                <EnergyPip :type="dexById.get(id).type" size="sm" />{{ text.pokemonLabel(id) }}
              </RouterLink>
            </li>
          </ul>
          <p v-if="opened.category === 'explore'" class="pd__note">{{ terms.labels.randomOne }}</p>
        </section>

        <section v-if="opened.contents.length">
          <h3 class="pd__h3">{{ t(isRandomBox ? 'products.perBoxTitle' : 'products.contentsTitle', { n: opened.contents.length }) }}</h3>
          <ul class="pd__contents">
            <li v-for="(c, i) in opened.contents" :key="i"><span>{{ contentLabel(c) }}</span><span class="pd__count">× {{ c.count }}</span></li>
          </ul>
        </section>

        <!-- 探險盒組：每一隻那一盒的內容（角色骰款式、晶片、招式卡） -->
        <section v-if="isRandomBox && boxes.length">
          <h3 class="pd__h3">{{ t('products.boxesTitle', { n: boxes.length }) }}</h3>
          <div class="pd__boxes">
            <article v-for="b in boxes" :key="b.id" class="pd__box">
              <h4 class="pd__box-name">
                <EnergyPip v-if="b.type" :type="b.type" size="sm" />{{ text.pokemonLabel(b.id) }}
                <RouterLink :to="{ name: 'pokemon-moves', params: { locale, pokemon: b.id } }" class="pd__box-link">{{ t('products.boxMoves', { n: b.moveCards }) }} →</RouterLink>
              </h4>
              <ul v-if="b.dice.length" class="pd__box-dice">
                <li v-for="d in b.dice" :key="d.id">
                  <img :src="diceImage(d.thumb)" :alt="`${text.pokemonLabel(b.id)} ${dieCaption(d)}`" loading="lazy" width="120" height="120">
                  <span>{{ dieCaption(d) }}</span>
                </li>
              </ul>
              <dl v-if="b.chips" class="pd__energy-rows pd__box-chips">
                <div v-for="r in energyRows(b.chips)" :key="r.key">
                  <dt>{{ r.label }}<span class="pd__energy-n">× {{ r.faces.length }}</span><span v-if="!b.chips.verified" class="prod__tag prod__tag--soon">{{ t('chips.unverified') }}</span></dt>
                  <dd><EnergyFace v-for="(face, i) in r.faces" :key="i" :energies="face" size="lg" /></dd>
                </div>
              </dl>
              <p v-else class="pd__note">{{ t('chips.unknown') }}</p>
            </article>
          </div>
        </section>

        <section v-if="energy.length && !isRandomBox" class="pd__energy">
          <h3 class="pd__h3">
            {{ t('products.energyTitle') }}
            <span v-if="!energy[0].chips.verified" class="prod__tag prod__tag--soon">{{ t('chips.unverified') }}</span>
          </h3>
          <p v-if="energy[0].chips.sameAs" class="pd__note">{{ t('chips.sameAs', { list: energy[0].chips.sameAs.map(productName).join(locale === 'en' ? ', ' : '、') }) }}</p>
          <div v-for="e in energy" :key="e.id" class="pd__energy-block">
            <dl class="pd__energy-rows">
              <div v-for="r in energyRows(e.chips)" :key="r.key">
                <dt>{{ r.label }}<span class="pd__energy-n">× {{ r.faces.length }}</span></dt>
                <dd><EnergyFace v-for="(face, i) in r.faces" :key="i" :energies="face" size="lg" /></dd>
              </div>
            </dl>
          </div>
          <RouterLink v-if="finderLink" :to="{ name: 'chips', params: { locale } }" class="pd__energy-link">{{ t('products.energyFinder') }} →</RouterLink>
        </section>

        <p class="pd__links">
          <a :href="opened.officialUrl" target="_blank" rel="noopener">{{ t('products.official') }} ↗</a>
          <a v-if="opened.hobbyUrl" :href="opened.hobbyUrl" target="_blank" rel="noopener">{{ t('products.hobby') }} ↗</a>
        </p>
        <div class="pd__actions"><PkButton @click="emit('close')">{{ t('site.close') }}</PkButton></div>
      </div>
    </template>
  </PkModal>
</template>

<style scoped>
.prod__tags { display: flex; flex-wrap: wrap; gap: 4px; }
.prod__tags { display: flex; flex-wrap: wrap; gap: 4px; }
.prod__tag { padding: 1px 8px; font-size: var(--fs-xs); font-weight: 700; color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: 999px; }
.prod__tag--start { color: var(--info); border-color: currentColor; }
.prod__tag--explore { color: var(--success); border-color: currentColor; }
.prod__tag--evolution, .prod__tag--tera { color: var(--accent-text); border-color: currentColor; }
.prod__tag--soon { color: var(--warning); border-color: currentColor; }

.pd { display: flex; flex-direction: column; gap: 12px; }
.pd__gallery { display: flex; flex-direction: column; gap: 8px; }
.pd__img { display: block; background: #fff; border-radius: var(--radius-sm); }
.pd__img img { display: block; width: 100%; height: auto; max-height: 340px; object-fit: contain; }
.pd__img:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pd__thumbs { display: flex; flex-wrap: wrap; gap: 6px; }
.pd__thumb { width: 64px; height: 64px; padding: 0; overflow: hidden; background: #fff; border: 2px solid var(--border-light); border-radius: var(--radius-xs); cursor: pointer; }
.pd__thumb img { display: block; width: 100%; height: 100%; object-fit: contain; }
.pd__thumb:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pd__thumb--on { border-color: var(--accent); }
.pd__ja { font-size: var(--fs-sm); color: var(--text-muted); }
.pd__meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
.pd__meta > div { padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-xs); }
.pd__meta dt { font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); }
.pd__meta dd { font-weight: 700; }
.pd__h3 { margin-bottom: 6px; font-size: var(--fs-md); }
.pd__mons { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; }
.pd__mon { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; font-size: var(--fs-md); text-decoration: none; border: 1px solid var(--border-light); border-radius: 999px; }
.pd__mon:hover { border-color: var(--accent); background: var(--accent-soft); }
.pd__note { margin-top: 6px; font-size: var(--fs-sm); color: var(--text-muted); }
.pd__contents { list-style: none; border: 1px solid var(--border); border-radius: var(--radius-xs); }
.pd__contents li { display: flex; justify-content: space-between; gap: 10px; padding: 6px 10px; font-size: var(--fs-md); }
.pd__contents li + li { border-top: 1px solid var(--border); }
.pd__count { flex: none; font-weight: 700; font-variant-numeric: tabular-nums; }
.pd__random { padding: 10px 12px; font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); background: var(--bg-elevated); border: 1px solid var(--warning); border-radius: var(--radius-sm); }
.pd__random strong { display: block; color: var(--warning); }
.pd__boxes { display: flex; flex-direction: column; gap: 10px; }
.pd__box { display: flex; flex-direction: column; gap: 8px; padding: 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.pd__box-name { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: var(--fs-base); }
.pd__box-link { margin-left: auto; font-size: var(--fs-sm); font-weight: 700; text-decoration: none; }
.pd__box-link:hover { text-decoration: underline; }
/* 原色、透明、亮粉各 A、B 兩款：寬的時候六顆排一列，窄的時候三顆一列 */
.pd__box-dice { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; list-style: none; }
@media (max-width: 480px) { .pd__box-dice { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.pd__box-dice li { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: var(--fs-xs); font-weight: 700; color: var(--text-secondary); text-align: center; }
.pd__box-dice img { width: 100%; height: auto; aspect-ratio: 1; object-fit: contain; background: #fff; border-radius: var(--radius-xs); }
.pd__box-chips dt .prod__tag { margin-left: 4px; }
.pd__energy { padding: 12px; border: 1px dashed var(--border-light); border-radius: var(--radius-sm); }
.pd__energy .pd__h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.pd__energy-block + .pd__energy-block { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
.pd__energy-mon { margin-bottom: 4px; font-weight: 800; }
.pd__energy-rows { display: flex; flex-direction: column; gap: 10px; }
.pd__energy-rows dt { display: flex; align-items: baseline; gap: 8px; margin-bottom: 4px; font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.pd__energy-n { font-weight: 600; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.pd__energy-rows dd { display: flex; flex-wrap: wrap; gap: 5px; }
.pd__energy-link { display: inline-block; margin-top: 10px; font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.pd__energy-link:hover { text-decoration: underline; }
.pd__links { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: var(--fs-md); }
.pd__actions { display: flex; justify-content: flex-end; }
</style>
