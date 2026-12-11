<script setup>
import { computed, onMounted, ref } from 'vue'
import { adminApi } from '../../api/adminApi'
import BaseButton from '../../components/ui/BaseButton.vue'
import AdminStatCards from './AdminStatCards.vue'

const TIERS = { poke: '精靈球級', great: '超級球級', ultra: '高級球級', master: '大師球級', champion: '冠軍級' }
const ROOM_STATUS = { waiting: '等待加入', setup: '配置中', rps: '猜拳中', pick: '選隊中', playing: '對戰中', finished: '已結束' }

const stats = ref(null)
const error = ref(false)
const loading = ref(false)

const ladderCards = computed(() => {
  const l = stats.value.ladder
  return [
    { key: 'ever', label: '曾開始天梯的玩家', icon: 'trophy', color: 'var(--warning)', value: l.everStarted },
    { key: 'season', label: '本季打完至少一場', icon: 'person', color: '#3b82f6', value: l.seasonPlayers },
    { key: 'matches', label: '本季總場數', icon: 'swords', color: '#8b5cf6', value: l.seasonMatches },
    { key: 'wins', label: '本季玩家勝場', icon: 'check_circle', color: 'var(--success)', value: l.seasonWins },
  ]
})
const playerCards = computed(() => {
  const p = stats.value.players
  return [
    { key: 'total', label: '有存資料的玩家', icon: 'groups', color: '#3b82f6', value: p.total },
    { key: 'dice', label: '有登記角色骰', icon: 'casino', color: 'var(--success)', value: p.withDice },
    { key: 'builds', label: '有存構築', icon: 'build', color: 'var(--warning)', value: p.withBuilds },
    { key: 'records', label: '有對戰紀錄', icon: 'history', color: '#8b5cf6', value: p.withRecords },
  ]
})

async function load() {
  loading.value = true
  error.value = false
  try {
    stats.value = (await adminApi.getPlakoroStats()).data
  } catch (e) {
    console.error('Failed to load PLAKORO stats', e)
    error.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<template>
  <div>
    <h1 class="page-title">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">trophy</span>
      PLAKORO 玩家與天梯
    </h1>

    <p v-if="error" class="error" role="alert">讀取失敗，請稍後再試；持續失敗請登出後再登入。</p>
    <p v-if="loading && !stats" class="note" role="status">讀取中…</p>

    <template v-if="stats">
      <section class="section">
        <div class="section-head">
          <h2>天梯（{{ stats.ladder.season }} 賽季）</h2>
          <BaseButton variant="secondary" :disabled="loading" @click="load">{{ loading ? '更新中…' : '重新整理' }}</BaseButton>
        </div>
        <AdminStatCards :cards="ladderCards" />
        <p class="note">只包含登入玩家。沒登入的玩家進度存在自己的瀏覽器，這裡算不到，所以實際人數可能更多。</p>
      </section>

      <section class="section">
        <div class="section-head"><h2>本季段位分布</h2></div>
        <div class="panel">
          <div v-for="(label, key) in TIERS" :key="key" class="row">
            <span>{{ label }}</span><span>{{ stats.ladder.tiers[key] }} 人</span>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2>登入玩家</h2></div>
        <AdminStatCards :cards="playerCards" />
      </section>

      <section class="section">
        <div class="section-head"><h2>好友對戰房間</h2></div>
        <div class="panel">
          <div class="row"><span>最近 10 分鐘有動作</span><span>{{ stats.rooms.active }} 間</span></div>
          <div v-for="(n, status) in stats.rooms.byStatus" :key="status" class="row">
            <span class="muted">{{ ROOM_STATUS[status] ?? status }}</span><span>{{ n }} 間</span>
          </div>
        </div>
        <p class="note">閒置超過 10 分鐘的房間會自動清掉，不需要手動處理。</p>
      </section>
    </template>
  </div>
</template>

<style scoped src="./adminPage.css"></style>
