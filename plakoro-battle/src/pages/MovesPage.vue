<script setup>
// 招式圖鑑：寶可夢列表（可依類型篩選）與比較模式。篩選與比較對象都寫在網址上，可以直接分享。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import EnergyPip from '../components/EnergyPip.vue'
import PkButton from '../components/ui/PkButton.vue'
import PokemonMoveGroups from '../components/PokemonMoveGroups.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { DEX, DEX_TYPES, dexById } from '../game/dex.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const router = useRouter()

const setQuery = (patch) => router.replace({ query: { ...route.query, ...patch } })

// ── 列表 ──
const typeFilter = computed(() => (DEX_TYPES.includes(route.query.type) ? route.query.type : ''))
const list = computed(() => (typeFilter.value ? DEX.filter((p) => p.type === typeFilter.value) : DEX))
const typeCount = (type) => DEX.filter((p) => p.type === type).length

// ── 比較 ──
const comparing = computed(() => route.query.cmp === '1')
const left = computed(() => dexById.get(route.query.a) ?? DEX[0])
const right = computed(() => dexById.get(route.query.b) ?? DEX[1])
const toggleCompare = () => setQuery({ cmp: comparing.value ? undefined : '1' })
const swap = () => setQuery({ a: right.value.id, b: left.value.id })
</script>

<template>
  <div class="container dex">
    <header class="dex__head">
      <div>
        <h1 class="dex__title">{{ comparing ? t('dex.compareTitle') : t('dex.title') }}</h1>
        <p class="dex__desc">{{ comparing ? t('dex.compareDesc') : t('dex.desc') }}</p>
      </div>
      <PkButton :variant="comparing ? 'primary' : 'secondary'" :aria-pressed="comparing" @click="toggleCompare">
        {{ comparing ? t('dex.back') : t('dex.compare') }}
      </PkButton>
    </header>

    <template v-if="comparing">
      <div class="cmp__pick">
        <label class="cmp__field">
          <span class="sr-only">{{ t('dex.left') }}</span>
          <select :value="left.id" @change="setQuery({ a: $event.target.value })">
            <option v-for="p in DEX" :key="p.id" :value="p.id">{{ text.pokemonLabel(p.id) }}</option>
          </select>
        </label>
        <PkButton size="sm" :aria-label="t('dex.swap')" @click="swap">⇄</PkButton>
        <label class="cmp__field">
          <span class="sr-only">{{ t('dex.right') }}</span>
          <select :value="right.id" @change="setQuery({ b: $event.target.value })">
            <option v-for="p in DEX" :key="p.id" :value="p.id">{{ text.pokemonLabel(p.id) }}</option>
          </select>
        </label>
      </div>
      <div class="cmp__cols">
        <section v-for="p in [left, right]" :key="p.id" class="cmp__col">
          <h2 class="cmp__name">
            <img :src="text.pokemonImage(p.id)" alt="" width="48" height="48">
            <EnergyPip :type="p.type" size="sm" />
            <RouterLink :to="{ name: 'pokemon-moves', params: { locale, pokemon: p.id } }">{{ text.pokemonLabel(p.id) }}</RouterLink>
            <span class="cmp__meta">HP {{ p.hp }} · {{ t('dex.cards', { n: p.moves.length }) }}</span>
          </h2>
          <PokemonMoveGroups :pokemon="p" narrow />
        </section>
      </div>
    </template>

    <template v-else>
      <div class="pk-filterbar"><div class="pk-filterbar__chips" role="group" :aria-label="t('dex.filterLabel')">
        <button type="button" class="dex__filter" :class="{ 'dex__filter--on': !typeFilter }" :aria-pressed="!typeFilter" @click="setQuery({ type: undefined })">
          {{ t('dex.allTypes') }} <span class="dex__filter-n">{{ DEX.length }}</span>
        </button>
        <button
          v-for="type in DEX_TYPES"
          :key="type"
          type="button"
          class="dex__filter"
          :class="{ 'dex__filter--on': typeFilter === type }"
          :aria-pressed="typeFilter === type"
          @click="setQuery({ type })"
        >
          <EnergyPip :type="type" size="sm" /> {{ text.typeLabel(type) }} <span class="dex__filter-n">{{ typeCount(type) }}</span>
        </button>
      </div></div>

      <ul class="dex__grid">
        <li v-for="p in list" :key="p.id">
          <RouterLink :to="{ name: 'pokemon-moves', params: { locale, pokemon: p.id } }" class="dex__mon">
            <img class="dex__img" :src="text.pokemonImage(p.id)" alt="" width="80" height="80" loading="lazy">
            <span class="dex__name"><EnergyPip :type="p.type" size="sm" />{{ text.pokemonLabel(p.id) }}</span>
            <span class="dex__meta"><span class="dex__hp">HP {{ p.hp }}</span><span class="dex__sep"> · </span><span>{{ t('dex.sets', { n: p.sourceCount }) }} · {{ t('dex.cards', { n: p.moves.length }) }}</span></span>
            <span v-if="p.playable" class="dex__tag">{{ t('dex.playable') }}</span>
          </RouterLink>
        </li>
      </ul>
      <p v-if="!list.length" class="dex__desc">{{ t('dex.empty') }}</p>
    </template>
  </div>
</template>

<style scoped>
.dex { display: flex; flex-direction: column; gap: 18px; }
.dex__head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; }
.dex__title { font-size: var(--fs-title); }
.dex__desc { margin-top: 4px; color: var(--text-secondary); }

.dex__filter {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px;
  font: inherit; font-size: var(--fs-md); font-weight: 700; color: var(--text-secondary);
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 999px; cursor: pointer;
}
.dex__filter:hover { border-color: var(--border-light); color: var(--text-primary); }
.dex__filter:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.dex__filter--on { color: var(--text-primary); border-color: var(--accent); background: var(--accent-soft); }
.dex__filter-n { font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }

.dex__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; list-style: none; }
.dex__mon {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; padding: 14px 8px;
  color: var(--text-primary); text-decoration: none; text-align: center;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
}
.dex__mon:hover { background: var(--bg-card-hover); border-color: var(--accent); }
.dex__mon:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.dex__img { width: 80px; height: 80px; object-fit: contain; background: #fff; border-radius: 12px; }
.dex__name { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; }
.dex__meta { font-size: var(--fs-xs); color: var(--text-secondary); }
.dex__tag { position: absolute; top: 8px; right: 8px; padding: 1px 7px; font-size: var(--fs-xs); font-weight: 700; color: var(--success); border: 1px solid currentColor; border-radius: 999px; }

.cmp__pick { display: flex; align-items: center; gap: 8px; }
.cmp__field { flex: 1; min-width: 0; }
.cmp__field select {
  width: 100%; height: 44px; padding: 0 10px; font: inherit; font-size: 16px; color: var(--text-primary);
  background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.cmp__field select:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.cmp__cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.cmp__col { min-width: 0; padding: 14px; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); }
.cmp__name { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; font-size: var(--fs-lg); }
.cmp__name img { width: 48px; height: 48px; object-fit: contain; background: #fff; border-radius: 10px; }
.cmp__meta { font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 640px) {
  .cmp__cols { grid-template-columns: 1fr; }
}

/* Phones: three cards per row. Stats wrap to two lines and the playable tag sits on the card's top edge. */
@media (max-width: 480px) {
  .dex__grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 8px; }
  .dex__mon { gap: 4px; padding: 12px 4px 10px; }
  .dex__img { width: 64px; height: 64px; border-radius: 10px; }
  .dex__name { gap: 4px; max-width: 100%; font-size: var(--fs-sm); line-height: 1.25; }
  .dex__name :deep(svg), .dex__name > :first-child { flex-shrink: 0; }
  .dex__meta { display: flex; flex-direction: column; line-height: 1.35; font-size: 11px; }
  .dex__sep { display: none; }
  .dex__tag {
    top: 0; right: 50%; transform: translate(50%, -50%); white-space: nowrap;
    padding: 0 6px; font-size: 10px; line-height: 16px; background: var(--bg-card);
  }
}
</style>
