import { onScopeDispose, ref, watch } from 'vue'
import { useBattlePreference } from './useBattlePreference'
import { FORMAT_KEY, useLocalTeams } from './useLocalTeams'
import { DRAFT_STORAGE_KEY, useTeamStore } from './useTeamStore'
import { draftKey } from '../utils/teamGeneration/request'

// Capture before opening the dialog. A revision also rejects edits that were
// changed back while the async roster/source checks were in flight.
export function useDraftReplacement(beforeSlot = () => {}) {
  const store = useTeamStore()
  const local = useLocalTeams()
  const { teamFormat } = useBattlePreference()
  const revision = ref(0)
  const key = () => draftKey(teamFormat.value, store.teamMembers)
  watch([key, local.activeLocalTeamId, local.draftFormat], () => revision.value++, { flush: 'sync' })
  let changedElsewhere = false
  function onStorage(event) {
    if (event.key === null || [DRAFT_STORAGE_KEY, FORMAT_KEY].includes(event.key)) {
      changedElsewhere = true
      revision.value++
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
    onScopeDispose(() => window.removeEventListener('storage', onStorage))
  }

  const capture = () => ({ revision: revision.value, key: key(), id: local.activeLocalTeamId.value })
  const matches = stamp => !changedElsewhere && stamp?.revision === revision.value &&
    stamp.key === key() && stamp.id === local.activeLocalTeamId.value
  const backup = () => ({
    members: store.teamMembers.map(store.snapshotMember),
    id: local.activeLocalTeamId.value,
    format: local.draftFormat.value,
  })

  function write({ members, format, id }) {
    members.forEach((member, i) => store.restoreSlot(i, member))
    if (local.activeLocalTeamId.value !== id) local.setActiveLocalTeam(id)
    local.setDraftFormat(format)
    // Batch changes must survive an immediate reload, including an undo.
    if (localStorage.getItem(FORMAT_KEY) !== local.activeTeamFormat.value || !store.saveNow()) {
      throw new Error('saveFailed')
    }
  }

  function commit(before, next) {
    if (!matches(before)) return { error: 'stale' }
    const previous = backup()
    // Prepare display caches and cancel pending lookups before mutating any
    // slot. Recovery must never depend on a callback that just failed.
    try {
      next.members.forEach((member, i) => beforeSlot(i, member))
    } catch {
      return { error: 'save' }
    }
    try {
      write(next)
    } catch {
      // Restore all in-memory values even when storage remains unavailable.
      try { write(previous) } catch { store.saveStatus.value = 'error' }
      return { error: 'save' }
    }
    const applied = capture()
    return { applied, undo: () => commit(applied, previous) }
  }

  function replace(before, members, format, { starter = false } = {}) {
    if (starter && (format !== 'doubles' || store.teamMembers.some(m => m.pokemon))) return { error: 'stale' }
    if (!['singles', 'doubles'].includes(format) || members?.length !== 6 ||
        !Array.from(members).every(m => m?.pokemon)) return { error: 'invalid' }
    return commit(before, { members, format, id: starter ? null : before.id })
  }
  // A confirmed import may contain empty slots. Keep the completeness
  // requirement for generated teams and share the same atomic save and undo.
  function importMembers(before, members, { emptyOnly = false } = {}) {
    if (!Array.isArray(members) || members.length !== 6 ||
        !Array.from(members).every(m => m && typeof m === 'object') ||
        !members.some(m => m.pokemon)) return { error: 'invalid' }
    if (emptyOnly) {
      // Another tab can populate storage before the builder even mounts.
      try {
        const persisted = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) || '[]')
        if (store.teamMembers.some(m => m.pokemon) || persisted.some(m => m?.pokemon)) return { error: 'stale' }
      } catch {
        return { error: 'save' }
      }
    }
    return commit(before, { members, format: local.draftFormat.value, id: before.id })
  }
  return { capture, matches, replace, importMembers }
}
