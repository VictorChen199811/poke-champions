import { describe, expect, it } from 'vitest'
import { buildTeam, data as development } from '../../../scripts/fixtures/advisor-m9.mjs'
import sample from '../../../scripts/fixtures/advisor-m9-holdout.json'
import { estimateOpponentSpread, legalLineup } from '../battleMatchup'
import { resolvedProfile } from '../duelAnalysis'

// Validate the split and the input data, without tying the recommender to
// a particular lead or score on the evaluation sample.
describe.each(['single', 'double'])('M9 獨立樣本 %s', mode => {
  it('以未參與調整的核心及其常見隊友組隊，任兩隊最多重複四隻', () => {
    expect(sample.asOf).toBe(development.asOf)
    const dex = (data, line) => line.split(' ').map(t => data.pokemon[t.split(':')[0]].nationalDexNumber)
    const previous = Object.values(development.teams[mode]).map(line => dex(development, line))
    expect(Object.keys(sample.teams[mode])).toHaveLength(14)
    for (const [anchor, line] of Object.entries(sample.teams[mode])) {
      const ids = dex(sample, line)
      const [first, ...others] = line.split(' ').map(t => t.split(':')[0])
      expect(first).toBe(anchor)
      expect(development[mode]).not.toHaveProperty(anchor)
      expect(new Set(ids).size).toBe(6)
      expect(others.every(id => sample.teammateRanks[mode][anchor].slice(0, 10).includes(id))).toBe(true)
      for (const old of previous) expect(ids.filter(id => old.includes(id)).length).toBeLessThanOrEqual(4)
      previous.push(ids)
    }
  })

  it('預覽配置和驗收用四招分開建立，六隻道具不重複、最多一隻 Mega', () => {
    for (const name of Object.keys(sample.teams[mode])) {
      const { members, preview } = buildTeam(mode, name, estimateOpponentSpread, sample)
      const profiles = members.map(m => resolvedProfile(m))
      expect(legalLineup(profiles.map(p => p.fighter))).toBe(true)
      for (const [i, member] of members.entries()) {
        expect(member.moves).toHaveLength(4)
        expect(preview[i].moves.length).toBeGreaterThanOrEqual(4)
        expect(preview[i].moves).not.toBe(member.moves)
        expect(preview[i].heldItem).toBe(preview[i].itemRates[0].rate >= 0.3 ? preview[i].itemRates[0].slug : null)
      }
    }
  })
})
