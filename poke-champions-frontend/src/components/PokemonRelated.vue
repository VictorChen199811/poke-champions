<script setup>
// 相關寶可夢：屬性組合相同的、速度種族值相近的。提供比較對象，也讓詳情頁之間互相連結。
// 挑選規則在 src/seo/pokemon.js，預渲染的 HTML 用同一份。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { fill, pokemonNameFor, relatedPokemon } from '../seo/pokemon.js'

const props = defineProps({
  pokemon: { type: Object, required: true },
  roster: { type: Array, default: () => [] },
})

const { t, locale } = useI18n()
const { localePath } = useLocalePath()

const groups = computed(() => {
  const { sameType, nearSpeed } = relatedPokemon(props.roster, props.pokemon)
  return [
    { id: 'sameType', title: t('seo.pokemon.relatedSameType'), items: sameType },
    { id: 'nearSpeed', title: t('seo.pokemon.relatedNearSpeed'), items: nearSpeed },
  ].filter((g) => g.items.length)
})
</script>

<template>
  <section v-if="groups.length" class="related" :aria-label="t('seo.pokemon.relatedTitle')">
    <h2 class="related-title">{{ t('seo.pokemon.relatedTitle') }}</h2>
    <div v-for="group in groups" :key="group.id" class="related-group">
      <h3 class="related-subtitle">{{ group.title }}</h3>
      <ul class="related-list">
        <li v-for="p in group.items" :key="p.apiName">
          <router-link :to="localePath(`/pokemon/${p.apiName}`)" class="related-link">
            <img class="related-img" :src="getPokemonImageUrl(p)" alt="" loading="lazy" width="40" height="40" />
            <span class="related-name">{{ pokemonNameFor(p, locale) }}</span>
            <span v-if="p.statsSynced" class="related-meta">{{ fill(t('seo.pokemon.speedValue'), { value: p.speed }) }}</span>
          </router-link>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.related {
  margin-top: var(--space-6);
}

.related-title {
  margin-bottom: var(--space-3);
  font-size: var(--fs-lg);
  font-weight: 800;
  color: var(--text-primary);
}

.related-group + .related-group {
  margin-top: var(--space-4);
}

.related-subtitle {
  margin-bottom: var(--space-2);
  font-size: var(--fs-sm);
  font-weight: 700;
  color: var(--text-secondary);
}

.related-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.related-link {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 52px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md, 12px);
  background: var(--bg-card);
  color: var(--text-primary);
  text-decoration: none;
  transition: border-color 0.2s, background-color 0.2s;
}

.related-link:hover,
.related-link:focus-visible {
  border-color: var(--accent-text);
}

.related-img {
  flex: none;
  width: 40px;
  height: 40px;
  object-fit: contain;
}

.related-name {
  flex: 1;
  min-width: 0;
  /* 型態名稱較長（イキリンコ（グリーンフェザー）等）：換行顯示，不截斷，否則不同型態看起來一樣 */
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.related-meta {
  flex: none;
  color: var(--text-secondary);
  font-size: var(--fs-xs);
}
</style>
