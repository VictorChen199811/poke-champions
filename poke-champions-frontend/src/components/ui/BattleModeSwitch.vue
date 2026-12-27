<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import SegmentedControl from './SegmentedControl.vue'

// Ranked APIs use single/double, while team snapshots use singles/doubles.
const props = defineProps({
  teamFormat: Boolean,
  singlesLabel: String,
  doublesLabel: String,
})
const { t } = useI18n()
const options = computed(() => [
  { value: props.teamFormat ? 'singles' : 'single', label: props.singlesLabel || t('vgcMetaPage.modeSingle') },
  { value: props.teamFormat ? 'doubles' : 'double', label: props.doublesLabel || t('vgcMetaPage.modeDouble') },
])
</script>

<template>
  <SegmentedControl size="sm" :options="options" :aria-label="t('vgcMetaPage.battleModeLabel')" />
</template>
