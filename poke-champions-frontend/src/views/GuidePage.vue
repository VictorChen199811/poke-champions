<script setup>
import { computed, onUnmounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { useLocalePath } from '../composables/useLocalePath'

import { GUIDE_SLUGS } from '../constants/guides'
import { trackEvent } from '../utils/analytics'

const route = useRoute()
const { t, tm, rt, te } = useI18n()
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
        steps: Array.isArray(section.steps) ? section.steps.map((p) => rt(p)) : [],
        example: Array.isArray(section.example) ? section.example.map((p) => rt(p)) : [],
      }))
    : []
})

const updated = computed(() =>
  te(`guides.${guideKey.value}.updated`) ? t(`guides.${guideKey.value}.updated`) : '',
)

const sources = computed(() => {
  const rows = tm(`guides.${guideKey.value}.sources`)
  return Array.isArray(rows)
    ? rows.map((s) => ({ label: rt(s.label), url: s.url ? rt(s.url) : '' }))
    : []
})

const related = computed(() => {
  const rows = tm(`guides.${guideKey.value}.related`)
  return Array.isArray(rows)
    ? rows.map((r) => ({ label: rt(r.label), path: localePath(rt(r.path)) }))
    : []
})

// GA4：停留 15 秒才算讀了一篇（page_view 已經記錄「開啟」）；換文章或離開就重新計時
const GUIDE_READ_MS = 15000
let guideReadTimer = null
watch(
  slug,
  (value) => {
    clearTimeout(guideReadTimer)
    guideReadTimer = setTimeout(() => trackEvent('guide_read', { guide_slug: value }), GUIDE_READ_MS)
  },
  { immediate: true },
)
onUnmounted(() => clearTimeout(guideReadTimer))

// 每篇文章使用獨立的 title 與 meta description（覆蓋路由層級的通用值）
watch(
  guideKey,
  (key) => {
    const title = `${t(`guides.${key}.title`)} — Poké Champions`
    const description = t(`guides.${key}.lead`).slice(0, 155)
    document.title = title
    const descEl = document.querySelector('meta[name="description"]')
    if (descEl) descEl.setAttribute('content', description)
    const ogTitle = document.querySelector('meta[property="og:title"]')
    if (ogTitle) ogTitle.setAttribute('content', title)
    const ogDesc = document.querySelector('meta[property="og:description"]')
    if (ogDesc) ogDesc.setAttribute('content', description)
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <div class="guide-page container">
    <aside class="guide-nav" :aria-label="t('guides.navLabel')">
      <router-link :to="localePath('/guide')" class="guide-nav-index">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
        {{ t('guides.index.backToIndex') }}
      </router-link>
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

      <p v-if="updated" class="guide-updated">{{ t('guides.updatedLabel') }}: {{ updated }}</p>

      <section v-for="section in sections" :key="section.title" class="guide-section">
        <h2>{{ section.title }}</h2>
        <p v-for="paragraph in section.body" :key="paragraph">{{ paragraph }}</p>
        <ol v-if="section.steps.length" class="guide-steps">
          <li v-for="step in section.steps" :key="step">{{ step }}</li>
        </ol>
        <div v-if="section.example.length" class="guide-example">
          <p class="guide-example-label">{{ t('guides.exampleLabel') }}</p>
          <p v-for="line in section.example" :key="line">{{ line }}</p>
        </div>
        <ul v-if="section.bullets.length">
          <li v-for="bullet in section.bullets" :key="bullet">{{ bullet }}</li>
        </ul>
      </section>

      <section v-if="related.length" class="guide-section guide-related">
        <h2>{{ t('guides.relatedLabel') }}</h2>
        <div class="guide-related-links">
          <router-link v-for="r in related" :key="r.path" :to="r.path" class="guide-related-link">
            {{ r.label }}
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
          </router-link>
        </div>
      </section>

      <section v-if="sources.length" class="guide-section guide-sources">
        <h2>{{ t('guides.sourcesLabel') }}</h2>
        <ul>
          <li v-for="s in sources" :key="s.label">
            <template v-if="s.url">
              <a :href="s.url" target="_blank" rel="noopener noreferrer">{{ s.label }}</a>
            </template>
            <template v-else>{{ s.label }}</template>
          </li>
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

.guide-nav-index {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 0 12px 8px;
  border-bottom: 1px solid var(--border);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 700;
}

.guide-nav-index:hover { color: var(--accent-text); }
.guide-nav-index .material-symbols-rounded { font-size: 18px; }

.guide-nav-link {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  font-weight: 600;
  transition: background 0.2s, color 0.2s;
}

.guide-nav-link:hover,
.guide-nav-link.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.guide-article {
  padding: 36px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
}

.eyebrow {
  color: var(--accent-text);
  font-size: var(--fs-xs);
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
  font-size: var(--fs-md);
  line-height: 1.8;
  margin-bottom: 12px;
}

.guide-updated {
  color: var(--text-muted);
  font-size: var(--fs-sm);
  margin-bottom: 32px;
}

.guide-steps {
  margin-top: 12px;
  padding-left: 1.4rem;
}

.guide-steps li + li {
  margin-top: 6px;
}

.guide-example {
  margin-top: 14px;
  padding: 16px 20px;
  background: var(--accent-soft);
  border-radius: var(--radius-md);
}

.guide-example-label {
  font-weight: 700;
  color: var(--accent-text) !important;
  font-size: var(--fs-sm) !important;
  letter-spacing: 0.05em;
  margin-bottom: 6px;
}

.guide-related-links {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
}

.guide-related-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--accent-text);
  padding: 8px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  transition: border-color 0.2s;
}

.guide-related-link:hover {
  border-color: var(--accent);
}

.guide-related-link .material-symbols-rounded {
  font-size: 16px;
}

.guide-sources a {
  color: var(--accent-text);
  text-decoration: underline;
  word-break: break-all;
}

.guide-section {
  padding-top: 28px;
  border-top: 1px solid var(--border);
}

.guide-section + .guide-section {
  margin-top: 28px;
}

.guide-section h2 {
  font-size: var(--fs-lg);
  margin-bottom: 12px;
}

.guide-section p,
.guide-section li {
  color: var(--text-secondary);
  font-size: var(--fs-md);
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

@media (max-width: 1024px) {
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
