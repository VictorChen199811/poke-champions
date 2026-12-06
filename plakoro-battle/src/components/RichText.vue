<script setup>
// 方向圖示保留替代文字，讓內文標記也能被螢幕閱讀器讀出。
import { computed } from 'vue'
import EnergyPip from './EnergyPip.vue'
import FaceIcon from './FaceIcon.vue'
import { tokenize } from '../game/faq.js'

const props = defineProps({ text: { type: String, required: true } })
const parts = computed(() => tokenize(props.text))
</script>

<template>
  <span class="rt"><template v-for="(p, i) in parts" :key="i"><br v-if="p.kind === 'break'"><EnergyPip v-else-if="p.kind === 'type'" :type="p.value" size="sm" class="rt__pip" /><FaceIcon v-else-if="p.kind === 'face'" :face="p.value" size="sm" class="rt__face" /><template v-else>{{ p.value }}</template></template></span>
</template>

<style scoped>
.rt__pip { vertical-align: -0.2em; margin: 0 1px; }
.rt__face { margin: 0 2px; }
</style>
