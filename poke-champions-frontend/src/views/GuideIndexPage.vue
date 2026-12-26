<script setup>
import SectionJumps from '../components/ui/SectionJumps.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import PageHeader from '../components/ui/PageHeader.vue'
import { useLocalePath } from '../composables/useLocalePath'
import { GUIDE_GROUPS, guideKey } from '../constants/guides'

const { t, te } = useI18n()
const { localePath } = useLocalePath()

// 編號跨分組連續，代表建議的閱讀順序
const groups = computed(() => {
  let order = 0
  return GUIDE_GROUPS.map((g) => ({
    id: g.id,
    icon: g.icon,
    title: t(`guides.index.groups.${g.id}.title`),
    desc: t(`guides.index.groups.${g.id}.desc`),
    items: g.slugs.map((slug) => {
      const key = guideKey(slug)
      order += 1
      return {
        slug,
        order,
        title: t(`guides.${key}.title`),
        lead: t(`guides.${key}.lead`),
        updated: te(`guides.${key}.updated`) ? t(`guides.${key}.updated`) : '',
        path: localePath(`/guide/${slug}`),
      }
    }),
  }))
})
</script>

<template>
  <div class="container arena-page guide-index">
    <PageHeader icon="school" :title="t('guides.index.title')" :desc="t('guides.index.desc')" />

    <SectionJumps :items="groups.map(g => ({ id: 'guide-group-' + g.id, label: g.title, icon: g.icon }))" />

    <section v-for="g in groups" :key="g.id" class="guide-group" :aria-labelledby="`guide-group-${g.id}`">
      <header class="group-head">
        <h2 :id="`guide-group-${g.id}`" class="group-title" tabindex="-1">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ g.icon }}</span>
          {{ g.title }}
        </h2>
        <p class="group-desc">{{ g.desc }}</p>
      </header>

      <ol class="guide-cards" :start="g.items[0].order">
        <li v-for="item in g.items" :key="item.slug">
          <router-link :to="item.path" class="guide-card">
            <span class="card-order" aria-hidden="true">{{ String(item.order).padStart(2, '0') }}</span>
            <h3 class="card-title">{{ item.title }}</h3>
            <p class="card-lead">{{ item.lead }}</p>
            <span class="card-foot">
              <span v-if="item.updated" class="card-updated">{{ t('guides.updatedLabel') }} {{ item.updated }}</span>
              <span class="card-read">
                {{ t('guides.index.read') }}
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
              </span>
            </span>
          </router-link>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.guide-index {
  padding-bottom: var(--space-7);
}

.guide-group + .guide-group {
  margin-top: var(--space-6);
}

.group-head {
  margin-bottom: var(--space-3);
}

.group-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--fs-lg);
  font-weight: 700;
}

.group-title .material-symbols-rounded {
  font-size: 22px;
  color: var(--accent-text);
}

.group-desc {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: var(--fs-sm);
}

.guide-cards {
  list-style: none;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
}

.guide-card {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-card);
  color: var(--text-primary);
  backdrop-filter: var(--glass-blur);
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}

.guide-card:hover {
  border-color: var(--accent);
  background: var(--bg-card-hover);
}

@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .guide-card:hover { transform: translateY(-2px); }
}

.card-order {
  color: var(--accent-text);
  font: italic 900 32px/1 var(--arena-numbers);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
}

.card-title {
  margin-top: var(--space-1);
  font-size: var(--fs-md);
  font-weight: 700;
  line-height: 1.45;
}

.card-lead {
  margin-top: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.65;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-top: auto;
  padding-top: var(--space-3);
  font-size: var(--fs-xs);
}

.card-updated {
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.card-read {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  color: var(--accent-text);
  font-weight: 700;
}

.card-read .material-symbols-rounded { font-size: 16px; }

.guide-card { background: linear-gradient(125deg, var(--accent-soft) 52px, transparent 53px), var(--arena-surface); }
.guide-card .card-title { margin-top: 10px; font-weight: 800; }
@media (max-width: 920px) { .guide-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) {
  .guide-cards { grid-template-columns: 1fr; gap: 8px; }
  .guide-card { display: grid; grid-template-columns: 36px 1fr; gap: 4px 10px; padding: 12px; }
  .guide-card .card-title { margin: 0; align-self: center; }
  .card-lead, .card-foot { grid-column: 2; margin: 0; }
  .card-lead { -webkit-line-clamp: 2; }
  .card-foot { flex-wrap: wrap; }
}
</style>
