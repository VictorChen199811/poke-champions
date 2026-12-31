import { effectScope, nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDraftReplacement } from '../../composables/useDraftReplacement'
import { DRAFT_STORAGE_KEY, useTeamStore } from '../../composables/useTeamStore'
import { FORMAT_KEY, useLocalTeams } from '../../composables/useLocalTeams'
import { useBattlePreference } from '../../composables/useBattlePreference'
import { starterTeams } from '../../data/starterTeams'

const store = useTeamStore()
const local = useLocalTeams()
const prefs = useBattlePreference()
const members = starterTeams[0].slots
let scope, draft
beforeEach(() => {
  scope = effectScope()
  draft = scope.run(() => useDraftReplacement())
})
afterEach(async () => {
  scope.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  local.setActiveLocalTeam(null)
  local.localTeams.splice(0)
  store.teamMembers.forEach((_, i) => store.clearSlot(i))
  await nextTick()
  store.saveNow()
  localStorage.clear()
})

it('detaches the save target, persists immediately, then restores the original link and inherited format', async () => {
  const id = local.saveTeam({ title: 'saved', battleFormat: 'singles' }, [])
  local.setActiveLocalTeam(id)
  const before = draft.capture()
  const change = draft.replace(before, members, 'doubles', { starter: true })
  expect(change.error).toBeUndefined()
  expect(local.activeLocalTeamId.value).toBeNull()
  expect(localStorage.getItem(FORMAT_KEY)).toBe('doubles')
  expect(JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY)).every(m => m.pokemon)).toBe(true)
  await nextTick()
  expect(draft.matches(change.applied)).toBe(true)
  expect(change.undo().error).toBeUndefined()
  expect(local.activeLocalTeamId.value).toBe(id)
  expect(local.draftFormat.value).toBeNull()
  expect(prefs.teamFormat.value).toBe('singles')
  expect(localStorage.getItem(FORMAT_KEY)).toBe('singles')
  expect(JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY)).every(m => !m.pokemon)).toBe(true)
  expect(change.undo().error).toBe('stale')
})

it('applies a partial screenshot in one save and restores the original draft on undo', () => {
  const id = local.saveTeam({ title: 'saved', battleFormat: 'singles' }, [])
  local.setActiveLocalTeam(id)
  store.restoreSlot(5, members[1])
  const slots = Array.from({ length: 6 }, store.emptyMember)
  slots[0] = members[0]
  const change = draft.importMembers(draft.capture(), slots)
  expect(change.error).toBeUndefined()
  expect(local.activeLocalTeamId.value).toBe(id)
  expect(prefs.teamFormat.value).toBe('singles')
  const read = () => JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY)).map(m => m.pokemon)
  expect(read()).toEqual([members[0].pokemon, null, null, null, null, null])
  expect(change.undo().error).toBeUndefined()
  expect(read()).toEqual([null, null, null, null, null, members[1].pokemon])
})

it('rejects empty screenshots and protects edits during recognition and after import', () => {
  const before = draft.capture()
  expect(draft.importMembers(before, Array.from({ length: 6 }, store.emptyMember)).error).toBe('invalid')
  store.restoreSlot(0, members[1])
  expect(draft.importMembers(before, members).error).toBe('stale')
  expect(store.teamMembers[0].pokemon).toEqual(members[1].pokemon)
  const change = draft.importMembers(draft.capture(), members)
  store.clearSlot(0)
  expect(change.undo().error).toBe('stale')
  expect(store.teamMembers[0].pokemon).toBeNull()
})

it('recovers only into an empty draft, including storage populated before mounting', () => {
  const stamp = draft.capture()
  localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(members))
  expect(draft.importMembers(stamp, members, { emptyOnly: true }).error).toBe('stale')
  expect(store.teamMembers.every(m => !m.pokemon)).toBe(true)
  expect(JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY))).toEqual(members)
  localStorage.removeItem(DRAFT_STORAGE_KEY)
  const change = draft.importMembers(stamp, members, { emptyOnly: true })
  expect(change.error).toBeUndefined()
  expect(draft.importMembers(draft.capture(), members, { emptyOnly: true }).error).toBe('stale')
  expect(change.undo().error).toBeUndefined()
  expect(store.teamMembers.every(m => !m.pokemon)).toBe(true)
})

it('refuses a late response even if an intervening edit was reverted', () => {
  const stamp = draft.capture()
  store.restoreSlot(4, members[1])
  expect(draft.replace(stamp, members, 'doubles', { starter: true }).error).toBe('stale')
  expect(store.teamMembers[4].pokemon).toEqual(members[1].pokemon)
  store.clearSlot(4)
  expect(draft.replace(stamp, members, 'doubles', { starter: true }).error).toBe('stale')
  const changed = draft.capture()
  local.setActiveLocalTeam('different')
  expect(draft.matches(changed)).toBe(false)
})

it('protects an edited team from undo and refuses incomplete replacements', () => {
  expect(draft.replace(draft.capture(), members.slice(1), 'doubles').error).toBe('invalid')
  const change = draft.replace(draft.capture(), members, 'doubles')
  store.teamMembers[3].nature = 'serious'
  expect(change.undo().error).toBe('stale')
  expect(store.teamMembers[3].nature).toBe('serious')
  expect(members[3].nature).not.toBe('serious')
})

it('blocks a stale preview after another tab saves a draft', () => {
  vi.stubGlobal('window', new EventTarget())
  const otherTab = scope.run(() => useDraftReplacement())
  const before = otherTab.capture()
  window.dispatchEvent(Object.assign(new Event('storage'), { key: DRAFT_STORAGE_KEY }))
  expect(otherTab.replace(before, members, 'doubles', { starter: true }).error).toBe('stale')
  expect(store.teamMembers.every(m => !m.pokemon)).toBe(true)
})

it('prepares every slot before writing the first member', () => {
  const before = store.teamMembers.map(store.snapshotMember)
  const failing = scope.run(() => useDraftReplacement(i => {
    if (i === 4) throw new Error('display lookup failed')
  }))
  const stamp = failing.capture()
  expect(failing.replace(stamp, members, 'doubles').error).toBe('save')
  expect(failing.matches(stamp)).toBe(true)
  expect(store.teamMembers).toEqual(before)
})

it('rolls back a failed storage write with the previous slots, format and save link', () => {
  const id = local.saveTeam({ title: 'old', battleFormat: 'singles' }, [])
  local.setActiveLocalTeam(id)
  const write = localStorage.setItem.bind(localStorage)
  const spy = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key === DRAFT_STORAGE_KEY && JSON.parse(value)[0].pokemon) throw new Error('quota')
    write(key, value)
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(draft.replace(draft.capture(), members, 'doubles', { starter: true }).error).toBe('save')
  expect(spy).toHaveBeenCalled()
  expect(local.activeLocalTeamId.value).toBe(id)
  expect(prefs.teamFormat.value).toBe('singles')
  expect(store.teamMembers.every(m => !m.pokemon)).toBe(true)
})

it('keeps the association when completing an existing core and undoes all six slots', () => {
  local.setActiveLocalTeam('existing')
  prefs.setTeamFormat('singles')
  store.restoreSlot(2, members[2])
  const change = draft.replace(draft.capture(), members, 'doubles')
  expect(local.activeLocalTeamId.value).toBe('existing')
  expect(change.undo().error).toBeUndefined()
  expect(store.teamMembers.map(m => m.pokemon)).toEqual([null, null, members[2].pokemon, null, null, null])
  expect(prefs.teamFormat.value).toBe('singles')
})
