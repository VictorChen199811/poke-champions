<script setup>
import { ref, watch } from 'vue'

const props = defineProps({ src: String, alt: { type: String, required: true } })
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <img v-if="src && !failed" :src="src" :alt="alt" @error="failed = true" />
  <span v-else class="missing-sprite material-symbols-rounded" translate="no"
    role="img" :aria-label="alt" :title="alt">catching_pokemon</span>
</template>

<style scoped>
.missing-sprite { display: inline-grid; place-items: center; color: var(--text-muted); font-size: 18px; }
</style>
