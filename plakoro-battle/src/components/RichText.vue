<script setup>
// 方向圖示保留替代文字，讓內文標記也能被螢幕閱讀器讀出。
import { computed } from 'vue'
import EnergyPip from './EnergyPip.vue'
import FaceIcon from './FaceIcon.vue'
import { useI18n } from 'vue-i18n'
import { tokenize } from '../game/faq.js'
import evolutionIcon from '../assets/evolution.png'

const { t } = useI18n()
// 其他官方圖示：檔案與替代文字
const ICONS = { evolution: { src: evolutionIcon, label: () => t('plakoro.evolutionIcon') } }

const props = defineProps({ text: { type: String, required: true } })
const parts = computed(() => tokenize(props.text))
</script>

<template>
  <span class="rt"><template v-for="(p, i) in parts" :key="i"><br v-if="p.kind === 'break'"><EnergyPip v-else-if="p.kind === 'type'" :type="p.value" size="sm" class="rt__pip" /><FaceIcon v-else-if="p.kind === 'face'" :face="p.value" size="sm" class="rt__face" /><img v-else-if="p.kind === 'icon' && ICONS[p.value]" class="rt__icon" :src="ICONS[p.value].src" :alt="ICONS[p.value].label()" :title="ICONS[p.value].label()" width="20" height="20"><template v-else>{{ p.value }}</template></template></span>
</template>

<style scoped>
.rt__pip { vertical-align: -0.2em; margin: 0 1px; }
.rt__face { margin: 0 2px; }
.rt__icon { width: 20px; height: 20px; margin: 0 2px; vertical-align: -0.25em; }
</style>
