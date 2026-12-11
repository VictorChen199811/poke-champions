<script setup>
import { computed, onMounted, reactive } from 'vue'
import { adminApi } from '../../api/adminApi'
import AdminStatCards from './AdminStatCards.vue'

// 兩站分開讀取：其中一邊連不上時，另一邊照常顯示
const main = reactive({ data: null, error: false })
const plakoro = reactive({ data: null, error: false })

const mainCards = computed(() => [
  { key: 'totalTeams', label: '總隊伍數', icon: 'groups', color: '#3b82f6' },
  { key: 'publicTeams', label: '公開隊伍', icon: 'public', color: 'var(--success)' },
  { key: 'reportedTeams', label: '被回報隊伍', icon: 'flag', color: 'var(--warning)' },
  { key: 'expiredTeams', label: '已標記失效', icon: 'cancel', color: 'var(--danger)' },
  { key: 'totalViews', label: '總瀏覽數', icon: 'visibility', color: '#8b5cf6' },
].map((c) => ({ ...c, value: main.data[c.key] })))

const plakoroCards = computed(() => [
  { key: 'players', label: '有存資料的登入玩家', icon: 'person', color: '#3b82f6', value: plakoro.data.players.total },
  { key: 'ladder', label: '本季天梯玩家', icon: 'trophy', color: 'var(--warning)', value: plakoro.data.ladder.seasonPlayers },
  { key: 'matches', label: '本季天梯場數', icon: 'swords', color: '#8b5cf6', value: plakoro.data.ladder.seasonMatches },
  { key: 'rooms', label: '進行中的好友房間', icon: 'meeting_room', color: 'var(--success)', value: plakoro.data.rooms.active },
])

async function load(target, request) {
  try {
    target.data = (await request()).data
  } catch (e) {
    console.error('Failed to load stats', e)
    target.error = true
  }
}

onMounted(() => {
  load(main, adminApi.getStats)
  load(plakoro, adminApi.getPlakoroStats)
})
</script>

<template>
  <div>
    <h1 class="page-title">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">dashboard</span>
      總覽
    </h1>

    <section class="section">
      <div class="section-head">
        <h2>Poké Champions</h2>
        <router-link to="/admin/teams" class="link">隊伍管理</router-link>
      </div>
      <p v-if="main.error" class="error" role="alert">讀取失敗，請重新整理；持續失敗請登出後再登入。</p>
      <AdminStatCards v-else-if="main.data" :cards="mainCards" />
      <p v-else class="note" role="status">讀取中…</p>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>PLAKORO</h2>
        <router-link to="/admin/plakoro" class="link">玩家與天梯</router-link>
      </div>
      <p v-if="plakoro.error" class="error" role="alert">讀取失敗，請重新整理；持續失敗請登出後再登入。</p>
      <AdminStatCards v-else-if="plakoro.data" :cards="plakoroCards" />
      <p v-else class="note" role="status">讀取中…</p>
    </section>
  </div>
</template>

<style scoped src="./adminPage.css"></style>
