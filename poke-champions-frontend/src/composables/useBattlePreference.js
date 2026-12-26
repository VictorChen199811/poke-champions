import { computed, readonly, ref } from 'vue'
import { DEFAULT_BATTLE_MODE, normalizeBattleMode } from '../api/vgcMeta'
import { useLocalTeams } from './useLocalTeams'

const KEY = 'poke-battle-mode'
function readPreference() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'single' || saved === 'double') return saved
  } catch { /* Private browsing can block storage. */ }
  return normalizeBattleMode(DEFAULT_BATTLE_MODE)
}

const mode = ref(readPreference())
function setMode(value) {
  if (value !== 'single' && value !== 'double') return
  mode.value = value
  try { localStorage.setItem(KEY, value) } catch { /* Keep the in-memory choice. */ }
}

// Ranked APIs use single/double. Team snapshots and battle tools use singles/doubles.
// Only the home selector writes the preference. Imported teams and URLs are temporary.
export function useBattlePreference() {
  const { activeLocalTeamId, getTeam } = useLocalTeams()
  const teamFormat = computed(() => {
    const saved = activeLocalTeamId.value && getTeam(activeLocalTeamId.value)?.battleFormat
    if (saved === 'singles' || saved === 'doubles') return saved
    return mode.value === 'single' ? 'singles' : 'doubles'
  })
  return { mode: readonly(mode), setMode, teamFormat }
}
