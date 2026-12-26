<script setup>
import { useAuth } from '../composables/useAuth'
import BattleLogPage from './BattleLogPage.vue'

const { user, loading } = useAuth()
</script>

<template>
  <!-- Remount on identity changes so no account data or open dialogs survive logout. -->
  <BattleLogPage v-if="!loading" :key="user?.uid || ''" :uid="user?.uid || ''" />
</template>
