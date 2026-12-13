import { rosterClient } from './client'
import { applyItemNameOverride, applyItemNameOverrides } from '../data/itemNameOverrides'

// 回傳的持有物會先套用前端的名稱修正（見 src/data/itemNameOverrides.js）
const withList = (request) => request.then((res) => ({ ...res, data: applyItemNameOverrides(res.data) }))
const withOne = (request) => request.then((res) => ({ ...res, data: applyItemNameOverride(res.data) }))

export const itemRosterApi = {
  getItems: () => withList(rosterClient.get('/items')),
  getItem: (name) => withOne(rosterClient.get(`/items/${name}`)),
  getItemsByCategory: (category) => withList(rosterClient.get(`/items/category/${category}`)),
}
