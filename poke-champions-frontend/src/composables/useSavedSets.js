import { reactive, ref } from 'vue'
import { newLocalId, serializeMember } from './useLocalTeams'

/**
 * 育成論：存起來的單隻寶可夢配置（招式、道具、特性、性格、能力點、備註），
 * 組其他隊伍時可以直接套用。存在這台裝置（localStorage），備份檔會一起帶走。
 */
export const SAVED_SETS_KEY = 'poke-champions-saved-sets'
export const MAX_SAVED_SETS = 300

export function isValidSet(set) {
  return Boolean(set && typeof set.id === 'string' && set.member?.pokemon?.apiName)
}

function readStorage() {
  try {
    const raw = localStorage.getItem(SAVED_SETS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(isValidSet) : []
  } catch {
    return []
  }
}

const savedSets = reactive(readStorage())
const storageError = ref(false)

function persist() {
  try {
    localStorage.setItem(SAVED_SETS_KEY, JSON.stringify(savedSets))
    storageError.value = false
    return true
  } catch (e) {
    storageError.value = true
    console.error('育成論儲存失敗', e)
    return false
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== SAVED_SETS_KEY) return
    savedSets.splice(0, savedSets.length, ...readStorage())
  })
}

/** 同一隻寶可夢（含 Mega／地區型態）才算「這隻的育成論」 */
export function setMatchesPokemon(set, pokemon) {
  if (!set?.member?.pokemon || !pokemon) return false
  return set.member.pokemon.apiName === pokemon.apiName
}

export function useSavedSets() {
  function sorted() {
    return [...savedSets].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  }

  /** 先列這隻寶可夢的育成論，其他的排在後面 */
  function setsFor(pokemon) {
    const all = sorted()
    if (!pokemon) return all
    return [...all.filter((s) => setMatchesPokemon(s, pokemon)), ...all.filter((s) => !setMatchesPokemon(s, pokemon))]
  }

  function latestFor(pokemon) {
    return sorted().find((s) => setMatchesPokemon(s, pokemon)) || null
  }

  /** @returns {string|null} 存好的 id；空間不足時回傳 null */
  function saveSet({ id = null, name = '', note = '' }, member) {
    if (!member?.pokemon) return null
    const now = new Date().toISOString()
    const data = {
      name: String(name || '').trim().slice(0, 60),
      note: String(note || '').trim().slice(0, 500),
      member: serializeMember(member),
      updatedAt: now,
    }
    const existing = id ? savedSets.find((s) => s.id === id) : null
    let savedId
    if (existing) {
      Object.assign(existing, data)
      savedId = existing.id
    } else {
      if (savedSets.length >= MAX_SAVED_SETS) return null
      savedId = newLocalId('s')
      savedSets.push({ id: savedId, createdAt: now, ...data })
    }
    if (!persist()) return null
    return savedId
  }

  function removeSet(id) {
    const idx = savedSets.findIndex((s) => s.id === id)
    if (idx < 0) return false
    savedSets.splice(idx, 1)
    persist()
    return true
  }

  function mergeSets(incoming) {
    let added = 0
    let updated = 0
    for (const set of incoming || []) {
      if (!isValidSet(set)) continue
      const existing = savedSets.find((s) => s.id === set.id)
      if (!existing) {
        if (savedSets.length >= MAX_SAVED_SETS) break
        savedSets.push(JSON.parse(JSON.stringify(set)))
        added++
      } else if ((set.updatedAt || '') > (existing.updatedAt || '')) {
        Object.assign(existing, JSON.parse(JSON.stringify(set)))
        updated++
      }
    }
    if (added || updated) persist()
    return { added, updated }
  }

  return { savedSets, storageError, sorted, setsFor, latestFor, saveSet, removeSet, mergeSets }
}
