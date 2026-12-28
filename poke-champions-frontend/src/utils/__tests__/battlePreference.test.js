import { afterEach, describe, expect, it, vi } from 'vitest'
import { useBattlePreference } from '../../composables/useBattlePreference'
import { useLocalTeams } from '../../composables/useLocalTeams'

describe('首頁預設賽制', () => {
  const prefs = useBattlePreference()
  const teams = useLocalTeams()
  afterEach(() => {
    vi.unstubAllGlobals()
    teams.setActiveLocalTeam(null)
    localStorage.clear()
  })

  it('儲存偏好、忽略無效輸入，並轉換為隊伍使用的格式', async () => {
    prefs.setMode('single')
    prefs.setMode('unknown')
    expect(useBattlePreference().mode.value).toBe('single')
    expect(prefs.teamFormat.value).toBe('singles')
    vi.resetModules()
    const reloaded = await import('../../composables/useBattlePreference')
    expect(reloaded.useBattlePreference().mode.value).toBe('single')
  })

  it('目前使用的本機隊伍優先，且不改變首頁偏好', () => {
    prefs.setMode('double')
    const id = teams.saveTeam({ title: 'A', battleFormat: 'singles' }, [])
    teams.setActiveLocalTeam(id)
    expect(prefs.teamFormat.value).toBe('singles')
    expect(prefs.mode.value).toBe('double')
    teams.removeTeam(id)
    expect(prefs.teamFormat.value).toBe('doubles')
  })

  it('切換草稿賽制不直接覆寫收藏或首頁設定，重新載入隊伍後使用該隊賽制', () => {
    prefs.setMode('double')
    const id = teams.saveTeam({ title: 'B', battleFormat: 'singles' }, [])
    teams.setActiveLocalTeam(id)
    expect(prefs.teamFormat.value).toBe('singles')
    prefs.setTeamFormat('doubles')
    expect(prefs.teamFormat.value).toBe('doubles')
    expect(teams.getTeam(id).battleFormat).toBe('singles')
    teams.setActiveLocalTeam(id)
    expect(prefs.teamFormat.value).toBe('singles')
    expect(prefs.mode.value).toBe('double')
    teams.removeTeam(id)
  })

  it('草稿的單打賽制可在重新整理後還原', async () => {
    prefs.setMode('double')
    prefs.setTeamFormat('singles')
    vi.resetModules()
    const { useBattlePreference: reload } = await import('../../composables/useBattlePreference')
    expect(reload().teamFormat.value).toBe('singles')
    expect(reload().mode.value).toBe('double')
  })

  it('瀏覽器禁止寫入仍可切換', () => {
    vi.stubGlobal('localStorage', { setItem() { throw new Error('denied') } })
    prefs.setMode('single')
    expect(prefs.teamFormat.value).toBe('singles')
  })
})
