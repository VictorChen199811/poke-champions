<script setup>
import { computed } from 'vue'
import { hpBeforeHit } from '../utils/damageInputs'

const props = defineProps({ result: { type: Object, required: true } })
// All segments use max HP, including when the target has already taken damage.
const remaining = computed(() => hpBeforeHit(props.result))
function width(hp) {
  return Math.min(hp, remaining.value) / props.result.hp * 100 + '%'
}
</script>

<template>
  <span class="meter" :class="{ critical: result.crit }" aria-hidden="true">
    <span class="maximum" :style="{ width: width(result.max) }"></span>
    <span class="minimum" :style="{ width: width(result.min) }"></span>
    <span v-if="remaining < result.hp" class="lost" :style="{ left: width(remaining) }"></span>
  </span>
</template>

<style scoped>
.meter {
  --fill: #20b59b;
  display: block; position: relative; overflow: hidden; isolation: isolate;
  height: 12px; border-radius: 4px; background: var(--border-light);
}
.critical { --fill: #f3ab37; }
.meter > span { position: absolute; inset: 0 auto 0 0; background: var(--fill); }
.maximum { opacity: .42; }
.meter .lost { right: 0; background: repeating-linear-gradient(120deg, var(--text-muted) 0 1px, transparent 1px 4px); opacity: .55; }
.meter::after {
  content: ''; position: absolute; inset: 0;
  background: linear-gradient(to left, var(--arena-surface) 1px, transparent 1px) 0 0 / 25% 100%;
  opacity: .7;
}
</style>
