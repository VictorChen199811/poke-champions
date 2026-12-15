import { describe, expect, it } from 'vitest'
import sample from '../../../scripts/weekly-changes/sample-changes.json'
import { buildWeeklyChangesHtml } from '../weeklyChangesCard'

const noArt = { species: async () => null, item: async () => null }

describe('buildWeeklyChangesHtml', () => {
  it('renders zh names, deltas and the off-list label', async () => {
    const html = await buildWeeklyChangesHtml(sample, 'zh', noArt)
    expect(html).toContain('雙打配招週報')
    expect(html).toContain('12/07 → 12/14')
    expect(html).toContain('再來一次')
    expect(html).toContain('+12.5')
    expect(html).toContain('−14.4')
    expect(html).toContain('榜外 → 7.4%')
    expect(html).toContain('另有 3 項')
    expect(html).toContain('Pokémon Champions Battle Data')
  })

  it('uses ja names and falls back to zh when ja is missing', async () => {
    const data = structuredClone(sample)
    data.moves.up[0].move.ja = null
    const html = await buildWeeklyChangesHtml(data, 'ja', noArt)
    expect(html).toContain('ダブル 採用率週報')
    expect(html).toContain('再來一次')
    expect(html).toContain('おはかまいり')
  })

  it('escapes names and shows the empty state', async () => {
    const data = structuredClone(sample)
    data.sample = false
    data.topItemChanges = []
    data.moves = { up: [], down: [], totalUp: 0, totalDown: 0 }
    data.items.up[0].item.zh = '<b>x</b>'
    const html = await buildWeeklyChangesHtml(data, 'zh', noArt)
    expect(html).not.toContain('範例資料')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('本週沒有變化超過 ±5 的項目')
  })
})
