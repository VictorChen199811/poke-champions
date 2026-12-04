<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'

const props = defineProps({
  sectionKey: { type: String, required: true },
})

const { t, tm, rt, te } = useI18n()
const { localePath } = useLocalePath()

const k = computed(() => `toolInfo.${props.sectionKey}`)

function strArray(key) {
  const rows = tm(key)
  return Array.isArray(rows) ? rows.map((r) => rt(r)) : []
}

const purpose = computed(() => strArray(`${k.value}.purpose`))
const method = computed(() => strArray(`${k.value}.method`))
const dataNotes = computed(() => strArray(`${k.value}.data`))
const exampleSteps = computed(() => strArray(`${k.value}.example.steps`))
const hasExample = computed(() => te(`${k.value}.example.intro`))
const related = computed(() => {
  const rows = tm(`${k.value}.related`)
  return Array.isArray(rows)
    ? rows.map((r) => ({ label: rt(r.label), path: localePath(rt(r.path)) }))
    : []
})
</script>

<template>
  <section class="tool-info" :aria-label="t('toolInfo.headings.about')">
    <h2 class="tool-info-title">
      <span class="material-symbols-rounded" aria-hidden="true">info</span>
      {{ t('toolInfo.headings.about') }}
    </h2>

    <div class="tool-info-grid">
      <article class="tool-info-card">
        <h3>{{ t('toolInfo.headings.purpose') }}</h3>
        <p v-for="p in purpose" :key="p">{{ p }}</p>
      </article>

      <article class="tool-info-card">
        <h3>{{ t('toolInfo.headings.method') }}</h3>
        <ul>
          <li v-for="m in method" :key="m">{{ m }}</li>
        </ul>
      </article>

      <article v-if="hasExample" class="tool-info-card tool-info-example">
        <h3>{{ t('toolInfo.headings.example') }}</h3>
        <p>{{ t(`${k}.example.intro`) }}</p>
        <ol v-if="exampleSteps.length">
          <li v-for="s in exampleSteps" :key="s">{{ s }}</li>
        </ol>
        <p class="example-result">{{ t(`${k}.example.result`) }}</p>
        <p>{{ t(`${k}.example.interpretation`) }}</p>
      </article>

      <article class="tool-info-card">
        <h3>{{ t('toolInfo.headings.data') }}</h3>
        <ul>
          <li v-for="d in dataNotes" :key="d">{{ d }}</li>
        </ul>
        <p class="tool-info-report">
          {{ t('toolInfo.reportText') }}
          <router-link :to="localePath('/about')">{{ t('toolInfo.reportLinkAbout') }}</router-link>
          ·
          <router-link :to="localePath('/credits')">{{ t('toolInfo.reportLinkCredits') }}</router-link>
        </p>
      </article>
    </div>

    <div v-if="related.length" class="tool-info-related">
      <span class="related-label">{{ t('toolInfo.headings.related') }}</span>
      <router-link v-for="r in related" :key="r.path" :to="r.path" class="related-link">
        {{ r.label }}
        <span class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
      </router-link>
    </div>
  </section>
</template>

<style scoped>
.tool-info {
  margin-top: 48px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.tool-info-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1.2rem;
  font-weight: 700;
}

.tool-info-title .material-symbols-rounded {
  font-size: 24px;
  color: var(--accent-text);
}

.tool-info-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.tool-info-card {
  padding: 24px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: 16px;
}

.tool-info-card h3 {
  font-size: 1rem;
  font-weight: 700;
  margin-bottom: 12px;
}

.tool-info-card p,
.tool-info-card li {
  color: var(--text-secondary);
  font-size: 0.9rem;
  line-height: 1.8;
}

.tool-info-card p + p {
  margin-top: 8px;
}

.tool-info-card ul,
.tool-info-card ol {
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tool-info-example ol {
  margin: 10px 0;
}

.example-result {
  font-weight: 600;
  color: var(--text-primary) !important;
  background: var(--accent-soft);
  border-radius: 10px;
  padding: 10px 14px;
  margin: 10px 0;
}

.tool-info-report {
  margin-top: 12px;
  font-size: 0.82rem !important;
  color: var(--text-muted) !important;
}

.tool-info-report a {
  color: var(--accent-text);
  text-decoration: underline;
}

.tool-info-related {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.related-label {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-muted);
}

.related-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--accent-text);
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-glass);
  transition: border-color 0.2s;
}

.related-link:hover {
  border-color: var(--accent);
}

.related-link .material-symbols-rounded {
  font-size: 16px;
}

@media (max-width: 768px) {
  .tool-info-grid {
    grid-template-columns: 1fr;
  }
}
</style>
