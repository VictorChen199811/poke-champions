import { improvePlan, rebuildPlans } from '../utils/teamGeneration/improvements'
import { createSnapshot } from '../utils/teamGeneration/snapshot'
import { generateTeams } from '../utils/teamGeneration/search'

self.onmessage = ({ data: { id, revision, request, data, plans, names, edit } }) => {
  const send = message => self.postMessage({ id, revision, ...message })
  try {
    const result = edit ? improvePlan(request, createSnapshot(request, data), plans, names, edit)
      : plans ? { plans: rebuildPlans(request, createSnapshot(request, data), plans, names) }
      : generateTeams(request, data, (phase, done, total) => send({ phase, done, total }))
    send({ result })
  } catch {
    send({ result: { plans: [], error: { code: 'data' } } })
  }
}
