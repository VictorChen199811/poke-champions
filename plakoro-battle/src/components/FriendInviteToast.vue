<script setup>
// 好友寄來對戰邀請時，不管在哪一頁都跳出來的提示。對戰進行中不跳（邀請會留在好友頁）。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PkButton from './ui/PkButton.vue'
import { inBattle } from '../game/battleMode.js'
import { liveInvites, dismissInvite, takeInvite } from '../game/account/friends.js'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()

// 好友頁本身就列著邀請，不必再跳一次；已經在那個房間裡也不用
const invite = computed(() => {
  if (inBattle.value || route.name === 'friends' || route.name === 'friends-add') return null
  return liveInvites.value.find((i) => !(route.name === 'pvp-room' && String(route.params.code).toUpperCase() === i.room)) ?? null
})
function join() {
  const code = takeInvite(invite.value)
  router.push({ name: 'pvp-room', params: { locale: locale.value, code } })
}
</script>

<template>
  <Transition name="toast">
    <div v-if="invite" :key="invite.uid + invite.room" class="toast" role="alertdialog" aria-labelledby="invite-toast-title">
      <p id="invite-toast-title" class="toast__title">{{ t('friends.inviteFrom', { who: invite.name || t('friends.unnamed') }) }}<span v-if="invite.format === 'bo3'" class="toast__format">{{ t('pvp.format.bo3') }}</span></p>
      <div class="toast__actions">
        <PkButton size="sm" variant="primary" @click="join">{{ t('friends.join') }}</PkButton>
        <PkButton size="sm" variant="ghost" @click="dismissInvite(invite.uid)">{{ t('friends.decline') }}</PkButton>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.toast {
  position: fixed; right: 16px; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 30;
  display: flex; flex-direction: column; gap: 10px; width: min(360px, calc(100vw - 32px)); padding: 14px 16px;
  background: var(--bg-elevated); border: 1px solid var(--accent); border-radius: var(--radius); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
}
.toast__title { font-weight: 800; overflow-wrap: anywhere; }
.toast__format { margin-left: 8px; font-size: var(--fs-sm); font-weight: 500; color: var(--text-muted); }
.toast__actions { display: flex; gap: 8px; }
.toast-enter-active, .toast-leave-active { transition: transform 0.2s ease, opacity 0.2s ease; }
.toast-enter-from, .toast-leave-to { transform: translateY(12px); opacity: 0; }
@media (prefers-reduced-motion: reduce) { .toast-enter-active, .toast-leave-active { transition: none; } }
</style>
