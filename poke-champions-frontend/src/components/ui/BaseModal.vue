<script setup>
/**
 * 共用彈窗：從 TeamBuilder 的選擇器彈窗抽出。
 * - role="dialog"（或 alertdialog）＋ aria-modal ＋ aria-labelledby
 * - 打開時把焦點移進彈窗（initialFocus 或第一個可聚焦元素），關閉後還原到原本的按鈕
 * - Tab 只在彈窗內循環；Esc 關閉；點背景關閉（可關掉）；鎖住背景捲動
 */
import { computed, nextTick, onBeforeUnmount, ref, watch, useId } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  /** dialog | alertdialog（破壞性確認用） */
  role: { type: String, default: 'dialog' },
  /** 打開時要聚焦的元素選擇器（彈窗內）；不給就聚焦第一個可聚焦元素 */
  initialFocus: { type: String, default: '' },
  closeOnBackdrop: { type: Boolean, default: true },
  /** 處理中時禁止關閉（避免送出到一半被關掉） */
  persistent: { type: Boolean, default: false },
  maxWidth: { type: String, default: '480px' },
  describedby: { type: String, default: '' },
  /** 不用內建標題列、改用內容裡自己的標題時，傳該標題的 id */
  labelledby: { type: String, default: '' },
})
const emit = defineEmits(['close', 'update:open'])
const { t } = useI18n()

const uid = useId()
const titleId = computed(() => `modal-title-${uid}`)
const panel = ref(null)
let restoreTo = null

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusables() {
  if (!panel.value) return []
  return [...panel.value.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
}

function requestClose() {
  if (props.persistent) return
  emit('update:open', false)
  emit('close')
}

function onKeydown(e) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    requestClose()
    return
  }
  if (e.key !== 'Tab') return
  const list = focusables()
  if (!list.length) {
    e.preventDefault()
    return
  }
  const first = list[0]
  const last = list[list.length - 1]
  if (e.shiftKey && (document.activeElement === first || !panel.value.contains(document.activeElement))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

let lockedOverflow = null
function lockScroll(lock) {
  if (typeof document === 'undefined') return
  if (lock) {
    if (lockedOverflow === null) lockedOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  } else if (lockedOverflow !== null) {
    document.body.style.overflow = lockedOverflow
    lockedOverflow = null
  }
}

function releaseModal() {
  lockScroll(false)
  const el = restoreTo
  restoreTo = null
  nextTick(() => {
    if (el && el !== document.body && document.contains(el) && document.activeElement === document.body) {
      el.focus({ preventScroll: true })
    }
  })
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      restoreTo = document.activeElement
      lockScroll(true)
      await nextTick()
      const target = (props.initialFocus && panel.value?.querySelector(props.initialFocus)) || focusables()[0] || panel.value
      target?.focus({ preventScroll: false })
    } else {
      releaseModal()
    }
  },
  { immediate: true },
)

// A parent v-if can unmount the dialog without ever setting open to false.
onBeforeUnmount(releaseModal)

defineExpose({ titleId })
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="base-modal-backdrop" @click.self="closeOnBackdrop && requestClose()">
      <div
        ref="panel"
        class="base-modal"
        :style="{ maxWidth }"
        :role="role"
        aria-modal="true"
        :aria-labelledby="labelledby || (title || $slots.title ? titleId : undefined)"
        :aria-describedby="describedby || undefined"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <header v-if="title || $slots.title" class="base-modal-header">
          <h2 :id="titleId" class="base-modal-title">
            <slot name="title">{{ title }}</slot>
          </h2>
          <button
            type="button"
            class="base-modal-close"
            :aria-label="t('common.close')"
            :disabled="persistent"
            @click="requestClose"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </header>
        <div class="base-modal-body">
          <slot :title-id="titleId" />
        </div>
        <footer v-if="$slots.footer" class="base-modal-footer">
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.base-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.base-modal {
  width: 100%;
  max-height: min(85vh, 760px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-secondary);
  color: var(--text-primary);
  border: 1px solid var(--border);
  border-radius: var(--radius, 14px);
  box-shadow: var(--shadow-lg, 0 20px 48px rgba(0, 0, 0, 0.4));
}
.base-modal:focus { outline: none; }
.base-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 8px 8px 16px;
  border-bottom: 1px solid var(--border);
}
.base-modal-title {
  margin: 0;
  font-size: var(--fs-md);
  font-weight: 700;
}
.base-modal-close {
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-secondary);
  cursor: pointer;
}
.base-modal-close:hover { background: var(--bg-glass); color: var(--text-primary); }
.base-modal-close:disabled { opacity: 0.4; cursor: not-allowed; }
.base-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
.base-modal-footer {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--border);
}
@media (max-width: 480px) {
  .base-modal-backdrop { padding: 8px; align-items: flex-end; }
  .base-modal { max-height: 92vh; }
}
@media (max-width: 768px) {
  .base-modal-backdrop { padding-bottom: max(8px, env(safe-area-inset-bottom, 0px)); }
  .base-modal { max-height: min(92dvh, 760px); }
}
</style>
