import { describe, it, expect, beforeEach } from 'vitest'
import { useLocalTeams, LOCAL_TEAMS_KEY } from '../../composables/useLocalTeams'
import { useSavedSets, SAVED_SETS_KEY } from '../../composables/useSavedSets'
import { buildBackup, parseBackup, backupFileName } from '../localBackup'

const garchomp = { apiName: 'garchomp', nationalDexNumber: 445, chineseName: '烈咬陸鯊' }
const rotom = { apiName: 'rotom-wash', nationalDexNumber: 479, chineseName: '清洗洛托姆' }

function member(pokemon, extra = {}) {
  return {
    pokemon,
    types: ['dragon', 'ground'],
    ability: { name: 'rough-skin' },
    baseAbility: null,
    _availableAbilities: [{ name: 'rough-skin' }],
    _learnableMoves: [{ name: 'earthquake' }],
    statPoints: { hp: 2, attack: 32, defense: 0, specialAttack: 0, specialDefense: 0, speed: 32 },
    nature: 'jolly',
    moves: [{ name: 'earthquake' }, null, null, null],
    heldItem: { name: 'choice-scarf' },
    ...extra,
  }
}

function emptyTeam() {
  return Array.from({ length: 6 }, () => ({ pokemon: null }))
}

describe('useLocalTeams', () => {
  const store = useLocalTeams()
  beforeEach(() => {
    store.localTeams.splice(0)
    localStorage.removeItem(LOCAL_TEAMS_KEY)
  })

  it('存檔時寫進 localStorage，不帶招式清單這類執行時資料', () => {
    const members = emptyTeam()
    members[0] = member(garchomp)
    const id = store.saveTeam({ title: '  沙暴隊  ', battleFormat: 'doubles' }, members)
    expect(id).toBeTruthy()
    const saved = JSON.parse(localStorage.getItem(LOCAL_TEAMS_KEY))
    expect(saved).toHaveLength(1)
    expect(saved[0].title).toBe('沙暴隊')
    expect(saved[0].battleFormat).toBe('doubles')
    expect(saved[0].members).toHaveLength(6)
    expect(saved[0].members[0].pokemon.apiName).toBe('garchomp')
    expect(saved[0].members[0]._learnableMoves).toBeUndefined()
    expect(saved[0].members[1]).toEqual({ pokemon: null })
  })

  it('給既有 id 就覆蓋，不另外新增', () => {
    const members = emptyTeam()
    members[0] = member(garchomp)
    const id = store.saveTeam({ title: 'A' }, members)
    const again = store.saveTeam({ id, title: 'B' }, members)
    expect(again).toBe(id)
    expect(store.localTeams).toHaveLength(1)
    expect(store.getTeam(id).title).toBe('B')
  })

  it('合併備份：新的加入、較新的覆蓋、較舊的不動', () => {
    const members = emptyTeam()
    const id = store.saveTeam({ title: '現有' }, members)
    const current = store.getTeam(id)
    const result = store.mergeTeams([
      { ...current, title: '舊版', updatedAt: '2000-01-01T00:00:00.000Z' },
      { id: 't_new', title: '新隊伍', members: emptyTeam(), updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'bad', title: '缺成員' },
    ])
    expect(result).toEqual({ added: 1, updated: 0 })
    expect(store.getTeam(id).title).toBe('現有')
    expect(store.getTeam('t_new').title).toBe('新隊伍')
  })

  it('刪除時一併清掉「組隊中的本機隊伍」', () => {
    const id = store.saveTeam({ title: 'X' }, emptyTeam())
    store.setActiveLocalTeam(id)
    store.removeTeam(id)
    expect(store.activeLocalTeamId.value).toBeNull()
    expect(store.localTeams).toHaveLength(0)
  })
})

describe('useSavedSets', () => {
  const store = useSavedSets()
  beforeEach(() => {
    store.savedSets.splice(0)
    localStorage.removeItem(SAVED_SETS_KEY)
  })

  it('沒有寶可夢的格子不能存', () => {
    expect(store.saveSet({}, { pokemon: null })).toBeNull()
  })

  it('同一隻的育成論排在最前面', () => {
    store.saveSet({ name: '洛托姆' }, member(rotom))
    store.saveSet({ name: '圍巾' }, member(garchomp))
    store.saveSet({ name: '劍舞' }, member(garchomp))
    const list = store.setsFor(rotom)
    expect(list[0].name).toBe('洛托姆')
    expect(store.latestFor(garchomp).member.pokemon.apiName).toBe('garchomp')
    expect(JSON.parse(localStorage.getItem(SAVED_SETS_KEY))).toHaveLength(3)
  })
})

describe('localBackup', () => {
  it('打包後可以再讀回來，壞掉的項目會被略過', () => {
    const teams = [{ id: 't1', title: 'A', members: emptyTeam(), updatedAt: '2026-01-01' }]
    const sets = [{ id: 's1', member: { pokemon: garchomp } }, { id: 's2', member: { pokemon: null } }]
    const text = JSON.stringify(buildBackup(teams, sets, new Date('2026-12-17T00:00:00Z')))
    const parsed = parseBackup(text)
    expect(parsed.teams).toHaveLength(1)
    expect(parsed.sets.map((s) => s.id)).toEqual(['s1'])
  })

  it.each(['not json', '{"app":"other","version":1}', '{"app":"poke-champions","version":99}'])(
    '不是本站備份檔就丟錯：%s',
    (text) => {
      expect(() => parseBackup(text)).toThrow('invalid')
    },
  )

  it('檔名帶日期', () => {
    expect(backupFileName(new Date(2026, 11, 7))).toBe('poke-champions-backup-20261207.json')
  })
})
