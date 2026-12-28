import { describe, expect, it, vi } from 'vitest'
import { runTournamentTeamRefresh } from '../tournamentTeamRefresh'

const report = (over) => ({
  data: {
    totalPages: 2, tournamentsScanned: 20, teamsChecked: 80, teamsUpdated: 80,
    teamsWithItemsAdded: 30, teamsWithMembersAdded: 1, teamsKept: 0, errors: 0, ...over,
  },
})

describe('runTournamentTeamRefresh', () => {
  it('walks every page with the same mode and adds up the counts', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(report())
      .mockResolvedValueOnce(report({ teamsUpdated: 5, teamsWithItemsAdded: 2, errors: 1 }))
    const progress = vi.fn()

    const total = await runTournamentTeamRefresh(request, { dryRun: true, onProgress: progress })

    expect(request.mock.calls).toEqual([[0, true], [1, true]])
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]])
    expect(total).toMatchObject({ teamsUpdated: 85, teamsWithItemsAdded: 32, errors: 1, tournamentsScanned: 40 })
  })

  it('stops after one request when there is nothing to scan', async () => {
    const request = vi.fn().mockResolvedValue(report({ totalPages: 0, teamsUpdated: 0 }))
    await runTournamentTeamRefresh(request, { dryRun: false })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('stops at a failed page and reports what was already done', async () => {
    const failure = new Error('timeout')
    const request = vi.fn().mockResolvedValueOnce(report({ totalPages: 3 })).mockRejectedValueOnce(failure)

    await expect(runTournamentTeamRefresh(request, { dryRun: false })).rejects.toBe(failure)
    expect(failure.partial.teamsUpdated).toBe(80)
    expect(request).toHaveBeenCalledTimes(2)
  })
})
