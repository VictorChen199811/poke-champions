import { accountBookApi } from './accountBookApi'

export const plannerApi = uid => accountBookApi(uid, 'planner')
