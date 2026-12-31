import { reactive, ref, toRaw, watch } from 'vue'
import { localizedName } from '../utils/localizedName'
import { trackEvent } from '../utils/analytics'

// ═══════════════════════════════════════════════════
//  常數
// ═══════════════════════════════════════════════════
export const DRAFT_STORAGE_KEY = 'poke-champions-team'

export * from '../utils/teamStats'

// ═══════════════════════════════════════════════════
//  單例隊伍狀態（含 localStorage 持久化）
// ═══════════════════════════════════════════════════
function emptyMember() {
  return {
    pokemon: null,
    types: [],
    ability: null,
    baseAbility: null,
    _availableAbilities: [],
    statPoints: { hp:0, attack:0, defense:0, specialAttack:0, specialDefense:0, speed:0 },
    nature: 'serious',
    moves: [null, null, null, null],
    heldItem: null,
    _learnableMoves: [],
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length !== 6) return null
    return parsed.map(m => ({
      ...emptyMember(),
      ...m,
      moves: Array.isArray(m.moves) ? m.moves.slice(0, 4) : [null, null, null, null],
      _learnableMoves: [],
      _availableAbilities: [],
    }))
  } catch {
    return null
  }
}

function serializeForStorage(members) {
  return members.map(m => ({
    pokemon: m.pokemon,
    types: m.types,
    ability: m.ability,
    baseAbility: m.baseAbility,
    statPoints: { ...m.statPoints },
    nature: m.nature,
    moves: [...m.moves],
    heldItem: m.heldItem,
  }))
}

const saved = loadFromStorage()
const teamMembers = reactive(saved || Array.from({ length: 6 }, emptyMember))

// 存檔狀態：'saved' | 'saving' | 'error'，讓畫面能顯示「已自動儲存」
const saveStatus = ref('saved')

let saveTimer = null
function saveNow() {
  clearTimeout(saveTimer)
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(serializeForStorage(teamMembers)))
    saveStatus.value = 'saved'
    return true
  } catch (e) {
    saveStatus.value = 'error'
    console.error('隊伍儲存失敗', e)
    return false
  }
}

watch(teamMembers, () => {
  clearTimeout(saveTimer)
  saveStatus.value = 'saving'
  saveTimer = setTimeout(saveNow, 300)
}, { deep: true })

// Mobile browsers can suspend the 300 ms timer when opening the photo picker.
function flushDraft() {
  if (saveStatus.value === 'saving') saveNow()
}
function flushWhenHidden() {
  if (document.hidden) flushDraft()
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', flushWhenHidden)
  window.addEventListener('pagehide', flushDraft)
  import.meta.hot?.dispose(() => {
    document.removeEventListener('visibilitychange', flushWhenHidden)
    window.removeEventListener('pagehide', flushDraft)
  })
}

// GA4 team_create：組隊建構器從空隊變成有成員時算開始一支新隊伍。
// 進站時從 localStorage 還原的隊伍不算（那不是變動）。來源預設 manual，匯入前用 markTeamSource 標記。
let nextTeamSource = 'manual'
export function markTeamSource(method) {
  nextTeamSource = method
}
watch(
  () => teamMembers.filter((m) => m.pokemon).length,
  (count, previous) => {
    if (previous === 0 && count > 0) trackEvent('team_create', { method: nextTeamSource })
    nextTeamSource = 'manual'
  },
)

function deepClone(value) {
  try {
    return structuredClone(toRaw(value))
  } catch {
    // 若巢狀資料裡混入 Proxy，structuredClone 會失敗；資料皆來自 JSON，可安全退回 JSON 複製
    return JSON.parse(JSON.stringify(value))
  }
}

/** 深拷貝單一成員（含未序列化的招式／特性清單），供「復原」使用 */
function snapshotMember(member) {
  return deepClone(member)
}

export function useTeamStore() {
  function clearSlot(idx) {
    Object.assign(teamMembers[idx], emptyMember())
  }

  function pokemonDisplayName(p) {
    if (!p) return ''
    return localizedName(p) || p.apiName
  }

  async function refreshMemberData(allPokemon) {
    if (!allPokemon?.length) return
    const byApi = Object.fromEntries(allPokemon.map(p => [p.apiName, p]))
    for (const member of teamMembers) {
      if (!member.pokemon) continue
      const fresh = byApi[member.pokemon.apiName]
      if (fresh) Object.assign(member.pokemon, fresh)
    }
  }

  function restoreSlot(idx, snapshot) {
    Object.assign(teamMembers[idx], emptyMember(), deepClone(snapshot))
  }

  return {
    teamMembers,
    clearSlot,
    restoreSlot,
    snapshotMember,
    saveStatus,
    saveNow,
    pokemonDisplayName,
    emptyMember,
    refreshMemberData,
  }
}
