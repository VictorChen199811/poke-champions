<script setup>
import PolicyDocument from '../components/ui/PolicyDocument.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t, tm, rt } = useI18n()

const sections = computed(() => {
  const rows = tm('terms.sections')
  return Array.isArray(rows)
    ? rows.map((section) => ({
        title: rt(section.title),
        icon: section.icon,
        body: Array.isArray(section.body) ? section.body.map((p) => rt(p)) : [],
      }))
    : []
})
</script>

<template>
  <PolicyDocument icon="contract" :title="t('terms.title')" date="2026-05-11" date-key="terms.lastUpdated">
    <article v-for="section in sections" :key="section.title">
      <h2>
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ section.icon }}</span>
        {{ section.title }}
      </h2>
      <p v-for="paragraph in section.body" :key="paragraph">{{ paragraph }}</p>
    </article>
  </PolicyDocument>
</template>
