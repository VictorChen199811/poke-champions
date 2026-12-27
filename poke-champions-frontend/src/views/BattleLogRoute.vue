<script setup>
import { useAuth } from '../composables/useAuth'
import { useRoute } from 'vue-router'
import BattleLogPage from './BattleLogPage.vue'
import SharedReplay from './SharedReplay.vue'

const route = useRoute()
const { user, loading } = useAuth()
</script>

<template>
  <SharedReplay v-if="route.hash.startsWith('#replay=')" :key="route.hash" :code="route.hash.slice(8)" />
  <!-- Remount on identity changes so no account data or open dialogs survive logout. -->
  <BattleLogPage v-else-if="!loading" :key="user?.uid || ''" :uid="user?.uid || ''" />
</template>
