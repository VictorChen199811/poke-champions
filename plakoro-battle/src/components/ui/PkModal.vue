<script setup>
// 彈窗：用瀏覽器原生的 <dialog>，焦點鎖定、背景不可操作由瀏覽器處理。
// persistent 時不能用 Esc 或點背景關閉（必須做出選擇）。
import { ref, watch, onMounted, useId } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  persistent: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])
const dialog = ref(null)
const titleId = `pk-modal-${useId()}`

function sync() {
  const el = dialog.value
  if (!el) return
  if (props.open && !el.open) el.showModal()
  else if (!props.open && el.open) el.close()
}
onMounted(sync)
watch(() => props.open, sync, { flush: 'post' })

function onCancel(e) {
  if (props.persistent) e.preventDefault()
  else emit('close')
}
function onBackdrop(e) {
  if (e.target === dialog.value && !props.persistent) emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="pk-modal" :aria-labelledby="titleId" @cancel="onCancel" @click="onBackdrop">
    <div class="pk-modal__panel">
      <h2 :id="titleId" class="pk-modal__title">{{ title }}</h2>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
.pk-modal {
  width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 24px); margin: auto; padding: 0;
  color: var(--text-primary); background: var(--bg-secondary);
  border: 1px solid var(--border-light); border-radius: var(--radius);
}
.pk-modal::backdrop { background: rgba(0, 0, 0, 0.6); }
.pk-modal__panel { padding: 18px; overflow-y: auto; max-height: calc(100vh - 24px); }
.pk-modal__title { margin-bottom: 10px; font-size: 1.1rem; }
</style>
