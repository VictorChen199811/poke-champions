<script setup>
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import BaseButton from './ui/BaseButton.vue'
import { useSavedSets } from '../composables/useSavedSets'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'

/** 把組隊建構器裡的一隻寶可夢存成育成論 */
const props = defineProps({
  open: Boolean,
  member: { type: Object, default: null },
})
const emit = defineEmits(['close', 'saved'])

const { t } = useI18n()
const { saveSet } = useSavedSets()
const name = ref('')
const note = ref('')
const error = ref('')

watch(() => props.open, (open) => {
  if (!open) return
  name.value = ''
  note.value = ''
  error.value = ''
})

function submit() {
  if (!props.member?.pokemon) return
  const id = saveSet({ name: name.value, note: note.value }, props.member)
  if (!id) {
    error.value = t('localTeams.saveFailed')
    return
  }
  emit('saved', { id, title: name.value.trim() || localizedName(props.member.pokemon) })
  emit('close')
}
</script>

<template>
  <BaseModal :open="open" :title="t('savedSets.saveTitle')" max-width="440px" initial-focus="#save-set-name" @close="emit('close')">
    <form v-if="member?.pokemon" class="save-set" @submit.prevent="submit">
      <div class="save-set-who">
        <img :src="getPokemonImageUrl(member.pokemon)" alt="" />
        <span>{{ localizedName(member.pokemon) }}</span>
      </div>
      <p class="save-set-hint">{{ t('savedSets.saveHint') }}</p>
      <label class="form-label">
        <span>{{ t('savedSets.nameLabel') }}</span>
        <input id="save-set-name" v-model="name" type="text" maxlength="60" :placeholder="t('savedSets.namePlaceholder')" />
      </label>
      <label class="form-label">
        <span>{{ t('savedSets.noteLabel') }}</span>
        <textarea v-model="note" rows="3" maxlength="500" :placeholder="t('savedSets.notePlaceholder')"></textarea>
      </label>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <div class="modal-actions">
        <BaseButton variant="ghost" @click="emit('close')">{{ t('common.cancel') }}</BaseButton>
        <BaseButton variant="primary" type="submit" icon="bookmark_add">{{ t('savedSets.saveSubmit') }}</BaseButton>
      </div>
    </form>
  </BaseModal>
</template>

<style scoped>
.save-set { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px 20px; }
.save-set-who { display: flex; align-items: center; gap: 8px; font-weight: 600; color: var(--text-primary); }
.save-set-who img { width: 40px; height: 40px; object-fit: contain; }
.save-set-hint { margin: 0; font-size: var(--fs-sm); color: var(--text-secondary); line-height: 1.5; }
.form-label { display: flex; flex-direction: column; gap: 6px; font-size: var(--fs-sm); font-weight: 600; color: var(--text-secondary); }
.form-label input, .form-label textarea { padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-primary); font-size: var(--fs-sm); font-family: inherit; }
.form-label textarea { resize: vertical; }
.form-error { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
</style>
