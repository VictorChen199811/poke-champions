<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { useLocalePath } from '../composables/useLocalePath'

const GUIDE_SLUGS = ['vgc-basics', 'ev-training', 'speed-tiers']

const route = useRoute()
const { t, tm, rt } = useI18n()
const { localePath } = useLocalePath()

const slug = computed(() => {
  const raw = String(route.params.slug || GUIDE_SLUGS[0])
  return GUIDE_SLUGS.includes(raw) ? raw : GUIDE_SLUGS[0]
})

const guideKey = computed(() => slug.value.replaceAll('-', '_'))

const guideNav = computed(() =>
  GUIDE_SLUGS.map((item) => ({
    slug: item,
    title: t(`guides.${item.replaceAll('-', '_')}.title`),
    path: localePath(`/guide/${item}`),
  })),
)

const sections = computed(() => {
  const rows = tm(`guides.${guideKey.value}.sections`)
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        body: Array.isArray(section.body) ? section.body.map((p) => rt(p)) : [],
        bullets: Array.isArray(section.bullets) ? section.bullets.map((p) => rt(p)) : [],
      }))
    : []
})
</script>

<template>
  <div class="guide-page container">
    <aside class="guide-nav" :aria-label="t('guides.navLabel')">
      <router-link
        v-for="item in guideNav"
        :key="item.slug"
        :to="item.path"
        class="guide-nav-link"
        :class="{ active: item.slug === slug }"
      >
        {{ item.title }}
      </router-link>
    </aside>

    <article class="guide-article">
      <p class="eyebrow">{{ t('guides.eyebrow') }}</p>
      <h1>{{ t(`guides.${guideKey}.title`) }}</h1>
      <p class="lead">{{ t(`guides.${guideKey}.lead`) }}</p>

      <section v-for="section in sections" :key="section.title" class="guide-section">
        <h2>{{ section.title }}</h2>
        <p v-for="paragraph in section.body" :key="paragraph">{{ paragraph }}</p>
        <ul v-if="section.bullets.length">
          <li v-for="bullet in section.bullets" :key="bullet">{{ bullet }}</li>
        </ul>
      </section>
    </article>
  </div>
</template>

<style scoped>
.guide-page {
  max-width: 1120px;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 28px;
  align-items: start;
}

.guide-nav {
  position: sticky;
  top: 88px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.guide-nav-link {
  padding: 10px 12px;
  border-radius: 10px;
  color: var(--text-secondary);
  font-size: 0.88rem;
  font-weight: 600;
  transition: background 0.2s, color 0.2s;
}

.guide-nav-link:hover,
.guide-nav-link.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.guide-article {
  padding: 36px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 22px;
}

.eyebrow {
  color: var(--accent);
  font-size: 0.78rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin-bottom: 10px;
}

.guide-article h1 {
  font-size: clamp(2rem, 4vw, 3rem);
  line-height: 1.12;
  letter-spacing: -0.04em;
  margin-bottom: 16px;
}

.lead {
  color: var(--text-secondary);
  font-size: 1.02rem;
  line-height: 1.8;
  margin-bottom: 32px;
}

.guide-section {
  padding-top: 28px;
  border-top: 1px solid var(--border);
}

.guide-section + .guide-section {
  margin-top: 28px;
}

.guide-section h2 {
  font-size: 1.25rem;
  margin-bottom: 12px;
}

.guide-section p,
.guide-section li {
  color: var(--text-secondary);
  font-size: 0.95rem;
  line-height: 1.85;
}

.guide-section p + p {
  margin-top: 10px;
}

.guide-section ul {
  margin-top: 12px;
  padding-left: 1.25rem;
}

.guide-section li + li {
  margin-top: 6px;
}

@media (max-width: 860px) {
  .guide-page {
    grid-template-columns: 1fr;
  }

  .guide-nav {
    position: static;
  }

  .guide-article {
    padding: 24px;
  }
}
</style>
