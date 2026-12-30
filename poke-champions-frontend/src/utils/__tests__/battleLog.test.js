import { describe, expect, it } from 'vitest'
import { newBattle, followedPlan, teamKey, validBattle, parseBattleBackup, summarizeBattles, winRate } from '../battleLog'
import zh from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'

function member(n) {
  return {
    pokemon: { nationalDexNumber: n, apiName: 'mon-' + n },
    ability: { name: 'pressure' }, heldItem: { name: 'leftovers' },
    moves: [{ name: 'tackle' }, null, { name: 'protect' }], statPoints: { hp: 12, speed: 32 },
  }
}

function fixture() {
  return {
    format: 'doubles',
    myTeam: [member(1), null, member(2), member(3), member(4), member(5)],
    opponentTeam: [null, { ...member(6), basePokemon: member(7).pokemon }, member(8)],
    plan: { key: 'balanced', picks: [2, 4, 0, 5].map(index => ({ index })) },
  }
}

describe('battle snapshots', () => {
  it('maps sparse advisor slots, isolates actual picks and never assumes opponent builds', () => {
    const source = fixture()
    const b = newBattle(source)
    expect(validBattle(b)).toBe(true)
    expect(b.picks).toEqual([1, 3, 0, 4])
    b.picks.reverse()
    expect(b.recommendation).toEqual([1, 3, 0, 4])
    source.myTeam[0].heldItem.name = 'changed'
    source.myTeam[0].moves[0].name = 'changed'
    expect(b.team[0].item.name).toBe('leftovers')
    expect(b.team[0].moves[0].name).toBe('tackle')
    expect(b.team[0].points).toEqual([12, 0, 0, 0, 0, 32])
    expect(b.opponents[0].apiName).toBe('mon-7')
    expect(b.opponents[0]).not.toHaveProperty('moves')
    expect(b.seen).toEqual([])
  })

  it('compares actual leads separately from team selection', () => {
    const b = newBattle(fixture())
    expect(followedPlan({ ...b, picks: [3, 1, 4, 0] })).toBe(true)
    expect(followedPlan({ ...b, picks: [0, 1, 4, 3] })).toBe(false)
    expect(followedPlan({ ...b, picks: [1, 3, 2, 4] })).toBe(false)
    const single = { ...b, format: 'singles', recommendation: [1, 3, 0] }
    expect(followedPlan({ ...single, picks: [3, 1, 0] })).toBe(false)
  })

  it('groups reordered builds and distinguishes moves, items, natures, abilities and points', () => {
    const b = newBattle(fixture())
    const key = teamKey(b)
    b.title = 'renamed'
    b.team.reverse()
    b.team[0].moves.reverse()
    expect(teamKey(b)).toBe(key)
    for (const mutate of [
      m => { m.nature = 'bold' }, m => { m.ability = null }, m => { m.item = null },
      m => { m.moves.pop() }, m => { m.points[0]++ },
    ]) {
      const copy = structuredClone(b)
      mutate(copy.team[0])
      expect(teamKey(copy)).not.toBe(key)
    }
  })
})

describe('personal stats', () => {
  it('uses roster availability as pick denominator and excludes pending and unobserved opponents', () => {
    const b = newBattle(fixture())
    expect(summarizeBattles([b])).toMatchObject({ total: 0, members: [], recent: [], pending: 1 })
    const stats = summarizeBattles([b, { ...b, result: 'win', seen: [1], season: 'S1' },
      { ...b, result: 'loss', picks: [3, 1, 2, 4] }])
    expect(stats).toMatchObject({ total: 2, wins: 1, losses: 1, pending: 1 })
    expect(stats.members.find(row => row.key === 'mon-1')).toMatchObject({ eligible: 2, games: 1, wins: 1 })
    expect(stats.rivals).toMatchObject([{ key: 'mon-8', games: 1, wins: 1 }])
    expect(stats.leads).toMatchObject([{ games: 2, wins: 1 }])
    expect(stats.teams).toMatchObject([{ games: 2, wins: 1 }])
    expect(stats.plans).toMatchObject([{ key: 'matched', wins: 1 }, { key: 'changed', wins: 0 }])
    expect(stats.seasons).toHaveLength(2)
    expect(winRate(0, 0)).toBe('—')
    expect(winRate(2, 3)).toBe('66.7%')
  })

  it('calculates streaks over completed games and takes the latest ten by battle time', () => {
    const records = Array.from('wwwwplwlwwlw', (code, i) => ({
      ...newBattle(fixture()), playedAt: i + 1, result: { w: 'win', l: 'loss', p: 'pending' }[code],
    }))
    const stats = summarizeBattles(records)
    expect(stats.best).toBe(4)
    expect(stats.recent.map(b => b.playedAt)).toEqual([12, 11, 10, 9, 8, 7, 6, 4, 3, 2])
  })
})

it('only accepts complete backups with valid stored revisions, labels, times and slots', () => {
  const record = { ...newBattle(fixture()), revision: 1 }
  const pack = (records, version = 1) => JSON.stringify({ app: 'poke-champions-battles', version, records })
  expect(parseBattleBackup(pack([record]))[0].id).toBe(record.id)
  expect(() => parseBattleBackup(pack([], 2))).toThrow()
  expect(() => parseBattleBackup('{}')).toThrow()
  for (const patch of [
    { revision: 0 }, { playedAt: -1 }, { note: 'x'.repeat(1001) }, { result: 'draw' },
    { picks: [1, 1, 2, 3] }, { recommendation: [1, 2, 3, 5] }, { picks: [0, 1, 2] },
    { seen: [-1] }, { seen: [0, 0] }, { opponents: [null] }, { team: [null] },
    { opponents: [{ ...record.opponents[0], displayName: {} }] },
  ]) {
    expect(() => parseBattleBackup(pack([record, { ...record, ...patch }]))).toThrow()
  }
})

it('keeps battle log translations and interpolation variables aligned', () => {
  const entries = locale => ({ ...locale.log, ...locale.routes.battleLog, nav: locale.nav.battleLog })
  const tokens = text => (text.match(/\{\w+\}/g) || []).sort()
  const reference = entries(zh)
  for (const [locale, messages] of Object.entries({ en, ja })) {
    const translated = entries(messages)
    expect(Object.keys(translated).sort()).toEqual(Object.keys(reference).sort())
    for (const [key, value] of Object.entries(translated)) {
      for (const form of value.split('|')) {
        expect(tokens(form), `${locale} ${key}: ${form}`).toEqual(tokens(reference[key]))
      }
    }
  }
})
