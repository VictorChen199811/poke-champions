import { createSnapshot } from './snapshot'
import { draftKey } from './request'
import { validSelection, validateTeam } from './validation'
import { buildMegaCandidatesByDex, isMegaPokemon, resolveEffectivePokemon } from '../battleRules'

// Rehydrate only the finalists (plus their Mega forms) on the main thread.
// Recheck all locks against the original request before handing anything to Vue.
function previewSnapshot(request, data, plans) {
  const { batch, roster } = data
  const byDex = buildMegaCandidatesByDex(roster)
  const names = new Set()
  for (const slot of plans.flatMap(plan => plan.slots)) {
    const pokemon = roster.find(m => m.apiName === slot.pokemon.apiName)
    if (!pokemon) throw new Error('stale')
    names.add(pokemon.apiName)
    const display = resolveEffectivePokemon({ ...slot, pokemon }, byDex)
    if (isMegaPokemon(display)) names.add(display.apiName)
  }
  const pokemon = Object.fromEntries([...names].map(name => [name, batch.pokemon[name]]))
  return createSnapshot(request, { ...data, batch: { ...batch, pokemon } })
}

export function preparePreviews(request, data, plans) {
  const snapshot = previewSnapshot(request, data, plans)
  return plans.map(plan => {
    const checked = validateTeam(request, snapshot, plan.slots)
    if (!checked.ready) throw new Error('stale')
    return builderMembers(checked.members, snapshot)
  })
}

// Do not emit rendered objects back into the editor. Rehydrate from the
// verified slot identifiers, then check the displayed lineup and all locks.
export function confirmPlan(request, data, plan, preview, format, rulesVersion) {
  if (request.format !== format || plan.format !== format || request.rulesVersion !== rulesVersion ||
      plan.rulesVersion !== rulesVersion || plan.evidence.dataVersion !== request.dataVersion ||
      plan.evidence.scoreVersion !== request.scoreVersion || plan.key !== JSON.stringify(plan.slots) ||
      draftKey(format, preview) !== draftKey(format, plan.slots)) throw new Error('stale')
  const snapshot = previewSnapshot(request, data, [plan])
  const checked = validateTeam(request, snapshot, plan.slots)
  const { lead, back } = plan.selection
  if (!checked.ready || lead.length !== (format === 'singles' ? 1 : 2) ||
      !validSelection(format, checked.members, [...lead, ...back])) throw new Error('stale')
  return builderMembers(checked.members, snapshot)
}

export function builderMembers(members, snapshot) {
  return members.map(({ slotIdx, display, ...m }) => ({
    ...m, types: snapshot.roster.get(m.pokemon.apiName).types,
    _learnableMoves: snapshot.moves[m.pokemon.apiName],
    _availableAbilities: snapshot.abilities[display.apiName],
  }))
}

export function createGenerationSession(source, makeWorker = () =>
  new Worker(new URL('../../workers/teamGeneration.worker.js', import.meta.url), { type: 'module' })) {
  let current
  let sequence = 0
  function cancel() {
    current?.finish(null)
  }
  function start(request, revision, progress = () => {}, matchup) {
    cancel()
    const id = ++sequence
    return new Promise((resolve, reject) => {
      const job = {
        finish(result, error) {
          if (current !== job) return
          current = null
          job.worker?.terminate()
          if (error) reject(error)
          else resolve(result)
        },
      }
      current = job
      const loading = matchup ? Promise.resolve(matchup.data) : source.forGeneration(request)
      loading.then(data => {
        if (job !== current) return
        const worker = job.worker = makeWorker()
        worker.onerror = worker.onmessageerror = () => job.finish(null, new Error('worker'))
        worker.onmessage = ({ data: message }) => {
          if (job !== current || id !== message.id || revision !== message.revision) return
          if (message.result) job.finish({ ...message.result, data })
          else progress(message)
        }
        worker.postMessage({ id, revision, request, data, plans: matchup?.plans, names: matchup?.names, edit: matchup?.edit })
      }).catch(e => job.finish(null, e))
    })
  }
  return { start, cancel }
}
