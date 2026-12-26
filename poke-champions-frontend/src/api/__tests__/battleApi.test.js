import { expect, it, vi } from 'vitest'
import { battleApi, battleError } from '../battleApi'

const { user, request } = vi.hoisted(() => ({ user: { value: null }, request: vi.fn() }))
vi.mock('../../composables/useAuth', () => ({ useAuth: () => ({ user }) }))
vi.mock('axios', () => ({ default: { create: () => ({ request }) } }))

it('never sends a battle with the next account token when login changes mid-request', async () => {
  user.value = { uid: 'a', getIdToken: async () => 'token-a' }
  const api = battleApi('a')
  const pending = api.remove({ id: 'b', revision: 8 })
  user.value = { uid: 'b', getIdToken: async () => 'token-b' }
  await expect(pending).rejects.toThrow('account')
  await expect(api.changes(0)).rejects.toThrow('account')
  expect(request).not.toHaveBeenCalled()
})

it('rejects late responses after logout and reports conflicts separately from network errors', async () => {
  user.value = { uid: 'a', getIdToken: async () => 'token-a' }
  request.mockImplementationOnce(async () => {
    user.value = null
    return { data: { changes: [], more: false } }
  })
  await expect(battleApi('a').changes(10)).rejects.toThrow('account')
  expect(request).toHaveBeenCalledWith({ method: 'get', params: { after: 10 }, headers: { Authorization: 'Bearer token-a' } })
  expect(battleError({ response: { status: 409 } }, 'a')).toBe('log.conflict')
  expect(battleError(new Error('offline'), 'a')).toBe('log.cloudError')
})
