import { watch } from 'vue'
import { useConsent } from '../composables/useConsent'
import { hasAnalyticsConsent, trackEvent } from './analytics'
import { clearBuilderSession, FALLBACK_IDLE_MS, loadCohort, readTagSession, saveCohort } from './builderSession'
import { legalLineup } from './battleMatchup'
import { validateCompleteTeam } from './teamGeneration/validation'
import { draftKey } from './teamGeneration/request'

// Keep the exact six-slot comparison in memory only. The shared cohort
// contains no roster, opponent, account, share code or draft fingerprint.
export function createTeamJourney() {
  let group, completed = false, completedKey = null
  let session = null, lastSeen = 0, revision = 0
  function clear() {
    group = undefined
    completed = false
    completedKey = null
  }
  function reset() {
    revision++
    clear()
    session = null
    lastSeen = 0
    clearBuilderSession()
  }
  function restore() {
    const row = loadCohort(session)
    if (row) {
      group = row.group
      completed = row.completed
    }
  }
  async function syncSession() {
    if (!hasAnalyticsConsent()) return false
    const token = ++revision
    const current = await readTagSession()
    if (token !== revision || !hasAnalyticsConsent()) return false
    const expired = Date.now() - lastSeen >= FALLBACK_IDLE_MS
    // A blocked read during a known, recent visit must not create a second entry.
    if (current || expired) {
      if (session !== current || !current) clear()
      session = current
    }
    lastSeen = Date.now()
    restore()
    return true
  }
  function enter(format, count) {
    if (!hasAnalyticsConsent()) return reset()
    restore()
    if (group) {
      saveCohort(session, group, completed)
      return
    }
    const initial = count === 0 ? 'empty' : count === 6 ? 'full' : 'partial'
    if (trackEvent('builder_enter', { battle_format: format, initial_group: initial })) {
      group = initial
      saveCohort(session, group, false)
    }
  }
  function complete(format, members, catalog, source) {
    if (!hasAnalyticsConsent()) return reset()
    restore()
    if (!group || completed || !validateCompleteTeam(catalog, members).ready) return false
    if (trackEvent('team_complete', { battle_format: format, source, initial_group: group })) {
      completed = true
      completedKey = draftKey(format, members)
      saveCohort(session, group, true)
    }
    return completed
  }
  function advice(format, source, key = null) {
    if (!hasAnalyticsConsent()) return reset()
    const matched = !!key && key === completedKey
    const status = matched ? 'applied' : key || source === 'advisor' ? 'other' : 'preview'
    trackEvent('advice_view', { battle_format: format, source, status, initial_group: group })
  }
  return { reset, syncSession, enter, complete, advice, needsCheck: () => !!group && !completed && hasAnalyticsConsent() }
}
export const journey = createTeamJourney()
watch(useConsent().choice, value => {
  if (value !== 'granted') journey.reset()
}, { flush: 'sync' })

export function validAdvisorPlan(format, plan) {
  const { picks, leads } = plan
  const singles = format === 'singles'
  return picks.length === (singles ? 3 : 4) && leads.length === (singles ? 1 : 2) &&
    new Set(picks.map(p => p.index)).size === picks.length && new Set(leads).size === leads.length &&
    leads.every(row => picks.includes(row)) && legalLineup(picks.map(row => row.fighter))
}

export function startGenerationRun(format, count) {
  const started = performance.now()
  let active = trackEvent('team_gen_start', { battle_format: format, member_count: count })
  return (code, total = 0) => {
    if (!active) return
    active = null
    const duration = performance.now() - started
    const status = total ? (total === 3 ? 'success' : 'partial')
      : code === 'cancelled' ? code
      : ['noSolution', 'missingTacticPair', 'tooFew'].includes(code) ? 'no_solution'
      : ['data', 'missingCatalog', 'coreData'].includes(code) ? 'data' : 'invalid'
    trackEvent('team_gen_result', {
      battle_format: format, result_count: total, status,
      duration_bucket: duration < 1000 ? 'lt1s' : duration < 3000 ? '1to3s' : duration <= 5000 ? '3to5s' : 'gt5s',
    })
  }
}
