<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { rankedSourceLabel, rankedSourceUrl } from '../api/vgcMeta'

/** 排位資料出處標示（Battle Data API 規則要求公開使用時標示並附連結）。 */
const props = defineProps({
  meta: { type: Object, default: null },
})

const { t } = useI18n()
const label = computed(() => rankedSourceLabel(props.meta))
const url = computed(() => rankedSourceUrl(props.meta))
</script>

<template>
  <p class="ranked-source-attribution">
    {{ t('rankedSource.providedBy') }}
    <a :href="url" target="_blank" rel="noopener noreferrer">{{ label }}</a>
  </p>
</template>

<style scoped>
.ranked-source-attribution {
  margin: 4px 0 0;
  font-size: var(--fs-sm);
  opacity: 0.75;
}
.ranked-source-attribution a {
  color: inherit;
  text-decoration: underline;
}
</style>
