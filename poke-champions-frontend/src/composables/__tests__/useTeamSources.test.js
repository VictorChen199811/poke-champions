import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLocalTeams } from '../useLocalTeams'
import { BUILDER_SOURCE, useTeamSources } from '../useTeamSources'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }))

describe('team import sources', () => {
  const { localTeams, saveTeam, removeTeam } = useLocalTeams()
  const members = Array.from({ length: 6 }, () => ({ pokemon: null }))
  afterEach(() => {
    for (const team of [...localTeams]) removeTeam(team.id)
  })

  it('offers the builder and saved device teams to guests', () => {
    const selected = ref(BUILDER_SOURCE)
    const { options, current } = useTeamSources(ref([]), selected, 'builder')
    expect(options.value).toEqual([{ value: BUILDER_SOURCE, label: 'builder' }])
    const id = saveTeam({ title: 'Test', battleFormat: 'doubles' }, members)
    selected.value = options.value[1].value
    expect(current.value.local).toMatchObject({ id, battleFormat: 'doubles', members })
    expect(current.value.account).toBeUndefined()
    removeTeam(id)
    expect(current.value).toBeUndefined()
  })

  it('distinguishes a local team and account team even with identical titles and IDs', () => {
    const id = saveTeam({ title: 'Same' }, members)
    const account = ref([{ title: 'Same', shareCode: id }])
    const selected = ref(id)
    const { options, current } = useTeamSources(account, selected, 'builder')
    expect(current.value.account.shareCode).toBe(id)
    expect(options.value[1].label).not.toBe(options.value[2].label)
    account.value = []
    expect(current.value).toBeUndefined()
    selected.value = options.value[1].value
    expect(current.value.local.id).toBe(id)
  })
})
