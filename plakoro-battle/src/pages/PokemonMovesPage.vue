<script setup>
// 單一寶可夢的招式頁。每隻有自己的網址，方便分享與被搜尋引擎收錄。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import EnergyPip from '../components/EnergyPip.vue'
import PokemonMoveGroups from '../components/PokemonMoveGroups.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { dexById } from '../game/dex.js'
import { EVOLVES_TO } from '../engine/index.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const pokemon = computed(() => dexById.get(route.params.pokemon) ?? null)

/** 這隻所在的整條進化鏈（從最初的型態到最終型態）；沒有進化的回傳空陣列 */
const chain = computed(() => {
  if (!pokemon.value) return []
  const before = Object.fromEntries(Object.entries(EVOLVES_TO).map(([from, to]) => [to, from]))
  let id = pokemon.value.id
  while (before[id]) id = before[id]
  const out = []
  for (; id && dexById.has(id) && out.length < 4; id = EVOLVES_TO[id]) out.push(dexById.get(id))
  return out.length > 1 ? out : []
})
</script>

<template>
  <div class="container pm">
    <RouterLink :to="{ name: 'moves', params: { locale } }" class="pm__back">← {{ t('dex.back') }}</RouterLink>

    <p v-if="!pokemon" class="pm__missing" role="alert">{{ t('dex.notFound') }}</p>

    <template v-else>
      <header class="pm__head">
        <img class="pm__img" :src="text.pokemonImage(pokemon.id)" alt="" width="112" height="112">
        <div class="pm__info">
          <h1 class="pm__name"><EnergyPip :type="pokemon.type" />{{ text.pokemonLabel(pokemon.id) }}</h1>
          <p class="pm__summary">{{ t('dex.summary', { cards: pokemon.moves.length, sets: pokemon.sourceCount }) }}</p>
          <p class="pm__stats">
            <span class="pm__stat">HP <strong>{{ pokemon.hp }}</strong></span>
            <span class="pm__stat">{{ t('plakoro.weakness') }} <EnergyPip :type="pokemon.weakness" size="sm" /> {{ text.typeLabel(pokemon.weakness) }}</span>
          </p>
          <RouterLink
            v-if="pokemon.playable"
            :to="{ name: 'battle', params: { locale }, query: { pokemon: pokemon.id } }"
            class="pm__battle"
          >
            {{ t('dex.battleWith') }} →
          </RouterLink>
          <RouterLink :to="{ name: 'dice', params: { locale }, query: { q: text.pokemonLabel(pokemon.id) } }" class="pm__more">{{ t('dex.viewDice') }} →</RouterLink>
        </div>
      </header>

      <nav v-if="chain.length" class="pm__chain" :aria-label="t('dex.evolution')">
        <span class="pm__chain-label">{{ t('dex.evolution') }}</span>
        <template v-for="(p, i) in chain" :key="p.id">
          <span v-if="i" class="pm__chain-arrow" aria-hidden="true">→</span>
          <RouterLink
            :to="{ name: 'pokemon-moves', params: { locale, pokemon: p.id } }"
            class="pm__chain-item"
            :class="{ 'pm__chain-item--on': p.id === pokemon.id }"
            :aria-current="p.id === pokemon.id ? 'page' : undefined"
          >
            <img :src="text.pokemonImage(p.id)" alt="" width="36" height="36">
            <span>{{ text.pokemonLabel(p.id) }}</span>
          </RouterLink>
        </template>
      </nav>

      <p class="pm__hint">{{ t('dex.detailHint') }}</p>
      <PokemonMoveGroups :pokemon="pokemon" />
    </template>
  </div>
</template>

<style scoped>
.pm { display: flex; flex-direction: column; gap: 16px; }
.pm__back { align-self: flex-start; font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.pm__back:hover { text-decoration: underline; }
.pm__missing { color: var(--danger); }
.pm__head { display: flex; align-items: center; gap: 18px; padding: 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pm__img { width: 112px; height: 112px; object-fit: contain; flex: none; background: #fff; border-radius: 12px; }
.pm__info { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; }
.pm__name { display: flex; align-items: center; gap: 8px; font-size: var(--fs-title); }
.pm__summary { font-size: var(--fs-md); color: var(--text-secondary); }
.pm__stats { display: flex; flex-wrap: wrap; gap: 14px; font-size: var(--fs-md); color: var(--text-secondary); }
.pm__stat { display: inline-flex; align-items: center; gap: 5px; }
.pm__stat strong { font-size: var(--fs-lg); color: var(--text-primary); }
.pm__battle {
  display: inline-flex; align-items: center; min-height: 40px; margin-top: 4px; padding: 0 16px;
  font-weight: 700; color: var(--on-accent); text-decoration: none; background: var(--accent-strong); border-radius: var(--radius-sm);
}
.pm__battle:hover { filter: brightness(1.12); }
.pm__battle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pm__more { font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.pm__more:hover { text-decoration: underline; }
.pm__chain { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.pm__chain-label { margin-right: 4px; font-size: var(--fs-sm); font-weight: 700; color: var(--text-muted); }
.pm__chain-arrow { color: var(--text-muted); }
.pm__chain-item {
  display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 3px 12px 3px 4px;
  font-size: var(--fs-md); font-weight: 700; color: var(--text-primary); text-decoration: none;
  background: var(--bg-card); border: 1px solid var(--border); border-radius: 999px;
}
.pm__chain-item img { width: 36px; height: 36px; object-fit: contain; background: #fff; border-radius: 50%; }
.pm__chain-item:hover { border-color: var(--accent); background: var(--bg-card-hover); }
.pm__chain-item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pm__chain-item--on { border-color: var(--accent); background: var(--accent-soft); }
.pm__hint { font-size: var(--fs-sm); color: var(--text-muted); }

@media (max-width: 480px) {
  .pm__img { width: 80px; height: 80px; }
  .pm__name { font-size: var(--fs-xl); }
}
</style>
