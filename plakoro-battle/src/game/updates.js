// 首頁「最新更新」：資料變動的記錄（updates.json），新的在前。
import data from '../data/updates.json'

/** 每種資料對應到哪一頁 */
export const UPDATE_ROUTES = { products: 'products', pokemon: 'moves', moves: 'moves', dice: 'dice', faq: 'rules' }
export const UPDATE_KINDS = Object.keys(UPDATE_ROUTES)

export const UPDATES = [...data.entries].sort((a, b) => b.date.localeCompare(a.date))
export const latestUpdates = (n = 5) => UPDATES.slice(0, n)
