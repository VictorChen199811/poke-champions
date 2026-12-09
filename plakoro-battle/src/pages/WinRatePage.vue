<script setup>
// 勝率：每隻寶可夢由電腦互打的模擬結果（scripts/simulate-matchups.mjs 產生）。
// 強度排行、點選一隻看對各對手與各招式的勝率，以及全部對戰組合的相剋表。選取的寶可夢與分頁寫在網址上。
import { computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import EnergyPip from '../components/EnergyPip.vue'
import PkSegmented from '../components/ui/PkSegmented.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { WIN_RATES, TIERS } from '../game/winRates.js'
import { db } from '../engine/index.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const router = useRouter()
const setQuery = (patch) => router.replace({ query: { ...route.query, ...patch } })

const R = WIN_RATES
const pct = (x) => `${(x * 100).toFixed(1)}%`
const typeOf = (id) => db.pokemon.get(id)?.type

const view = computed(() => (route.query.view === 'matrix' ? 'matrix' : 'ranking'))
const views = computed(() => [
  { value: 'ranking', label: t('winRate.ranking') },
  { value: 'matrix', label: t('winRate.matrix') },
])

const selected = computed(() => R.byId.get(route.query.p) ?? null)
const select = async (id) => {
  await setQuery({ p: selected.value?.id === id ? undefined : id })
  // 手機版詳細資料在列表上方，選了之後捲過去
  await nextTick()
  if (selected.value && window.matchMedia('(max-width: 760px)').matches) document.querySelector('.wr__detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const best = computed(() => selected.value?.matchups.slice(0, 5) ?? [])
const worst = computed(() => selected.value?.matchups.slice(-5).reverse() ?? [])

/** 勝率 50% 為中性；越高越綠、越低越紅 */
const heat = (rate) => {
  if (rate === null) return {}
  const d = Math.min(1, Math.abs(rate - 0.5) / 0.3)
  const color = rate >= 0.5 ? 'var(--success)' : 'var(--danger)'
  return { background: `color-mix(in srgb, ${color} ${Math.round(d * 70)}%, transparent)` }
}
</script>

<template>
  <div class="container wr">
    <header class="wr__head">
      <h1 class="wr__title">{{ t('winRate.title') }}</h1>
      <p class="wr__desc">{{ t('winRate.desc') }}</p>
      <ul class="wr__stats">
        <li><span>{{ t('winRate.totalGames') }}</span><strong>{{ R.totalGames.toLocaleString('en') }}</strong></li>
        <li><span>{{ t('winRate.firstRate') }}</span><strong>{{ pct(R.firstRate) }}</strong></li>
        <li><span>{{ t('winRate.avgTurns') }}</span><strong>{{ R.avgTurns }}</strong></li>
        <li><span>{{ t('winRate.updated') }}</span><strong>{{ R.generatedAt }}</strong></li>
      </ul>
      <p class="wr__note">{{ t('winRate.method', { n: R.gamesPerPair }) }}</p>
    </header>

    <PkSegmented :model-value="view" :options="views" :aria-label="t('winRate.viewLabel')" @update:model-value="setQuery({ view: $event === 'ranking' ? undefined : $event })" />

    <div v-if="view === 'ranking'" class="wr__cols">
      <ol class="wr__list">
        <li v-for="r in R.ranking" :key="r.id">
          <button type="button" class="wr__row" :class="{ 'wr__row--on': selected?.id === r.id }" :aria-pressed="selected?.id === r.id" @click="select(r.id)">
            <span class="wr__rank">{{ r.rank }}</span>
            <span class="wr__tier" :data-tier="r.tier">{{ r.tier }}</span>
            <img class="wr__img" :src="text.pokemonImage(r.id)" alt="" width="40" height="40" loading="lazy">
            <span class="wr__name"><EnergyPip :type="typeOf(r.id)" size="sm" />{{ text.pokemonLabel(r.id) }}</span>
            <span class="wr__bar" aria-hidden="true"><span :style="{ width: pct(r.rate) }" /></span>
            <span class="wr__pct">{{ pct(r.rate) }}</span>
          </button>
        </li>
      </ol>

      <aside class="wr__detail">
        <template v-if="selected">
          <h2 class="wr__dname">
            <img :src="text.pokemonImage(selected.id)" alt="" width="48" height="48">
            <RouterLink :to="{ name: 'pokemon-moves', params: { locale, pokemon: selected.id } }">{{ text.pokemonLabel(selected.id) }}</RouterLink>
            <span class="wr__tier" :data-tier="selected.tier">{{ selected.tier }}</span>
            <span class="wr__dpct">{{ pct(selected.rate) }}</span>
          </h2>
          <section v-for="[title, list] in [[t('winRate.best'), best], [t('winRate.worst'), worst]]" :key="title">
            <h3 class="wr__sub">{{ title }}</h3>
            <ul class="wr__mini">
              <li v-for="m in list" :key="m.id">
                <img :src="text.pokemonImage(m.id)" alt="" width="28" height="28" loading="lazy">
                <span>{{ text.pokemonLabel(m.id) }}</span>
                <strong :style="heat(m.rate)">{{ pct(m.rate) }}</strong>
              </li>
            </ul>
          </section>
          <section>
            <h3 class="wr__sub">{{ t('winRate.moves') }}</h3>
            <p class="wr__hint">{{ t('winRate.movesHint') }}</p>
            <ul class="wr__mini">
              <li v-for="m in selected.moves" :key="m.id">
                <span>{{ text.moveLabel(m.id) }}</span>
                <strong :style="heat(m.rate)">{{ pct(m.rate) }}</strong>
              </li>
            </ul>
          </section>
        </template>
        <p v-else class="wr__hint">{{ t('winRate.pick') }}</p>
      </aside>
    </div>

    <section v-else class="wr__matrix">
      <p class="wr__hint">{{ t('winRate.matrixHint') }}</p>
      <div class="wr__scroll">
        <table class="wr__table">
          <thead>
            <tr>
              <th scope="col" class="wr__corner" />
              <th v-for="id in R.order" :key="id" scope="col" :title="text.pokemonLabel(id)">
                <img :src="text.pokemonImage(id)" :alt="text.pokemonLabel(id)" width="28" height="28" loading="lazy">
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in R.order" :key="a">
              <th scope="row" class="wr__rowhead">
                <img :src="text.pokemonImage(a)" alt="" width="28" height="28" loading="lazy">
                <span>{{ text.pokemonLabel(a) }}</span>
              </th>
              <td v-for="b in R.order" :key="b" :style="heat(R.rateOf(a, b))" :title="`${text.pokemonLabel(a)} vs ${text.pokemonLabel(b)}`">
                {{ R.rateOf(a, b) === null ? '—' : Math.round(R.rateOf(a, b) * 100) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="wr__hint">{{ t('winRate.tiers', { list: TIERS.slice(0, -1).map((x) => `${x.id} ≥ ${Math.round(x.min * 100)}%`).join(' · ') }) }}</p>
    </section>
  </div>
</template>

<style scoped>
.wr { display: flex; flex-direction: column; gap: 16px; }
.wr__title { font-size: var(--fs-title); }
.wr__desc { margin-top: 4px; color: var(--text-secondary); }
.wr__stats { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; list-style: none; }
.wr__stats li { display: flex; flex-direction: column; gap: 2px; min-width: 110px; padding: 8px 12px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.wr__stats span { font-size: var(--fs-xs); color: var(--text-muted); }
.wr__stats strong { font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
.wr__note, .wr__hint { margin-top: 8px; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.6; }

.wr__cols { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.wr__list { display: flex; flex-direction: column; gap: 6px; list-style: none; }
.wr__row {
  display: flex; align-items: center; gap: 8px; width: 100%; min-height: 52px; padding: 6px 10px;
  font: inherit; color: var(--text-primary); text-align: left;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
}
.wr__row:hover { background: var(--bg-card-hover); }
.wr__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.wr__row--on { border-color: var(--accent); background: var(--accent-soft); }
.wr__rank { width: 1.6rem; font-weight: 800; color: var(--text-muted); text-align: center; font-variant-numeric: tabular-nums; }
.wr__tier { display: inline-grid; place-items: center; width: 1.6rem; height: 1.6rem; font-size: var(--fs-sm); font-weight: 900; border-radius: 6px; color: var(--text-primary); background: var(--bg-secondary); }
.wr__tier[data-tier='S'] { color: #fff; background: #d97706; }
.wr__tier[data-tier='A'] { color: #fff; background: #7c3aed; }
.wr__tier[data-tier='B'] { color: #fff; background: #2563eb; }
.wr__tier[data-tier='C'] { color: #fff; background: #0f766e; }
.wr__img { width: 40px; height: 40px; object-fit: contain; background: #fff; border-radius: 8px; }
.wr__name { display: inline-flex; flex: 1; align-items: center; gap: 6px; min-width: 0; font-weight: 700; }
.wr__bar { flex: none; width: 90px; height: 8px; overflow: hidden; background: var(--bg-secondary); border-radius: 999px; }
.wr__bar span { display: block; height: 100%; background: var(--accent); }
.wr__pct { width: 3.6rem; font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }

.wr__detail { position: sticky; top: 72px; display: flex; flex-direction: column; gap: 12px; padding: 14px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); }
.wr__dname { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: var(--fs-lg); }
.wr__dname img { width: 48px; height: 48px; object-fit: contain; background: #fff; border-radius: 10px; }
.wr__dpct { margin-left: auto; font-variant-numeric: tabular-nums; }
.wr__sub { font-size: var(--fs-md); color: var(--text-secondary); }
.wr__mini { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; list-style: none; }
.wr__mini li { display: flex; align-items: center; gap: 8px; }
.wr__mini img { width: 28px; height: 28px; object-fit: contain; background: #fff; border-radius: 6px; }
.wr__mini span { flex: 1; min-width: 0; }
.wr__mini strong { padding: 1px 8px; border-radius: 6px; font-variant-numeric: tabular-nums; }

.wr__scroll { margin-top: 8px; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius-sm); }
.wr__table { border-collapse: collapse; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.wr__table th, .wr__table td { padding: 2px; text-align: center; border: 1px solid var(--border); }
.wr__table td { min-width: 32px; height: 32px; font-weight: 700; }
.wr__table thead th { position: sticky; top: 0; z-index: 1; background: var(--bg-elevated); }
.wr__table img { width: 28px; height: 28px; object-fit: contain; background: #fff; border-radius: 6px; vertical-align: middle; }
.wr__rowhead { position: sticky; left: 0; z-index: 1; display: flex; align-items: center; gap: 6px; padding: 2px 8px !important; white-space: nowrap; text-align: left !important; background: var(--bg-elevated); }
.wr__corner { left: 0; z-index: 2 !important; }

@media (max-width: 760px) {
  .wr__cols { grid-template-columns: 1fr; }
  .wr__detail { position: static; order: -1; }
  .wr__bar { width: 56px; }
  .wr__rowhead span { display: none; }
}
</style>
