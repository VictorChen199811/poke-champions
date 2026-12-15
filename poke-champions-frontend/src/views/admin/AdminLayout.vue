<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()

function logout() {
  sessionStorage.removeItem('admin_token')
  router.replace('/admin/login')
}

// 兩個站共用這個後台，依站分組
const navGroups = [
  { items: [{ path: '/admin', label: '總覽', icon: 'dashboard', exact: true }] },
  {
    title: 'Poké Champions',
    items: [
      { path: '/admin/teams', label: '隊伍管理', icon: 'list_alt' },
      { path: '/admin/schedule', labelKey: 'admin.nav.schedule', icon: 'schedule' },
      { path: '/admin/weekly-card', label: '週報產圖', icon: 'image' },
    ],
  },
  {
    title: 'PLAKORO',
    items: [
      { path: '/admin/plakoro', label: '玩家與天梯', icon: 'trophy', exact: true },
      { path: '/admin/plakoro/data', label: '官方資料', icon: 'sync' },
      { path: '/admin/plakoro/chips', label: '晶片構成', icon: 'grid_view' },
    ],
  },
]

function isActive(item) {
  if (item.exact) return route.path === item.path
  return route.path.startsWith(item.path)
}

// 手機版的導覽是橫向捲動的，換頁後把目前的項目捲進畫面
const nav = ref(null)
async function showActive() {
  await nextTick()
  nav.value?.querySelector('.nav-item.active')?.scrollIntoView({ block: 'nearest', inline: 'center' })
}
onMounted(showActive)
watch(() => route.path, showActive)
</script>

<template>
  <div class="admin-layout">
    <aside class="admin-sidebar">
      <div class="sidebar-brand">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">admin_panel_settings</span>
        <span class="brand-text">Admin</span>
      </div>

      <nav ref="nav" class="sidebar-nav" aria-label="後台導覽">
        <div v-for="(group, i) in navGroups" :key="i" class="nav-group">
          <span v-if="group.title" class="nav-group-title">{{ group.title }}</span>
          <router-link
            v-for="item in group.items"
            :key="item.path"
            :to="item.path"
            :class="['nav-item', { active: isActive(item) }]"
          >
            <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ item.icon }}</span>
            {{ item.labelKey ? t(item.labelKey) : item.label }}
          </router-link>
        </div>
      </nav>

      <div class="sidebar-footer">
        <router-link to="/" class="nav-item">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">home</span>
          返回前台
        </router-link>
        <button class="nav-item logout-btn" @click="logout">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">logout</span>
          登出
        </button>
      </div>
    </aside>

    <main class="admin-main">
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.admin-layout {
  display: flex;
  min-height: 100vh;
  background: var(--bg-primary);
}

.admin-sidebar {
  width: 220px;
  flex-shrink: 0;
  background: var(--bg-card);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  padding: 20px 12px;
  position: sticky;
  top: 0;
  height: 100vh;
}

.sidebar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin-bottom: 24px;
}
.sidebar-brand .material-symbols-rounded {
  font-size: 28px;
  color: var(--accent);
}
.brand-text {
  font-size: var(--fs-lg);
  font-weight: 700;
  color: var(--text-primary);
}

.sidebar-nav {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
}
.nav-group { display: flex; flex-direction: column; gap: 4px; }
.nav-group-title {
  padding: 0 12px;
  font-size: var(--fs-xs);
  font-weight: 700;
  color: var(--text-muted);
  white-space: nowrap;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  font-size: var(--fs-sm);
  text-decoration: none;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s, transform 0.15s, opacity 0.15s;
  cursor: pointer;
  border: none;
  background: none;
  font-family: inherit;
  width: 100%;
  text-align: left;
}
.nav-item .material-symbols-rounded { font-size: 20px; }
.nav-item:hover {
  background: var(--bg-glass);
  color: var(--text-primary);
}
.nav-item.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.sidebar-footer {
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
  margin-top: 12px;
}

.logout-btn:hover { color: var(--danger); }

.admin-main {
  flex: 1;
  padding: 32px;
  min-width: 0;
  overflow-x: hidden;
}

@media (max-width: 768px) {
  .admin-layout { flex-direction: column; }
  .admin-sidebar {
    width: 100%;
    height: auto;
    position: relative;
    flex-direction: row;
    align-items: center;
    padding: 12px;
    gap: 8px;
    overflow-x: auto;
  }
  .sidebar-brand { margin-bottom: 0; }
  .sidebar-nav { flex-direction: row; flex: unset; }
  .nav-group { flex-direction: row; align-items: center; }
  .nav-item { white-space: nowrap; }
  .sidebar-footer {
    flex-direction: row;
    border-top: none;
    border-left: 1px solid var(--border);
    padding-top: 0;
    padding-left: 12px;
    margin-top: 0;
    margin-left: 12px;
  }
  .admin-main { padding: 20px; }
}
</style>
