<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { MAX_COMPARE } from '../utils/teamLibrary'
import { useTeamLibrary } from '../composables/useTeamLibrary'

const props = defineProps({ team:{ type:Object, required:true } })
const emit = defineEmits(['assign','compare'])
const { t } = useI18n()
const { saved, folders, compare, locked, favorite, toggleCompare } = useTeamLibrary()
const code = computed(() => props.team.shareCode)
const marked = computed(() => saved.value.has(code.value))
const folder = computed(() => folders.value.find(f => f.id === saved.value.get(code.value)))
const selected = computed(() => compare.value.includes(code.value))
const full = computed(() => !selected.value && compare.value.length >= MAX_COMPARE)
</script>

<template>
  <div class="collection-actions" role="group" :aria-label="team.title">
    <button type="button" class="save-team" :title="t(marked ? 'library.unsave' : 'library.save')" :aria-pressed="marked" :disabled="locked" @click="favorite(code)">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ marked ? 'bookmark_added' : 'bookmark' }}</span>
      {{ t(marked ? 'library.saved' : 'library.save') }}
    </button>
    <button v-if="marked" type="button" class="move-team" :disabled="locked" :title="t('library.move')" @click="emit('assign',code)">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">folder_open</span>
      <span>{{ folder?.name || t('library.file') }}</span>
    </button>
    <button type="button" class="compare-team" :title="t(full ? 'library.comparison' : selected ? 'library.out' : 'library.compare')" :aria-pressed="selected" :disabled="locked"
      @click="full ? emit('compare') : toggleCompare(code)">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">{{ selected ? 'check_circle' : 'compare_arrows' }}</span>
      {{ t(full ? 'library.full' : selected ? 'library.added' : 'library.compare') }}
    </button>
  </div>
</template>

<style scoped>
.collection-actions { display:flex; align-items:center; gap:4px; border-top:1px solid var(--border); padding:4px 0; min-width:0 }
button {
  min-height:44px; display:inline-flex; align-items:center; justify-content:center; gap:5px; padding:0 8px;
  font:inherit; font-size:13px; font-weight:700; border-radius:var(--radius-sm);
  color:var(--text-secondary); border:0; background:none; white-space:nowrap;
}
button:hover, button[aria-pressed=true] { color:var(--accent-text); background:var(--accent-soft) }
button:disabled { opacity:.6 }
.material-symbols-rounded { font-size:19px }
.compare-team { margin-left:auto }
.move-team { min-width:0 }
.move-team span:last-child { overflow:hidden; text-overflow:ellipsis }
@media(max-width:380px) {
  button { font-size:12px; gap:3px; padding:0 4px }
  .material-symbols-rounded { font-size:17px }
}
</style>
