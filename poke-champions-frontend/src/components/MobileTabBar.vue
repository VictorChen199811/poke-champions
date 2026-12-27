<script setup>
/**
 * 手機底部分頁列（768px 以下顯示）。
 * 有 to 的分頁直接前往；有 children 的分頁在分頁列上方展開子選單。
 * 「更多」分頁的額外內容（主題、語言）由 #extra slot 提供。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  /** [{ id, label, icon, to?, children?: [{ name, path, icon }], active }] */
  tabs: { type: Array, required: true },
})

const { t } = useI18n()
const route = useRoute()
const openId = ref(null)
const sheetRef = ref(null)
const openTab = computed(() => props.tabs.find((tab) => tab.id === openId.value) || null)

function close() {
  openId.value = null
}

async function toggle(tab) {
  openId.value = openId.value === tab.id ? null : tab.id
  if (!openId.value) return
  await nextTick()
  sheetRef.value?.querySelector('a, button, select')?.focus({ preventScroll: true })
}

function onKeydown(e) {
  if (e.key === 'Escape' && openId.value) {
    const id = openId.value
    close()
    document.getElementById(`tabbar-tab-${id}`)?.focus()
  }
}

watch(() => route.fullPath, close)
onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

defineExpose({ close })
</script>

<template>
  <div class="tabbar-root">
    <div v-if="openTab" class="tabbar-backdrop" @click="close"></div>

    <div
      v-if="openTab"
      id="tabbar-sheet"
      ref="sheetRef"
      class="tabbar-sheet"
      role="group"
      :aria-label="openTab.label"
    >
      <p class="sheet-title">{{ openTab.label }}</p>
      <div class="sheet-links">
        <router-link
          v-for="c in openTab.children"
          :key="c.path"
          :to="c.path"
          class="sheet-link"
          @click="close"
        >
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ c.icon }}</span>
          <span>{{ c.name }}</span>
        </router-link>
      </div>
      <slot name="extra" :tab="openTab" />
    </div>

    <nav class="tabbar" :aria-label="t('nav.tabBar')">
      <template v-for="tab in tabs" :key="tab.id">
        <router-link
          v-if="tab.to"
          :id="`tabbar-tab-${tab.id}`"
          :to="tab.to"
          class="tab"
          :class="{ active: tab.active && !openId }"
          :aria-current="tab.active ? 'page' : undefined"
          @click="close"
        >
          <span translate="no" class="material-symbols-rounded tab-icon" aria-hidden="true">{{ tab.icon }}</span>
          <span class="tab-label">{{ tab.label }}</span>
        </router-link>
        <button
          v-else
          :id="`tabbar-tab-${tab.id}`"
          type="button"
          class="tab"
          :class="{ active: openId ? openId === tab.id : tab.active }"
          :aria-expanded="openId === tab.id"
          aria-controls="tabbar-sheet"
          @click="toggle(tab)"
        >
          <span translate="no" class="material-symbols-rounded tab-icon" aria-hidden="true">{{ tab.icon }}</span>
          <span class="tab-label">{{ tab.label }}</span>
        </button>
      </template>
    </nav>
  </div>
</template>

<style scoped>
.tabbar-root {
  display: none;
}

@media (max-width: 768px) {
  .tabbar-root {
    display: block;
  }
}

.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 250;
  display: flex;
  height: var(--tabbar-h);
  /* 需要 index.html 的 viewport-fit=cover，env() 才會拿到 iPhone 底部 Home 條的高度 */
  padding-bottom: env(safe-area-inset-bottom, 0px);
  padding-left: env(safe-area-inset-left, 0px);
  padding-right: env(safe-area-inset-right, 0px);
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
}

.tab {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 0 2px;
  border: none;
  background: none;
  color: var(--text-muted);
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.tab-icon {
  padding: 2px 16px;
  border-radius: var(--radius-pill);
  font-size: 22px;
  transition: background 0.15s ease;
}

.tab-label {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-2xs);
  font-weight: 600;
}

.tab.active {
  color: var(--accent-text);
}

.tab.active .tab-icon {
  background: var(--accent-soft);
  font-variation-settings: 'FILL' 1;
}

.tab:focus-visible {
  outline: 2px solid var(--text-primary);
  outline-offset: -2px;
}

.tabbar-backdrop {
  position: fixed;
  inset: 0;
  z-index: 240;
  background: rgba(0, 0, 0, 0.45);
}

.tabbar-sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--tabbar-h);
  z-index: 245;
  max-height: calc(100vh - var(--tabbar-h) - 80px);
  overflow-y: auto;
  padding: var(--space-3) var(--space-4) var(--space-4);
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
  border-radius: var(--radius) var(--radius) 0 0;
  box-shadow: 0 -8px 32px rgba(0, 0, 0, 0.3);
  animation: sheet-up 0.18s ease;
}

@keyframes sheet-up {
  from { transform: translateY(12px); opacity: 0; }
  to { transform: none; opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .tabbar-sheet { animation: none; }
}

.sheet-title {
  margin: 0 0 var(--space-2);
  color: var(--text-muted);
  font-size: var(--fs-xs);
  font-weight: 700;
  letter-spacing: 0.04em;
}

.sheet-links {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
}

.sheet-link {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 48px;
  padding: 0 var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-glass);
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.sheet-link:last-child:nth-child(odd) { grid-column: 1 / -1; }

.sheet-link .material-symbols-rounded {
  font-size: 20px;
  color: var(--text-secondary);
}

.sheet-link.router-link-active {
  border-color: transparent;
  background: var(--accent-soft);
  color: var(--accent-text);
}

.sheet-link.router-link-active .material-symbols-rounded {
  color: inherit;
}
</style>
