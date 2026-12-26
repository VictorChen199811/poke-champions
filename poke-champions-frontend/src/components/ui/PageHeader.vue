<script setup>
// 全站共用頁首：圖示 + 標題、右側動作區（#actions）、說明文字（desc），其餘內容放預設插槽。
defineProps({
  title: { type: String, default: '' },
  icon: { type: String, default: '' },
  desc: { type: String, default: '' },
  eyebrow: { type: String, default: '' },
})
</script>

<template>
  <header class="ph">
    <div class="ph-main">
      <div class="ph-heading">
        <p v-if="eyebrow" class="ph-eyebrow">{{ eyebrow }}</p>
        <h1 class="ph-title">
          <span v-if="icon" translate="no" class="material-symbols-rounded ph-icon" aria-hidden="true">{{ icon }}</span>
          <span class="ph-title-text"><slot name="title">{{ title }}</slot></span>
        </h1>
      </div>
      <div v-if="$slots.actions" class="ph-actions">
        <slot name="actions" />
      </div>
    </div>
    <p v-if="desc" class="ph-desc">{{ desc }}</p>
    <slot />
  </header>
</template>

<style scoped>
.ph {
  margin-bottom: var(--space-5);
}

.ph-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
}

.ph-heading {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ph-eyebrow {
  margin-bottom: var(--space-1);
  color: var(--accent-text);
  font-size: var(--fs-xs);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.ph-title {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  font-size: var(--fs-2xl);
  font-weight: 900;
  line-height: 1.25;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.ph-icon {
  flex: none;
  width: 44px;
  height: 38px;
  display: inline-grid;
  place-items: center;
  position: relative;
  isolation: isolate;
  margin-right: 4px;
  font-size: 24px;
  color: var(--on-accent);
}
.ph-icon::before {
  content: '';
  position: absolute;
  inset: 0 2px;
  z-index: -1;
  background: var(--accent-strong);
  border-radius: 5px;
  transform: skew(-12deg);
  box-shadow: 4px 0 var(--bg-primary), 7px 0 var(--arena-track);
}
.ph-title .ph-icon {
  overflow: visible;
  line-height: 1;
}
.ph-title-text {
  min-width: 0;
  text-wrap: balance;
}

.ph-actions {
  min-width: 0;
  max-width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
}

.ph-desc {
  max-width: 72ch;
  margin-top: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--fs-sm);
  line-height: 1.6;
}

@media (max-width: 640px) {
  .ph { margin-bottom: var(--space-4); }
  .ph-title {
    font-size: var(--fs-xl);
  }

  .ph-icon {
    width: 35px;
    height: 32px;
    font-size: 20px;
  }
}
</style>
