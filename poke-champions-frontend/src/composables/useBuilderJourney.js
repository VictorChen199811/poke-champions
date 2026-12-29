import { watch } from 'vue'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { journey } from '../utils/teamJourney'
import { FALLBACK_IDLE_MS } from '../utils/builderSession'
import { draftKey, slotSnapshot } from '../utils/teamGeneration/request'
import { createRosterSnapshot } from '../utils/teamGeneration/snapshot'
import { validateCompleteTeam } from '../utils/teamGeneration/validation'
import { useConsent } from './useConsent'

// A public-team import writes the draft before routing to the builder. Keep
// a one-use, in-memory handoff so a plain page load is never an import.
let handoff
export function beginSharedImport(members) {
  const { choice } = useConsent()
  if (choice.value !== 'granted') return () => {}
  const before = members.map(slotSnapshot)
  return () => { handoff = { before, after: draftKey(null, members) } }
}
watch(useConsent().choice, () => { handoff = null }, { flush: 'sync' })

export function useBuilderJourney(members, format, loading, roster, items, importing, screenshot) {
  const { choice } = useConsent()
  const key = () => choice.value === 'granted' ? draftKey(format.value, members) : null
  let shared = handoff && handoff.after === draftKey(null, members) ? handoff.before : null
  handoff = null
  let source = 'manual'
  let initial, catalog, entry, lastActivity, priorImport
  let previousComplete = false
  function start(before) {
    initial = before
    lastActivity = Date.now()
    previousComplete = false
    const [mode, slots] = JSON.parse(before)
    entry = journey.syncSession().then(active => {
      if (active) journey.enter(mode, slots.filter(Boolean).length)
      return active
    })
  }
  // Capture before URL handoff or the first edit, even if the tag is still loading.
  watch([loading, choice], () => {
    if (choice.value !== 'granted') shared = priorImport = null
    if (loading.value || choice.value !== 'granted') return
    priorImport = shared
    shared = null
    source = priorImport ? 'import' : 'manual'
    start(key())
  }, { immediate: true, flush: 'sync' })

  watch([key, loading, choice, importing, screenshot], async ([current, busy, consent, pasting, scanning], [before], onCleanup) => {
    if (busy || consent !== 'granted' || pasting || scanning) return
    if (Date.now() - lastActivity >= FALLBACK_IDLE_MS) start(before || current)
    lastActivity = Date.now()
    const method = source
    const importedFrom = priorImport
    priorImport = null
    source = 'manual'
    let stale = false
    onCleanup(() => { stale = true })
    if (!await entry || stale || !journey.needsCheck()) return
    if (!members.every(m => m.pokemon && m.heldItem && m.ability && m.moves?.filter(Boolean).length === 4)) {
      previousComplete = false
      return
    }
    try {
      // Validate against the same public catalog for all four methods. If the
      // caller edited a full restored team during the read, check its prior
      // legality too, instead of treating the first edit as a new completion.
      catalog ??= pokemonRosterApi.getDetailsBatch().then(({ data }) =>
        createRosterSnapshot({ roster: roster.value, items: items.value, batch: data }))
      const snapshot = await catalog
      if (stale || current !== key() || importing.value || screenshot.value || !journey.needsCheck()) return
      if (importedFrom || (before === initial && current !== initial)) {
        previousComplete = validateCompleteTeam(snapshot, importedFrom || JSON.parse(initial)[1]).ready
      }
      previousComplete = previousComplete || (!importedFrom && current === initial)
        ? validateCompleteTeam(snapshot, members).ready
        : journey.complete(format.value, members, snapshot, method)
    } catch {
      catalog = null
    }
  }, { flush: 'post' })
  return method => { source = method }
}
