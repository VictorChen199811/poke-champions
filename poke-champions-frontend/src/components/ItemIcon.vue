<script setup>
import { computed, ref, watch } from 'vue'
import { getItemImageUrls } from '../utils/itemImage'

const props = defineProps({
  item: { type: [Object, String], default: null },
  slug: { type: String, default: '' },
  size: { type: [Number, String], default: 20 },
})

const imageIndex = ref(0)
const imageUrls = computed(() => getItemImageUrls(props.item || props.slug))
const imageUrl = computed(() => imageUrls.value[imageIndex.value] || null)
const iconStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  fontSize: `${props.size}px`,
}))

watch(imageUrls, () => {
  imageIndex.value = 0
})

function tryNextImage() {
  imageIndex.value += 1
}
</script>

<template>
  <img
    v-if="imageUrl"
    :src="imageUrl"
    :style="iconStyle"
    class="item-sprite"
    alt=""
    aria-hidden="true"
    @error="tryNextImage"
  />
  <span
    v-else-if="imageUrls.length"
    :style="iconStyle"
    translate="no"
    class="material-symbols-rounded item-icon-fallback"
    aria-hidden="true"
  >inventory_2</span>
</template>

<style scoped>
.item-sprite,
.item-icon-fallback {
  display: inline-block;
  flex: 0 0 auto;
  object-fit: contain;
  image-rendering: pixelated;
  line-height: 1;
}

.item-icon-fallback {
  color: var(--text-muted);
}
</style>
