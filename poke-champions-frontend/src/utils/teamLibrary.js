import { newId } from './plannerBook'

export const MAX_COMPARE = 3
export const MAX_FOLDERS = 30
export const MAX_SAVED = 300
const validCode = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,12}$/.test(s)
const canonical = s => s.toLowerCase()
const unique = list => new Set(list).size === list.length

export function validLibrary(book) {
  if (!book || Object.keys(book).length !== 3) return false
  const { favorites, compare, folders } = book
  if (!Array.isArray(folders) || folders.length > MAX_FOLDERS || !Array.isArray(favorites) || favorites.length > MAX_SAVED ||
      !Array.isArray(compare) || compare.length > MAX_COMPARE) return false
  if (!folders.every(f => typeof f?.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(f.id) &&
    typeof f.name === 'string' && f.name.trim() && f.name.trim() === f.name && f.name.length <= 32 &&
    !/[\x00-\x1f\x7f-\x9f]/.test(f.name) && Object.keys(f).length === 2)) return false
  const ids = folders.map(f => f.id)
  return unique(ids) && unique(folders.map(f => canonical(f.name))) &&
    favorites.every(f => validCode(f?.code) && Object.keys(f).length === 2 && (!f.folder ? f.folder === '' : ids.includes(f.folder))) &&
    unique(favorites.map(f => f.code)) && unique(compare) && compare.every(validCode)
}

export function dropFolder(book, id) {
  return {
    ...book,
    folders:book.folders.filter(f => f.id !== id),
    favorites:book.favorites.map(f => f.folder === id ? { ...f, folder:'' } : f),
  }
}

// Existing account assignments win. Never evict a comparison to make room for an import.
export function mergeLibrary(cloud, guest) {
  const folders = [...cloud.folders]
  const mapped = new Map([['','']])
  for (const f of guest.folders) {
    const match = folders.find(c => canonical(c.name) === canonical(f.name))
    const id = match?.id || (folders.some(c => c.id === f.id) ? newId() : f.id)
    if (!match) folders.push({ id, name:f.name })
    mapped.set(f.id, id)
  }
  const saved = new Set(cloud.favorites.map(f => f.code))
  const add = guest.favorites.filter(f => !saved.has(f.code)).map(f => ({ ...f, folder:mapped.get(f.folder) }))
  const compare = [...new Set([...cloud.compare, ...guest.compare])].slice(0, MAX_COMPARE)
  const book = { folders, favorites:[...cloud.favorites, ...add], compare }
  const counts = { folders:folders.length-cloud.folders.length, saved:add.length, compare:compare.length-cloud.compare.length }
  return Object.values(counts).some(Boolean) ? { book, counts } : null
}
