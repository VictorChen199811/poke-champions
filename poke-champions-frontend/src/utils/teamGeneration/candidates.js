import { estimateOpponentSpread, WEATHER_SETTERS } from '../battleMatchup'
import { attackType, defenseMultipliers, isMegaPokemon } from '../battleRules'
import { checkTeam, speciesKey } from '../teamCheckup'
import { MAX_PER, STAT_KEYS, TOTAL_EV } from '../teamStats'
import { NATURE_DEFS } from '../../constants/pokemonNatures'
import { FIELD_MOVES, benefits, identifyRoles } from './roles'
import { mergeCore } from './request'
import { hasStats, knownTypes } from './snapshot'
import { asFighter, effectiveForm } from './validation'

const compare = (a, b) => a.name.localeCompare(b.name, 'en')
const preferred = ['sitrus-berry', 'leftovers', 'focus-sash', 'life-orb', 'lum-berry',
  'expert-belt', 'rocky-helmet', 'mental-herb', 'air-balloon', 'safety-goggles']
const support = ['protect', 'fake-out', 'follow-me', 'rage-powder', 'tailwind', 'icy-wind',
  'will-o-wisp', 'taunt', 'roost', 'recover', 'swords-dance', 'calm-mind']
// Avoid recommending recharge, charge or self-KO moves solely on raw power.
const situational = new Set(['hyper-beam', 'giga-impact', 'blast-burn', 'hydro-cannon', 'frenzy-plant',
  'explosion', 'self-destruct', 'misty-explosion', 'solar-beam', 'solar-blade', 'focus-punch', 'dream-eater'])
const restricted = ['choice-scarf', 'choice-band', 'choice-specs', 'assault-vest']

function itemOptions(snapshot) {
  const stones = []
  const normal = []
  for (const item of snapshot.items.values()) {
    if (item.category === 'MEGA_STONE') stones.push(item)
    else normal.push(item)
  }
  stones.sort(compare)
  normal.sort(compare)
  const common = preferred.map(name => snapshot.items.get(name)).filter(Boolean)
  return { stones, normal: common.length >= 6 ? common : normal }
}

function chooseMoves(learnable, pokemon, tactic, seeds, origins) {
  const byName = new Map(learnable.map(m => [m.name, m]))
  const moves = new Map()
  const add = (m, source = 'rule') => {
    if (!m || moves.has(m.name)) return
    moves.set(m.name, m)
    origins.set(m.name, source)
  }
  if (tactic !== 'auto') add(learnable.find(m => FIELD_MOVES[m.name] === tactic))
  for (const { build, source } of seeds) {
    for (const move of build.moves || []) add(byName.get(move?.name), source)
    if (moves.size >= 4) break
  }
  // Prefer reliable STAB, strong attacking stats, then distinct coverage.
  const types = knownTypes(pokemon)
  const power = m => (situational.has(m.name) ? 0.2 : 1) * Math.min(m.power, 120) * (m.accuracy || 100) *
    (types.includes(attackType(m)) ? 1.5 : 1) * (m.category === 'PHYSICAL' ? pokemon.attack : pokemon.specialAttack)
  const attacks = learnable.filter(m => attackType(m) && m.power > 0)
    .sort((a, b) => power(b) - power(a) || compare(a, b))
  add(attacks[0])
  add(support.map(name => byName.get(name)).find(m => m && !moves.has(m.name)))
  for (const m of attacks) {
    if (![...moves.values()].some(prev => attackType(prev) === attackType(m))) add(m)
    if (moves.size >= 4) break
  }
  // Extra legal choices allow mergeCore to skip moves already pinned in a slot.
  for (const m of [...attacks, ...learnable.slice().sort(compare)]) {
    if (moves.size >= 8) break
    add(m)
  }
  return [...moves.values()]
}

// A local hypothetical set for an explicitly selected, unranked opponent.
// No item is assumed and no private list is sent to a usage endpoint.
export function estimateRival(snapshot, name) {
  const pokemon = snapshot.roster.get(name)
  const ability = snapshot.abilities[name]?.slice().sort(compare)[0]
  if (!pokemon || !ability || !snapshot.moves[name]?.length) return null
  const moves = chooseMoves(snapshot.moves[name], pokemon, 'auto', [], new Map()).slice(0, 4)
  return { pokemon, ability, moves, ...estimateOpponentSpread(pokemon, moves), source: 'learnset' }
}

function selectSpread(pokemon, moves, seed, tactic) {
  const values = STAT_KEYS.map(k => seed?.statPoints?.[k])
  if (Object.hasOwn(NATURE_DEFS, seed?.nature) && values.every(n => Number.isInteger(n) && n >= 0 && n <= MAX_PER)
    && values.reduce((a, b) => a + b, 0) === TOTAL_EV) return seed
  const spread = estimateOpponentSpread(pokemon, moves)
  if (tactic === 'trick-room' && pokemon.speed <= 85) {
    spread.nature = spread.attackKey === 'attack' ? 'brave' : 'quiet'
    Object.assign(spread.statPoints, { speed: 0, hp: 32, defense: 2 })
  }
  return spread
}

function makeVariants(pokemon, slot, env, addSetter = false) {
  const { request, snapshot, items, seeds } = env
  const core = request.slots[slot]
  const locks = request.locks[slot]
  const name = pokemon.apiName
  const learnable = snapshot.moves[name] || []
  const abilities = snapshot.abilities[name]?.slice().sort(compare) || []
  if (learnable.length < 4 || !abilities.length || !hasStats(pokemon) || !knownTypes(pokemon).length) return []
  const stones = snapshot.megaByDex.has(Number(pokemon.nationalDexNumber)) ? items.stones : []
  const stonePairs = stones.map(item => ({
    item, display: effectiveForm(pokemon, item, snapshot),
  })).filter(pair => pair.display && isMegaPokemon(pair.display) && snapshot.abilities[pair.display.apiName]?.length)
  const examples = seeds.get(name) || []
  const base = { display: pokemon, item: null }
  const forms = locks?.heldItem
    ? [stonePairs.find(p => p.item.name === core.heldItem?.name) || base]
    : [base, ...stonePairs].sort((a, b) => (snapshot.usage.get(b.display.apiName) || 0) - (snapshot.usage.get(a.display.apiName) || 0))
  const variants = []
  for (const { display, item } of forms) {
    const mega = isMegaPokemon(display)
    if (mega && request.megaSlots === 0) continue
    const pool = snapshot.abilities[display.apiName]?.slice().sort(compare) || []
    const hints = [
      ...examples.map(build => ({ build, source: 'public' })),
      ...[snapshot.builds[display.apiName], snapshot.builds[name]].filter(Boolean)
        .map(build => ({ build, source: 'meta' })),
    ]
    const setter = pool.find(a => WEATHER_SETTERS[a.name] === request.tactic)
    const abilityHint = !setter && hints.find(h => pool.some(a => a.name === h.build.ability?.name))
    const ability = setter || pool.find(a => a.name === abilityHint?.build.ability?.name) || pool[0]
    const origins = new Map()
    const moves = chooseMoves(learnable, display, addSetter ? request.tactic : 'auto', hints, origins)
    const build = { pokemon, ability, moves, heldItem: item, baseAbility: mega ? abilities[0] : null }
    // mergeCore needs all four usable moves, including when the preferred set
    // overlaps with an explicitly locked move.
    if (core) {
      const locked = new Set(core.moves.filter((m, i) => m && locks.moves[i]).map(m => m.name))
      build.moves = moves.filter(m => !locked.has(m.name))
    }
    const selected = mergeCore(request, slot, build)
    const actualMoves = selected.moves.map(m => learnable.find(entry => entry.name === m?.name))
    if (!actualMoves.every(Boolean)) continue
    const spread = selectSpread(display, actualMoves, examples[0], request.tactic)
    const merged = mergeCore(request, slot, { ...build, nature: spread.nature, statPoints: spread.statPoints })
    const active = pool.find(a => a.name === merged.ability?.name)
    if (!active || (mega && !abilities.some(a => a.name === merged.baseAbility?.name))) continue
    const types = knownTypes(display)
    const status = actualMoves.some(m => m.category === 'STATUS')
    const options = locks?.heldItem || mega ? [snapshot.items.get(merged.heldItem?.name)] :
      [...hints.map(h => snapshot.items.get(h.build.heldItem?.name)), ...items.normal]
        .filter(i => i && i.category !== 'MEGA_STONE' && !(status && restricted.includes(i.name)))
    const choices = [...new Map(options.filter(Boolean).map(i => [i.name, i])).values()]
    if (!choices.length) continue
    const member = { ...merged, pokemon, display, types, moves: actualMoves, ability: active, heldItem: choices[0] }
    // Track the actual path through the builder. A coincidental match with
    // a public set does not make a rule-generated value an observed one.
    const spreadSource = spread === examples[0] ? 'public' : 'estimate'
    const sources = {
      ability: locks?.ability ? 'draft' : abilityHint?.source || 'rule',
      baseAbility: merged.baseAbility ? (locks?.baseAbility ? 'draft' : 'rule') : null,
      nature: locks?.nature ? 'draft' : spreadSource,
      moves: actualMoves.map((m, i) => locks?.moves[i] ? 'draft' : origins.get(m.name)),
      statPoints: Object.fromEntries(STAT_KEYS.map(k => [k, locks?.statPoints[k] ? 'draft'
        : spread.statPoints[k] === merged.statPoints[k] ? spreadSource : 'rule'])),
    }
    const itemSources = new Map(choices.map(i => [i.name, locks?.heldItem ? 'draft' : mega ? 'rule'
      : hints.find(h => h.build.heldItem?.name === i.name)?.source || 'rule']))
    const tags = identifyRoles(member)
    const defense = defenseMultipliers(types, active)
    variants.push({
      key: speciesKey(pokemon), id: display.apiName + (addSetter ? '/setter' : ''), mega, member, choices, sources, itemSources, tags, defense,
      attacks: new Set(actualMoves.map(attackType).filter(Boolean)),
      usage: snapshot.usage.get(display.apiName) || 0, example: examples.length > 0,
      setter: tags.fields.includes(request.tactic),
      // Speed-dependent benefits can change when the item matcher swaps a scarf.
      receiver: request.tactic !== 'auto' && benefits(request.tactic, asFighter({ ...member,
        heldItem: choices.find(i => i.name !== 'choice-scarf') || choices[0] })),
    })
  }
  // Keep one base build and one Mega alternative if available.
  return [variants.find(v => !v.mega), variants.find(v => v.mega)].filter(Boolean)
}

export function prepareCandidates(request, snapshot) {
  const seeds = new Map()
  const fixed = new Set(request.slots.filter(Boolean).map(m => m.pokemon.apiName))
  const references = [...snapshot.seeds].sort((a, b) =>
    b.species.filter(n => fixed.has(n)).length - a.species.filter(n => fixed.has(n)).length ||
    JSON.stringify(a.slots).localeCompare(JSON.stringify(b.slots), 'en'))
  for (const row of references) for (const m of row.slots) {
    const id = m.pokemon.apiName
    if (!seeds.has(id)) seeds.set(id, [])
    seeds.get(id).push(m)
  }
  const env = { request, snapshot, seeds, items: itemOptions(snapshot) }
  const excluded = new Set(request.excluded.map(id => {
    const p = id.startsWith('api:') && snapshot.roster.get(id.slice(4))
    return p ? speciesKey(p) : id
  }))
  const cores = []
  const holes = []
  const locked = []
  request.slots.forEach((m, slot) => {
    if (!m) return holes.push(slot)
    const pokemon = snapshot.roster.get(m.pokemon.apiName)
    excluded.add(speciesKey(pokemon))
    const variants = makeVariants(pokemon, slot, env)
    cores.push({ slot, variants })
    if (variants.length) locked.push(variants[0].member)
  })
  const risks = checkTeam(locked, snapshot).defense.filter(d => d.weak && !d.safe)
  const groups = []
  for (const pokemon of snapshot.roster.values()) {
    if (isMegaPokemon(pokemon) || excluded.has(speciesKey(pokemon))) continue
    const variants = makeVariants(pokemon, holes[0], env)
    if (!variants.length) continue
    const rank = v => v.usage * 5 + Number(v.example) * 2 +
      risks.filter(r => v.defense[r.type] < 1).length + Math.min(1, pokemon.baseStatTotal / 700 || 0)
    groups.push({ id: pokemon.apiName, variants, rank: Math.max(...variants.map(rank)) })
  }
  groups.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id, 'en'))
  // Keep the regular build. Only propose extra manual setters if natural
  // abilities and observed moves leave few options. Never replace a pinned move.
  if (request.tactic !== 'auto') {
    let needed = 6 - groups.filter(g => g.variants.some(v => v.setter)).length
    for (const entry of [...cores, ...groups]) {
      if (!entry.variants.length || entry.variants.some(v => v.setter)) continue
      if (entry.slot == null && needed <= 0) break
      const { pokemon } = entry.variants[0].member
      if (!snapshot.moves[pokemon.apiName]?.some(m => FIELD_MOVES[m.name] === request.tactic)) continue
      const alternatives = makeVariants(pokemon, entry.slot ?? holes[0], env, true)
      const setter = alternatives.find(v => v.setter)
      if (!setter) continue
      if (entry.variants.length < 2) entry.variants.push(setter)
      else entry.variants = entry.variants.map(v => v.mega === setter.mega ? setter : v)
      needed--
    }
  }
  // Reserve room for less popular enablers before filling by overall rank.
  const reserved = new Set()
  function reserve(test, limit) {
    for (const g of groups) if (g.variants.some(test)) {
      reserved.add(g)
      if (--limit === 0) break
    }
  }
  if (request.tactic !== 'auto') {
    reserve(v => v.setter, 6)
    reserve(v => v.receiver, 6)
  }
  if (request.megaSlots) reserve(v => v.mega, 5)
  reserve(v => v.example, 6)
  reserve(v => v.tags.roles.includes(request.format === 'doubles' ? 'cover' : 'pivot'), 3)
  return { cores, holes, groups: [...new Set([...reserved, ...groups])] }
}
