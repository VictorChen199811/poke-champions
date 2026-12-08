<script setup>
// 彈窗：用瀏覽器原生的 <dialog>，焦點鎖定、背景不可操作由瀏覽器處理。
// persistent 時不能用 Esc 或點背景關閉（必須做出選擇）。
import { ref, watch, onMounted, useId } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  persistent: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])
const { t } = useI18n()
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
      <header class="pk-modal__head">
        <h2 :id="titleId" class="pk-modal__title">{{ title }}</h2>
        <button v-if="!persistent" type="button" class="pk-modal__close" :aria-label="t('site.close')" @click="emit('close')">
          <span aria-hidden="true">✕</span>
        </button>
      </header>
      <div class="pk-modal__body"><slot /></div>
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
.pk-modal__panel { display: flex; flex-direction: column; max-height: calc(100vh - 24px); max-height: calc(100dvh - 24px); }
.pk-modal__head { flex: none; display: flex; align-items: flex-start; gap: 10px; padding: 14px 12px 10px 18px; border-bottom: 1px solid var(--border); }
.pk-modal__title { flex: 1; min-width: 0; padding-top: 6px; font-size: var(--fs-lg); overflow-wrap: anywhere; }
.pk-modal__close {
  flex: none; width: 40px; height: 40px; font-size: var(--fs-base); color: var(--text-secondary);
  background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer;
}
.pk-modal__close:hover { color: var(--text-primary); background: var(--bg-card-hover); }
.pk-modal__close:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.pk-modal__body { padding: 14px 18px 18px; overflow-y: auto; overscroll-behavior: contain; }
</style>
