<script setup>
import { onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { sharedReplay } from '../api/replayApi'
import ReplayPlayer from '../components/ReplayPlayer.vue'
import BaseButton from '../components/ui/BaseButton.vue'

const props = defineProps({code:String})
const { t } = useI18n()
const { localePath } = useLocalePath()
const trace = shallowRef(null)
const error = ref('')
async function load() {
  error.value = ''
  try { trace.value = await sharedReplay(props.code) }
  catch(e) {
    error.value = e.message==='invalid' || [400,404].includes(e.response?.status) ? 'replay.unavailable':'replay.network'
  }
}
onMounted(load)
</script>

<template>
  <div class="container arena-page shared">
    <h1 class="race-title">{{ t('replay.shared') }}</h1>
    <ReplayPlayer v-if="trace" :trace="trace" />
    <div v-else-if="error" role="alert">
      <p>{{ t(error) }}</p>
      <BaseButton v-if="error==='replay.network'" @click="load">{{ t('log.retry') }}</BaseButton>
    </div>
    <p v-else role="status">{{ t('common.loading') }}</p>
    <BaseButton :to="{path:localePath('/battle-log'),query:{view:'tactics'}}" icon="video_library">{{ t('replay.library') }}</BaseButton>
  </div>
</template>

<style scoped>
.shared { max-width:840px; }
.shared .replay-player,.shared [role] { margin:16px 0; background:var(--arena-surface); padding:clamp(10px,3vw,24px); border:1px solid var(--border); border-radius:12px; }
</style>
