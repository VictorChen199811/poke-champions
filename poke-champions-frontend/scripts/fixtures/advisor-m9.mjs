import assert from 'node:assert/strict'
import data from './advisor-m9.json' with { type: 'json' }

export { data }

// Tokens are species:itemRank:abilityRank. Rates in the fixture are per mille.
function member(data, mode, token, preview, estimateOpponentSpread) {
  const [id, item = 1, abilityIndex = 1] = token.split(':')
  const raw = data[mode][id]
  const heldItem = preview && raw.items[0][1] < 300 ? null : raw.items[preview ? 0 : item - 1][0]
  const [apiName, ability] = raw.forms[heldItem] || [id, raw.abilities[preview ? 0 : abilityIndex - 1]]
  const pokemon = { ...data.pokemon[apiName], apiName }
  const moves = raw.moves.map(([name, rate]) => {
    const [type, category, power] = data.moves[name]
    return { name, type, category, power, rate: rate / 1000 }
  })
  if (preview) return { pokemon, heldItem, ability, moves,
    basePokemon: { ...data.pokemon[id], apiName: id }, baseAbility: raw.abilities[0],
    itemRates: raw.items.map(([slug, rate]) => ({ slug, rate: rate / 1000 })) }
  const locked = heldItem.startsWith('choice-') || heldItem === 'assault-vest'
  const four = moves.filter(m => !locked || m.category !== 'STATUS' || m.name === 'trick').slice(0, 4)
  // The damage audit needs one attack even for all-status top fours.
  // Keep the full preview order, replacing only the last evaluation slot.
  if (four.every(m => m.category === 'STATUS')) {
    const attack = moves.find(m => m.category !== 'STATUS')
    assert.ok(attack, id)
    four[3] = attack
  }
  assert.equal(four.length, 4)
  return { pokemon, heldItem, ability, moves: four, ...estimateOpponentSpread(pokemon, four) }
}

export function buildTeam(mode, name, estimateOpponentSpread, sample = data) {
  const line = sample.teams[mode][name]
  const tokens = line.split(' ')
  const members = tokens.map(t => member(sample, mode, t, false, estimateOpponentSpread))
  assert.equal(new Set(members.map(m => m.heldItem)).size, 6)
  assert.equal(new Set(members.map(m => m.pokemon.nationalDexNumber)).size, 6)
  return { members, preview: tokens.map(t => member(sample, mode, t, true)) }
}
