import { computed, reactive, ref, toRaw, watch } from 'vue'

/**
 * 存在這台裝置（localStorage）的隊伍清單。不用登入就能存，登入後可以上傳到帳號。
 * 組隊建構器本身的「目前這一隊」仍然由 useTeamStore 自動暫存，這裡是另外收藏起來的多支隊伍。
 */
export const LOCAL_TEAMS_KEY = 'poke-champions-local-teams'
export const MAX_LOCAL_TEAMS = 100

function readStorage() {
  try {
    const raw = localStorage.getItem(LOCAL_TEAMS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(isValidLocalTeam) : []
  } catch {
    return []
  }
}

export function isValidLocalTeam(team) {
  return Boolean(
    team &&
      typeof team.id === 'string' &&
      typeof team.title === 'string' &&
      Array.isArray(team.members) &&
      team.members.length === 6,
  )
}

/** 只留下要存的欄位（不存招式清單、特性清單這類執行時才載入的資料） */
export function serializeMember(m) {
  if (!m?.pokemon) return { pokemon: null }
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(toRaw(v))))
  return {
    pokemon: clone(m.pokemon),
    types: clone(m.types) || [],
    ability: clone(m.ability) || null,
    baseAbility: clone(m.baseAbility) || null,
    statPoints: { ...m.statPoints },
    nature: m.nature || 'serious',
    moves: clone(m.moves) || [null, null, null, null],
    heldItem: clone(m.heldItem) || null,
  }
}

export function newLocalId(prefix = 't') {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now().toString(36)}${rand}`
}

const localTeams = reactive(readStorage())
const storageError = ref(false)

/** 組隊建構器目前載入的是哪一支本機隊伍（存檔時預設覆蓋它） */
const activeLocalTeamId = ref(null)

// 草稿賽制跟著目前的隊伍暫存，重新整理後不恢復本機隊伍的覆寫權限。
export const FORMAT_KEY = 'poke-champions-team-format'
function readDraftFormat() {
  try {
    const value = localStorage.getItem(FORMAT_KEY)
    if (value === 'singles' || value === 'doubles') return value
  } catch { /* Storage may be unavailable. */ }
  return null
}

const draftFormat = ref(readDraftFormat())
const activeTeamFormat = computed(() =>
  draftFormat.value ?? localTeams.find(t => t.id === activeLocalTeamId.value)?.battleFormat ?? null,
)

function setDraftFormat(value) {
  draftFormat.value = value === 'singles' || value === 'doubles' ? value : null
}

watch(activeTeamFormat, value => {
  try {
    if (value) localStorage.setItem(FORMAT_KEY, value)
    else localStorage.removeItem(FORMAT_KEY)
  } catch { /* Keep the in-memory choice. */ }
}, { flush: 'sync' })

function persist() {
  try {
    localStorage.setItem(LOCAL_TEAMS_KEY, JSON.stringify(localTeams))
    storageError.value = false
    return true
  } catch (e) {
    // 無痕模式或空間已滿
    storageError.value = true
    console.error('本機隊伍儲存失敗', e)
    return false
  }
}

// 另一個分頁改了清單時同步過來
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== LOCAL_TEAMS_KEY) return
    localTeams.splice(0, localTeams.length, ...readStorage())
  })
}

export function useLocalTeams() {
  function sorted() {
    return [...localTeams].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  }

  function getTeam(id) {
    return localTeams.find((t) => t.id === id) || null
  }

  /**
   * 存一支隊伍。給 id 而且存在就覆蓋，否則新增。
   * @returns {string|null} 存好的 id；空間不足時回傳 null
   */
  function saveTeam({ id = null, title, battleFormat = 'singles', description = '', rentalCode = '' }, members) {
    const now = new Date().toISOString()
    const data = {
      title: String(title || '').trim().slice(0, 100),
      battleFormat: battleFormat === 'doubles' ? 'doubles' : 'singles',
      description: String(description || '').trim().slice(0, 500),
      rentalCode: String(rentalCode || '').trim().slice(0, 20),
      members: members.map(serializeMember),
      updatedAt: now,
    }
    const existing = id ? getTeam(id) : null
    let savedId
    if (existing) {
      Object.assign(existing, data)
      savedId = existing.id
    } else {
      if (localTeams.length >= MAX_LOCAL_TEAMS) return null
      savedId = newLocalId('t')
      localTeams.push({ id: savedId, createdAt: now, ...data })
    }
    if (!persist()) return null
    return savedId
  }

  function removeTeam(id) {
    const idx = localTeams.findIndex((t) => t.id === id)
    if (idx < 0) return false
    localTeams.splice(idx, 1)
    if (activeLocalTeamId.value === id) setActiveLocalTeam(null)
    persist()
    return true
  }

  /** 從備份檔合併：同 id 以較新的為準，沒有的就加入。回傳新增＋更新的數量 */
  function mergeTeams(incoming) {
    let added = 0
    let updated = 0
    for (const team of incoming || []) {
      if (!isValidLocalTeam(team)) continue
      const existing = getTeam(team.id)
      if (!existing) {
        if (localTeams.length >= MAX_LOCAL_TEAMS) break
        localTeams.push(JSON.parse(JSON.stringify(team)))
        added++
      } else if ((team.updatedAt || '') > (existing.updatedAt || '')) {
        Object.assign(existing, JSON.parse(JSON.stringify(team)))
        updated++
      }
    }
    if (added || updated) persist()
    return { added, updated }
  }

  function setActiveLocalTeam(id) {
    activeLocalTeamId.value = id || null
    setDraftFormat(null)
  }

  return {
    localTeams,
    storageError,
    activeLocalTeamId,
    activeTeamFormat,
    draftFormat: computed(() => draftFormat.value),
    setDraftFormat,
    sorted,
    getTeam,
    saveTeam,
    removeTeam,
    mergeTeams,
    setActiveLocalTeam,
  }
}
