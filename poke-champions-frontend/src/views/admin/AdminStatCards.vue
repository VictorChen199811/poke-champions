<script setup>
defineProps({
  /** [{ key, label, icon, color, value }] */
  cards: { type: Array, required: true },
})
</script>

<template>
  <div class="stats-grid">
    <div v-for="c in cards" :key="c.key" class="stat-card">
      <div class="stat-icon" :style="{ background: `color-mix(in srgb, ${c.color} 14%, transparent)`, color: c.color }">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ c.icon }}</span>
      </div>
      <div class="stat-body">
        <span class="stat-value">{{ c.value?.toLocaleString() ?? '—' }}</span>
        <span class="stat-label">{{ c.label }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 16px;
}
.stat-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 20px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.stat-icon {
  width: 48px;
  height: 48px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.stat-icon .material-symbols-rounded { font-size: 24px; }
.stat-body { display: flex; flex-direction: column; }
.stat-value {
  font-size: var(--fs-xl);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.2;
}
.stat-label {
  font-size: var(--fs-sm);
  color: var(--text-muted);
  margin-top: 2px;
}
</style>
