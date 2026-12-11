<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { DEX, DEX_STATS } from '../game/dex.js'
import { DICE } from '../game/dice.js'
import { CHIP_PRODUCT_IDS } from '../game/chips.js'
import faq from '../data/faq.json'
import { PRODUCTS, isUpcoming, releaseKey, productImage, releaseDateText } from '../game/products.js'
import { latestUpdates, UPDATE_ROUTES } from '../game/updates.js'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'
import { EVENTS_SITE } from '../links.js'

const { t, locale } = useI18n()
const { productName } = useProductName()
const text = usePlakoroText()

// 最新更新：最近幾次資料變動
const updates = latestUpdates(5)
const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }))
const counts = (c) => ['added', 'changed', 'removed'].filter((k) => c[k]).map((k) => t(`home.updates.${k}`, { n: c[k] })).join(locale.value === 'en' ? ', ' : '、')
// 新增的商品與寶可夢列出名稱（最多 4 個）
const names = (c) => (c.ids ?? []).slice(0, 4).map((id) => (c.kind === 'products' ? productName(id) : text.pokemonLabel(id)))
// 尚未發售的商品，最快發售的排前面
const upcoming = PRODUCTS.filter((p) => isUpcoming(p)).sort((a, b) => releaseKey(a).localeCompare(releaseKey(b)))

// 查資料的入口，每張卡帶上目前收錄的數量
const cards = computed(() => [
  { key: 'moves', meta: t('home.cards.moves.meta', { pokemon: DEX_STATS.pokemon, moves: DEX_STATS.moves }) },
  { key: 'dice', meta: t('dice.count', { n: DICE.length }) },
  { key: 'chips', meta: t('home.cards.chips.meta', { n: CHIP_PRODUCT_IDS.length }) },
  { key: 'products', meta: t('products.count', { n: PRODUCTS.length }) },
  { key: 'rules', meta: t('rules.count', { n: faq.items.length }) },
])
// 首頁主視覺：幾顆可以對戰的角色骰
const heroDice = DEX.filter((p) => p.playable).slice(0, 4)
</script>

<template>
  <div class="container home">
    <header class="home__hero">
      <div class="home__hero-text">
        <p class="home__eyebrow">{{ t('site.tag') }}</p>
        <h1 class="home__title">{{ t('home.title') }}</h1>
        <p class="home__lead">{{ t('home.lead') }}</p>
        <div class="home__cta">
          <RouterLink :to="{ name: 'battle', params: { locale } }" class="home__btn home__btn--primary">{{ t('home.cta.battle') }}</RouterLink>
          <RouterLink :to="{ name: 'pvp', params: { locale } }" class="home__btn">{{ t('home.cta.pvp') }}</RouterLink>
          <RouterLink :to="{ name: 'builder', params: { locale } }" class="home__btn">{{ t('home.cta.builder') }}</RouterLink>
          <RouterLink :to="{ name: 'hp', params: { locale } }" class="home__btn">{{ t('home.cta.hp') }}</RouterLink>
        </div>
        <p class="home__cta-note">{{ t('home.cta.note', { n: DEX_STATS.playable, total: DEX_STATS.pokemon }) }}</p>
      </div>
      <div class="home__hero-dice" aria-hidden="true">
        <img v-for="p in heroDice" :key="p.id" :src="text.pokemonImage(p.id)" alt="" width="96" height="96">
      </div>
    </header>

    <section class="home__section" aria-labelledby="home-data">
      <h2 id="home-data" class="home__section-title">{{ t('home.dataTitle') }}</h2>
      <ul class="home__grid">
        <li v-for="c in cards" :key="c.key">
          <RouterLink :to="{ name: c.key, params: { locale } }" class="home__card">
            <span class="home__card-title">{{ t(`home.cards.${c.key}.title`) }}<span class="home__card-arrow" aria-hidden="true">→</span></span>
            <span class="home__card-desc">{{ t(`home.cards.${c.key}.desc`) }}</span>
            <span class="home__card-meta">{{ c.meta }}</span>
          </RouterLink>
        </li>
      </ul>
    </section>

    <!-- 官方活動：連到 BANDAI 的活動網站，本站不轉載活動內容 -->
    <section class="home__section home__events" aria-labelledby="home-events">
      <div class="home__events-text">
        <h2 id="home-events" class="home__section-title">{{ t('home.events.title') }}</h2>
        <p class="home__events-desc">{{ t('home.events.desc') }}</p>
        <p class="home__events-how">{{ t('home.events.how') }}</p>
      </div>
      <div class="home__events-action">
        <a :href="EVENTS_SITE" target="_blank" rel="noopener" class="home__btn home__btn--primary">{{ t('home.events.cta') }}<span aria-hidden="true" class="home__ext">↗</span></a>
        <p class="home__events-note">{{ t('home.events.note') }}</p>
      </div>
    </section>

    <section v-if="upcoming.length" class="home__section" aria-labelledby="home-upcoming">
      <div class="home__section-head">
        <h2 id="home-upcoming" class="home__section-title">{{ t('home.upcoming.title') }}</h2>
        <RouterLink :to="{ name: 'products', params: { locale } }" class="home__section-more">{{ t('home.upcoming.all') }} →</RouterLink>
      </div>
      <ul class="home__upcoming">
        <li v-for="p in upcoming" :key="p.id">
          <RouterLink :to="{ name: 'products', params: { locale }, query: { id: p.id } }" class="home__up">
            <img v-if="productImage(p)" :src="productImage(p)" alt="" class="home__up-img" loading="lazy" />
            <span class="home__up-body">
              <span class="home__up-name">{{ productName(p) }}</span>
              <span class="home__up-meta">{{ releaseDateText(p, locale) ? t('products.planned', { date: releaseDateText(p, locale) }) : t('products.noDate') }}</span>
              <span class="home__up-meta">{{ p.priceTaxIncluded ? t('products.yen', { n: p.priceTaxIncluded.toLocaleString() }) : t('products.noPrice') }}</span>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>

    <section v-if="updates.length" class="home__section" aria-labelledby="home-updates">
      <h2 id="home-updates" class="home__section-title">{{ t('home.updates.title') }}</h2>
      <ol class="home__updates">
        <li v-for="e in updates" :key="e.date" class="home__update">
          <time :datetime="e.date" class="home__update-date">{{ dayFormat.format(new Date(e.date)) }}</time>
          <ul class="home__update-list">
            <li v-for="c in e.changes" :key="c.kind">
              <RouterLink :to="{ name: UPDATE_ROUTES[c.kind], params: { locale } }" class="home__update-kind">{{ t(`home.updates.kinds.${c.kind}`) }}</RouterLink>
              <span class="home__update-counts">{{ counts(c) }}</span>
              <span v-if="names(c).length" class="home__update-names">{{ names(c).join(locale === 'en' ? ', ' : '、') }}{{ c.ids.length > 4 ? '…' : '' }}</span>
            </li>
          </ul>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.home { display: flex; flex-direction: column; gap: 28px; }

.home__hero {
  display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 28px;
  background: linear-gradient(135deg, var(--accent-soft), transparent 70%), var(--bg-card);
  border: 1px solid var(--border); border-radius: var(--radius);
}
.home__hero-text { min-width: 0; }
.home__eyebrow { font-size: var(--fs-xs); font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.home__title { font-size: clamp(1.7rem, 5vw, 2.4rem); }
.home__lead { max-width: 34em; margin-top: 8px; color: var(--text-secondary); line-height: 1.7; }
.home__cta { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
.home__btn {
  display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 22px;
  font-weight: 800; line-height: 1.3; text-align: center; text-wrap: balance; color: var(--text-primary); text-decoration: none;
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.home__btn:hover { background: var(--bg-card-hover); }
.home__btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.home__btn--primary { color: var(--on-accent); background: var(--accent-strong); border-color: transparent; }
.home__btn--primary:hover { background: var(--accent-strong); filter: brightness(1.12); }
.home__cta-note { margin-top: 10px; font-size: var(--fs-sm); color: var(--text-muted); }
.home__hero-dice { flex: none; display: grid; grid-template-columns: repeat(2, 96px); gap: 10px; }
.home__hero-dice img { width: 96px; height: 96px; object-fit: contain; background: #fff; border-radius: 16px; }
.home__hero-dice img:nth-child(odd) { transform: translateY(10px); }
@media (max-width: 720px) {
  .home__hero { padding: 20px 18px; }
  .home__hero-dice { display: none; }
  /* 手機上兩個一排：左右留白縮小，字太長換行時也置中 */
  .home__btn { flex: 1 1 140px; padding: 6px 12px; }
}

.home__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; list-style: none; }
.home__card {
  display: flex; flex-direction: column; gap: 6px; height: 100%; padding: 16px 18px;
  color: var(--text-primary); text-decoration: none;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
  transition: border-color 0.15s, background 0.15s;
}
.home__card:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.home__card:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.home__card-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--fs-lg); font-weight: 800; }
.home__card-arrow { color: var(--accent-text); }
.home__card-desc { flex: 1; font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); }
.home__card-meta { font-size: var(--fs-sm); font-weight: 700; color: var(--text-muted); font-variant-numeric: tabular-nums; }

.home__section { display: flex; flex-direction: column; gap: 10px; }
.home__section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.home__section-title { font-size: var(--fs-xl); }
.home__section-more { font-size: var(--fs-md); font-weight: 700; color: var(--accent-text); text-decoration: none; }
.home__upcoming { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; list-style: none; }
.home__up { display: flex; align-items: center; gap: 12px; height: 100%; padding: 12px; color: var(--text-primary); text-decoration: none; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.home__up:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.home__up:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.home__up-img { width: 72px; height: 72px; flex: none; object-fit: contain; border-radius: 8px; background: #fff; }
.home__up-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.home__up-name { font-weight: 800; line-height: 1.4; }
.home__up-meta { font-size: var(--fs-sm); color: var(--text-secondary); }

.home__updates { display: flex; flex-direction: column; gap: 10px; list-style: none; }
.home__update { display: grid; grid-template-columns: 11em 1fr; gap: 4px 16px; padding: 12px 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.home__update-date { font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.home__update-list { display: flex; flex-direction: column; gap: 4px; list-style: none; font-size: var(--fs-md); }
.home__update-list li { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; }
.home__update-kind { font-weight: 800; color: var(--accent-text); text-decoration: none; }
.home__update-kind:hover { text-decoration: underline; }
.home__update-names { flex-basis: 100%; font-size: var(--fs-sm); color: var(--text-secondary); }
.home__events {
  flex-direction: row; align-items: center; justify-content: space-between; gap: 16px 24px; padding: 18px 20px;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
}
.home__ext { margin-left: 6px; }
.home__events-desc { margin-top: 4px; color: var(--text-secondary); line-height: 1.7; }
.home__events-how { margin-top: 4px; font-size: var(--fs-md); color: var(--text-muted); line-height: 1.6; }
.home__events-action { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.home__events-note { max-width: 20em; font-size: var(--fs-xs); color: var(--text-muted); text-align: right; }
@media (max-width: 720px) {
  .home__events { flex-direction: column; align-items: stretch; }
  .home__events-action { align-items: stretch; }
  .home__events-note { max-width: none; text-align: left; }
}
@media (max-width: 560px) { .home__update { grid-template-columns: 1fr; } }

</style>
