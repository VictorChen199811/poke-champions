import { newLocalId } from '../composables/useLocalTeams'

// Slots refer to the compact roster in this record, never the mutable builder.
export const statKeys = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
export const pickCount = format => format === 'doubles' ? 4 : 3
export const leadCount = format => format === 'doubles' ? 2 : 1

function label(item) {
  if (!item) return null
  if (typeof item === 'string') return { name: item }
  const { name, apiName, displayName, chineseName, japaneseName } = item
  return { name: name || apiName || item.moveName, displayName, chineseName, japaneseName }
}

function species(p) {
  return {
    ...label(p), apiName: p.apiName, nationalDexNumber: Number(p.nationalDexNumber),
    formId: p.formId, mega: Boolean(p.mega),
  }
}

function member(m) {
  return {
    pokemon: species(m.basePokemon || m.pokemon),
    nature: m.nature || 'serious',
    ability: label(m.ability),
    item: label(m.heldItem),
    moves: (m.moves || []).filter(Boolean).map(label),
    points: statKeys.map(key => Number(m.statPoints?.[key]) || 0),
  }
}

export function newBattle({ format, myTeam, opponentTeam, plan, title = '', season = '' }) {
  const slots = myTeam.flatMap((m, i) => m?.pokemon ? [i] : [])
  const recommendation = plan.picks.map(row => slots.indexOf(row.index))
  return {
    id: newLocalId('b'), revision: 0, playedAt: Date.now(), result: 'pending',
    format, title: title.slice(0, 60), season, note: '',
    team: slots.map(i => member(myTeam[i])),
    // Opponent builds are assumptions, not observed data.
    opponents: opponentTeam.filter(m => m?.pokemon).map(m => species(m.basePokemon || m.pokemon)),
    plan: plan.key, recommendation, picks: [...recommendation], seen: [],
  }
}

const identity = item => item?.name || item?.displayName || ''
// Renaming or moving a member does not change the build. Moves, points, etc. do.
export function teamKey(battle) {
  return JSON.stringify(battle.team.map(m => [
    m.pokemon.apiName, m.nature, m.points, identity(m.item), identity(m.ability),
    m.moves.map(identity).sort(),
  ]).sort((a, b) => a[0].localeCompare(b[0])))
}

export function followedPlan(battle) {
  const n = leadCount(battle.format)
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x))
  return same(battle.picks, battle.recommendation)
    && same(battle.picks.slice(0, n), battle.recommendation.slice(0, n))
}

function validSlots(slots, size, count, partial = false) {
  return Array.isArray(slots) && (partial ? slots.length <= count : slots.length === count)
    && new Set(slots).size === slots.length
    && slots.every(i => Number.isInteger(i) && i >= 0 && i < size)
}

const text = (s, max) => typeof s === 'string' && s.length <= max
const validLabel = item => item && typeof item === 'object' && !Array.isArray(item)
  && ['name', 'displayName', 'chineseName', 'japaneseName'].every(k => item[k] == null || text(item[k], 180))
const validSpecies = p => validLabel(p) && Number.isInteger(p.nationalDexNumber) && p.nationalDexNumber > 0
  && text(p.apiName, 100) && /^[a-z0-9_-]+$/i.test(p.apiName) && (p.formId == null || text(p.formId, 64))

export function validBattle(b) {
  if (!b || !['singles', 'doubles'].includes(b.format)) return false
  const n = pickCount(b.format)
  return text(b.id, 64) && !!b.id && Number.isSafeInteger(b.revision) && b.revision >= 0
    && Number.isFinite(b.playedAt) && b.playedAt > 0 && b.playedAt <= 253402300799999
    && ['win', 'loss', 'pending'].includes(b.result) && ['balanced', 'safe', 'aggressive'].includes(b.plan)
    && text(b.title, 60) && text(b.note, 1000) && text(b.season, 32)
    && Array.isArray(b.team) && b.team.length >= n && b.team.length <= 6
    && b.team.every(m => validSpecies(m?.pokemon) && text(m.nature, 40)
      && (!m.item || validLabel(m.item)) && (!m.ability || validLabel(m.ability))
      && Array.isArray(m.moves) && m.moves.length <= 4 && m.moves.every(validLabel)
      && Array.isArray(m.points) && m.points.length === 6 && m.points.every(Number.isFinite))
    && Array.isArray(b.opponents) && b.opponents.length > 0 && b.opponents.length <= 6
    && b.opponents.every(validSpecies)
    && validSlots(b.recommendation, b.team.length, n)
    && validSlots(b.picks, b.team.length, n)
    && validSlots(b.seen, b.opponents.length, n, true)
}

export function parseBattleBackup(raw) {
  const data = JSON.parse(raw)
  if (data?.app !== 'poke-champions-battles' || data.version !== 1 || !Array.isArray(data.records)
      || !data.records.every(b => validBattle(b) && b.revision > 0)) throw new Error('invalid')
  return data.records
}

export function winRate(wins, total) {
  return total ? Math.round(wins / total * 1000) / 10 + '%' : '—'
}

export function summarizeBattles(records) {
  const completed = records.filter(b => b.result !== 'pending').sort((a, b) => b.playedAt - a.playedAt)
  const members = new Map(), leads = new Map(), rivals = new Map()
  const teams = new Map(), plans = new Map(), seasons = new Map()
  let wins = 0, best = 0, streak = 0
  function tally(map, key, mons, won, played = true) {
    if (!map.has(key)) map.set(key, { key, mons, wins: 0, games: 0, eligible: 0 })
    const row = map.get(key)
    row.eligible++
    if (played) {
      row.games++
      if (won) row.wins++
    }
  }
  for (const b of completed) {
    const won = b.result === 'win'
    if (won) wins++
    streak = won ? streak + 1 : 0
    best = Math.max(best, streak)
    b.team.forEach(({ pokemon }, i) => tally(members, pokemon.apiName, [pokemon], won, b.picks.includes(i)))
    const front = b.picks.slice(0, leadCount(b.format)).map(i => b.team[i].pokemon)
    tally(leads, front.map(p => p.apiName).sort().join(','), front, won)
    for (const i of b.seen) {
      const rival = b.opponents[i]
      tally(rivals, rival.apiName, [rival], won)
    }
    tally(seasons, b.season, [], won)
    tally(teams, teamKey(b), b.team.map(m => m.pokemon), won)
    tally(plans, followedPlan(b) ? 'matched' : 'changed', [], won)
  }
  const byGames = map => [...map.values()].sort((a, b) => b.games - a.games || b.wins - a.wins)
  return {
    total: completed.length, wins, losses: completed.length - wins, best,
    recent: completed.slice(0, 10), pending: records.length - completed.length,
    members: byGames(members), leads: byGames(leads), rivals: byGames(rivals),
    teams: byGames(teams), plans: byGames(plans), seasons: [...seasons.values()],
  }
}
