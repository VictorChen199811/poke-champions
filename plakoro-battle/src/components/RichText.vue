<script setup>
// 顯示含圖示標記的內文：{{type:xxx}} 換成能量圖示，{{face:xxx}} 換成角色骰方向的文字。
import { computed } from 'vue'
import EnergyPip from './EnergyPip.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { tokenize } from '../game/faq.js'

const props = defineProps({ text: { type: String, required: true } })
const { faceLabel } = usePlakoroText()
const parts = computed(() => tokenize(props.text))
</script>

<template>
  <span class="rt"><template v-for="(p, i) in parts" :key="i"><br v-if="p.kind === 'break'"><EnergyPip v-else-if="p.kind === 'type'" :type="p.value" size="sm" class="rt__pip" /><span v-else-if="p.kind === 'face'" class="rt__face">{{ faceLabel(p.value) }}</span><template v-else>{{ p.value }}</template></template></span>
</template>

<style scoped>
.rt__pip { vertical-align: -0.2em; margin: 0 1px; }
.rt__face { margin: 0 2px; padding: 0 6px; font-weight: 700; white-space: nowrap; border: 1px solid var(--border-light); border-radius: 6px; }
</style>
