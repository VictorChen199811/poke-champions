<script setup>
// 單一寶可夢的招式頁。每隻有自己的網址，方便分享與被搜尋引擎收錄。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import EnergyPip from '../components/EnergyPip.vue'
import PokemonMoveGroups from '../components/PokemonMoveGroups.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { dexById } from '../game/dex.js'

const { t, locale } = useI18n()
const text = usePlakoroText()
const route = useRoute()
const pokemon = computed(() => dexById.get(route.params.pokemon) ?? null)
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
        </div>
      </header>

      <p class="pm__hint">{{ t('dex.detailHint') }}</p>
      <PokemonMoveGroups :pokemon="pokemon" />
    </template>
  </div>
</template>

<style scoped>
.pm { display: flex; flex-direction: column; gap: 16px; }
.pm__back { align-self: flex-start; font-size: 0.88rem; font-weight: 700; text-decoration: none; }
.pm__back:hover { text-decoration: underline; }
.pm__missing { color: var(--danger); }
.pm__head { display: flex; align-items: center; gap: 18px; padding: 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.pm__img { width: 112px; height: 112px; object-fit: contain; flex: none; background: #fff; border-radius: 12px; }
.pm__info { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; }
.pm__name { display: flex; align-items: center; gap: 8px; font-size: 1.6rem; }
.pm__summary { font-size: 0.88rem; color: var(--text-secondary); }
.pm__stats { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.9rem; color: var(--text-secondary); }
.pm__stat { display: inline-flex; align-items: center; gap: 5px; }
.pm__stat strong { font-size: 1.1rem; color: var(--text-primary); }
.pm__battle {
  display: inline-flex; align-items: center; min-height: 40px; margin-top: 4px; padding: 0 16px;
  font-weight: 700; color: var(--on-accent); text-decoration: none; background: var(--accent-strong); border-radius: var(--radius-sm);
}
.pm__battle:hover { filter: brightness(1.12); }
.pm__battle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pm__hint { font-size: 0.8rem; color: var(--text-muted); }

@media (max-width: 480px) {
  .pm__img { width: 80px; height: 80px; }
  .pm__name { font-size: 1.3rem; }
}
</style>
