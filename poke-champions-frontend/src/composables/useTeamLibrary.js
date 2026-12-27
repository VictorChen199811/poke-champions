import { computed } from 'vue'
import { accountBookApi } from '../api/accountBookApi'
import { createAccountBook } from './createAccountBook'
import { newId } from '../utils/plannerBook'
import { dropFolder, validLibrary, mergeLibrary, MAX_COMPARE } from '../utils/teamLibrary'

const state = createAccountBook({
  key:'poke-champions:team-library:v1', empty:{ folders:[], favorites:[], compare:[] },
  validBook:validLibrary, apiFor:uid => accountBookApi(uid, 'team-library'), conflict:'library.conflict',
})
const { book, uid, ready, local, localError, error } = state
const preview = computed(() => uid.value && ready.value && !localError.value ? mergeLibrary(book.value,local.value) : null)
const saved = computed(() => new Map(book.value.favorites.map(f => [f.code,f.folder])))
const folders = computed(() => book.value.folders)
const compare = computed(() => book.value.compare)
const ids = computed(() => new Set(folders.value.map(f => f.id)))
const codesFor = group => book.value.favorites.filter(f =>
  group === 'all' || (group === 'none' ? !f.folder : f.folder === group)).map(f => f.code)

async function write(next) {
  if (!validLibrary(next)) {
    error.value = 'library.limit'
    return false
  }
  return state.write(next)
}

function favorite(code) {
  const { favorites } = book.value
  return write({ ...book.value, favorites:saved.value.has(code)
    ? favorites.filter(f => f.code !== code) : [{ code, folder:'' },...favorites] })
}

function assign(code, folder) {
  if (!saved.value.has(code) || (folder && !ids.value.has(folder))) return false
  return write({ ...book.value, favorites:book.value.favorites.map(f => f.code === code ? {code,folder} : f) })
}

function editFolder(id, name, code = '') {
  const folder = { id:id || newId(), name:name.trim() }
  if (id && !ids.value.has(id)) return false
  const next = id ? folders.value.map(f => f.id === id ? folder : f) : [...folders.value,folder]
  const favorites = book.value.favorites.map(f => f.code === code ? { ...f, folder:folder.id } : f)
  return write({ ...book.value, folders:next, favorites })
}

function toggleCompare(code) {
  const current = compare.value
  if (!current.includes(code) && current.length >= MAX_COMPARE) return false
  return write({ ...book.value, compare:current.includes(code) ? current.filter(s => s !== code) : [...current,code] })
}

export function useTeamLibrary() {
  state.subscribe()
  return {
    book, uid, ready, localError, error, preview, saved, folders, compare, codesFor,
    locked:state.locked, busy:state.busy, refresh:state.refresh, syncedAt:state.syncedAt,
    whenReady:state.whenReady, favorite, assign, editFolder, toggleCompare,
    removeFolder:id => write(dropFolder(book.value,id)),
    importLocal:plan => plan && plan === preview.value && write(plan.book),
    clearCompare:() => write({ ...book.value, compare:[] }),
  }
}
