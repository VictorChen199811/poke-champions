<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { DEX_STATS } from '../game/dex.js'
import { PRODUCTS, isUpcoming, releaseKey, productImage, releaseDateText } from '../game/products.js'
import { latestUpdates, UPDATE_ROUTES } from '../game/updates.js'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'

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

// 還沒做好的功能先列出來並標示「製作中」，不給連結
const cards = computed(() => [
  { key: 'battle', route: 'battle' },
  { key: 'pvp', route: 'pvp' },
  { key: 'moves', route: 'moves' },
  { key: 'rules', route: 'rules' },
  { key: 'products', route: 'products' },
  { key: 'dice', route: 'dice' },
  { key: 'chips', route: 'chips' },
])
const stats = [
  { key: 'pokemon', value: DEX_STATS.pokemon },
  { key: 'moves', value: DEX_STATS.moves },
  { key: 'playable', value: DEX_STATS.playable },
]
</script>

<template>
  <div class="container home">
    <header class="home__hero">
      <p class="home__eyebrow">{{ t('plakoro.eyebrow') }}</p>
      <h1 class="home__title">{{ t('home.title') }}</h1>
      <p class="home__lead">{{ t('home.lead') }}</p>
    </header>

    <ul class="home__grid">
      <li v-for="c in cards" :key="c.key">
        <RouterLink v-if="c.route" :to="{ name: c.route, params: { locale } }" class="home__card home__card--link">
          <span class="home__card-title">{{ t(`home.cards.${c.key}.title`) }}</span>
          <span class="home__card-desc">{{ t(`home.cards.${c.key}.desc`) }}</span>
          <span class="home__card-go">{{ t('home.open') }} →</span>
        </RouterLink>
        <div v-else class="home__card home__card--soon">
          <span class="home__card-title">{{ t(`home.cards.${c.key}.title`) }}<span class="home__soon">{{ t('home.soon') }}</span></span>
          <span class="home__card-desc">{{ t(`home.cards.${c.key}.desc`) }}</span>
        </div>
      </li>
    </ul>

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

    <dl class="home__stats">
      <div v-for="s in stats" :key="s.key" class="home__stat">
        <dd class="home__stat-value">{{ s.value }}</dd>
        <dt class="home__stat-label">{{ t(`home.stats.${s.key}`) }}</dt>
      </div>
    </dl>

    <p class="home__disclaimer">{{ t('plakoro.disclaimer') }}</p>
  </div>
</template>

<style scoped>
.home { display: flex; flex-direction: column; gap: 24px; }
.home__eyebrow { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.home__title { font-size: clamp(1.8rem, 5vw, 2.6rem); }
.home__lead { max-width: 46em; margin-top: 8px; color: var(--text-secondary); line-height: 1.7; }

.home__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; list-style: none; }
.home__card {
  display: flex; flex-direction: column; gap: 6px; height: 100%; padding: 18px;
  color: var(--text-primary); text-decoration: none;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
}
.home__card--link { transition: border-color 0.15s, background 0.15s; }
.home__card--link:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.home__card--link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.home__card--soon { color: var(--text-secondary); background: var(--bg-glass); border-style: dashed; }
.home__card-title { display: flex; align-items: center; gap: 8px; font-size: 1.1rem; font-weight: 800; }
.home__card-desc { flex: 1; font-size: 0.88rem; line-height: 1.6; color: var(--text-secondary); }
.home__card-go { font-size: 0.85rem; font-weight: 700; color: var(--accent-text); }
.home__soon { padding: 1px 8px; font-size: 0.7rem; font-weight: 700; color: var(--text-muted); border: 1px solid var(--border-light); border-radius: 999px; }

.home__section { display: flex; flex-direction: column; gap: 10px; }
.home__section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.home__section-title { font-size: 1.2rem; }
.home__section-more { font-size: 0.85rem; font-weight: 700; color: var(--accent-text); text-decoration: none; }
.home__upcoming { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; list-style: none; }
.home__up { display: flex; align-items: center; gap: 12px; height: 100%; padding: 12px; color: var(--text-primary); text-decoration: none; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.home__up:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.home__up:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.home__up-img { width: 72px; height: 72px; flex: none; object-fit: contain; border-radius: 8px; background: #fff; }
.home__up-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.home__up-name { font-weight: 800; line-height: 1.4; }
.home__up-meta { font-size: 0.82rem; color: var(--text-secondary); }

.home__updates { display: flex; flex-direction: column; gap: 10px; list-style: none; }
.home__update { display: grid; grid-template-columns: 11em 1fr; gap: 4px 16px; padding: 12px 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.home__update-date { font-size: 0.85rem; font-weight: 700; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.home__update-list { display: flex; flex-direction: column; gap: 4px; list-style: none; font-size: 0.9rem; }
.home__update-list li { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; }
.home__update-kind { font-weight: 800; color: var(--accent-text); text-decoration: none; }
.home__update-kind:hover { text-decoration: underline; }
.home__update-names { flex-basis: 100%; font-size: 0.82rem; color: var(--text-secondary); }
@media (max-width: 560px) { .home__update { grid-template-columns: 1fr; } }

.home__stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.home__stat { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 14px 8px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); }
.home__stat-value { font-size: 1.8rem; font-weight: 800; font-variant-numeric: tabular-nums; }
.home__stat-label { font-size: 0.8rem; color: var(--text-secondary); text-align: center; }
.home__disclaimer { font-size: 0.78rem; line-height: 1.7; color: var(--text-muted); }
</style>
