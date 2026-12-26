<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'

const { t } = useI18n()
const { localePath } = useLocalePath()

const links = computed(() => [
  { name: t('nav.pokedex'), path: localePath('/pokemon'), icon: 'menu_book' },
  { name: t('nav.teamBuilder'), path: localePath('/team-builder'), icon: 'groups' },
  { name: t('nav.vgcMeta'), path: localePath('/meta'), icon: 'insights' },
  { name: t('nav.damageCalc'), path: localePath('/damage-calc'), icon: 'calculate' },
])
</script>

<template>
  <div class="not-found container arena-page">
    <p class="nf-code" aria-hidden="true">404</p>
    <h1 class="nf-title">{{ t('notFound.title') }}</h1>
    <p class="nf-desc">{{ t('notFound.desc') }}</p>

    <router-link :to="localePath('/')" class="nf-home">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">home</span>
      <span>{{ t('notFound.backHome') }}</span>
    </router-link>

    <nav class="nf-links" :aria-label="t('notFound.suggestions')">
      <p class="nf-links-title">{{ t('notFound.suggestions') }}</p>
      <div class="nf-link-row">
        <router-link v-for="l in links" :key="l.path" :to="l.path" class="nf-link">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ l.icon }}</span>
          <span>{{ l.name }}</span>
        </router-link>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.not-found {
  max-width: 640px;
  text-align: center;
  padding-top: 48px;
  padding-bottom: 64px;
}

.nf-code {
  font: italic 900 clamp(88px, 17vw, 156px)/1 var(--arena-numbers);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.04em;
  color: var(--accent-text);
  text-shadow: 4px 5px var(--accent-soft);
  margin-bottom: 12px;
}

.nf-title {
  font-size: var(--fs-2xl);
  font-weight: 800;
  margin-bottom: 8px;
}

.nf-desc {
  color: var(--text-secondary);
  margin-bottom: 28px;
}

.nf-home {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 10px 24px;
  border-radius: var(--radius-sm);
  background: var(--accent-strong);
  color: var(--on-accent);
  font-weight: 700;
}

.nf-links {
  margin-top: 40px;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
}

.nf-links-title {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  margin-bottom: 12px;
}

.nf-link-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.nf-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 16px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-weight: 600;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.nf-link:hover {
  background: var(--bg-card-hover);
  border-color: var(--accent);
}
</style>
