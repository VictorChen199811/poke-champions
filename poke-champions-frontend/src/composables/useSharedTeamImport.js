import { computed, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useLocalePath } from './useLocalePath'
import { useLocalTeams } from './useLocalTeams'
import { beginSharedImport } from './useBuilderJourney'
import { useTeamStore, markTeamSource } from './useTeamStore'

export function useSharedTeamImport() {
  const { teamMembers, restoreSlot } = useTeamStore()
  const { setActiveLocalTeam, setDraftFormat } = useLocalTeams()
  const router = useRouter()
  const { localePath } = useLocalePath()
  const pendingImport = shallowRef(null)
  const hasTeam = computed(() => teamMembers.some(m => m?.pokemon))

  function requestImport(team) {
    if (!Array.isArray(team?.teamSnapshot) || !team.teamSnapshot.slice(0,6).some(m => m?.pokemon)) return
    pendingImport.value = team
    if (!hasTeam.value) confirmImport()
  }
  function confirmImport() {
    if (!pendingImport.value) return
    const finishImport = beginSharedImport(teamMembers)
    const snapshot = pendingImport.value.teamSnapshot
    setActiveLocalTeam(null)
    setDraftFormat(pendingImport.value.battleFormat)
    markTeamSource('shared_team')
    for (let i = 0; i < teamMembers.length; i++) restoreSlot(i, snapshot[i]?.pokemon ? snapshot[i] : {})
    finishImport()
    pendingImport.value = null
    router.push(localePath('/team-builder'))
  }
  return { pendingImport, hasTeam, requestImport, confirmImport }
}
