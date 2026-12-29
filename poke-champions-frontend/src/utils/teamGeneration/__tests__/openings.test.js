import { expect, it } from 'vitest'
import { resolvedProfile } from '../../duelAnalysis'
import { doubleOpening, singleOpening } from '../openings'
import { fixture, named } from './fixture'

const attack = (name = 'tackle', type = 'normal', power = 40) => ({ name, type, power, category: 'PHYSICAL' })
const status = name => ({ name, type: 'normal', category: 'STATUS' })
function profile(name, moves, speed = 80, types = ['normal'], ability = 'keen-eye', item = null) {
  const p = { apiName: name, types, speed, hp: 90, defense: 90, specialDefense: 90, attack: 110, specialAttack: 110 }
  return resolvedProfile({ pokemon: p, moves, ability: named(ability), heldItem: item && named(item) })
}
const single = { lead: [0], back: [1, 2] }
const doubles = { lead: [0, 1], back: [2, 3] }
const victim = profile('victim', [attack()], 90)
const reserves = [profile('backup', [attack()], 60), profile('last', [attack()], 55)]

it('requires a usable move and strict first strike for a KO, accounting for ties, priority and sash', () => {
  const mine = profile('user', [attack('fly', 'flying', 250), attack('close-combat', 'fighting', 120)], 90, ['fighting'], 'keen-eye', 'choice-band')
  const run = (speed, move = attack(), item) =>
    singleOpening([mine, ...reserves], single, profile('target', [move], speed, ['normal'], 'keen-eye', item))
  expect(run(60)).toMatchObject({ code: 'ko', move: named('close-combat') })
  expect(run(90)).toMatchObject({ code: 'pressure', order: 0 })
  expect(run(60, attack('quick-attack'))).toMatchObject({ code: 'pressure', order: -1 })
  expect(run(60, attack(), 'focus-sash').code).toBe('pressure')
})

it('checks only selected reserves against the same incoming move and gives an explicit unsafe result', () => {
  const foe = profile('fast', [attack('earthquake', 'ground', 125)], 120, ['ground'])
  const immune = profile('immune', [attack()], 85, ['flying'])
  const own = [profile('lead', [attack()], 60, ['fire']), ...reserves, immune]
  expect(singleOpening(own, single, foe).code).toBe('unsafe')
  const turn = singleOpening(own, { lead: [0], back: [1, 3] }, foe)
  expect(turn).toMatchObject({ code: 'switch', to: 3, move: named('earthquake'), max: 0 })
})

const fake = attack('fake-out')
const supporter = profile('cover', [fake, attack()], 120)
const control = key => [profile('control', [status(key), attack()], 85), supporter, ...reserves]
const foes = [victim, profile('other', [attack()], 105)]

it.each(['tailwind', 'trick-room'])('verifies %s on all rolls with a real beneficiary and valid cover', key => {
  const own = control(key)
  const line = doubleOpening(own, doubles, foes)
  expect(line.code).toBe(key)
  expect(line.gain.user).toBe('backup')
  expect(line.orders[1].move).toEqual(fake)
  expect(line.samples).toHaveLength(3)
  expect(line.orders.every((o, i) => [...own.slice(0, 2), ...foes][i].member.moves.includes(o.move))).toBe(true)
  expect(doubleOpening(own, { lead: [2, 1], back: [0, 3] }, foes).gain).toBeUndefined()
  expect(doubleOpening(own, doubles, [victim]).code).toBe('caution')
})

it.each([['inner-focus'], ['shield-dust'], ['armor-tail'], ['psychic-surge'], ['keen-eye', 'covert-cloak'],
  ['keen-eye', null, 'ghost']])('rejects ineffective Fake Out against %s / %s / %s', (ability, item, type = 'normal') => {
  const immune = ['a', 'b'].map(name => profile(name, [attack()], 100, [type], ability, item))
  const line = doubleOpening(control('tailwind'), doubles, immune)
  expect(line.gain).toBeUndefined()
  expect(line.orders?.slice(0, 2).some(o => o.move.name === 'fake-out')).not.toBe(true)
})

it('suppresses control with Taunt, a flinched setter, or no change in order', () => {
  const own = control('tailwind')
  const taunt = doubleOpening(own, doubles, [victim, profile('taunt', [status('taunt'), attack()])])
  expect(taunt.taunt).toBe(true)
  expect(taunt.gain).toBeUndefined()
  expect(doubleOpening(own, doubles, [profile('faster', [fake], 140), victim]).gain).toBeUndefined()
  const slow = ['a', 'b'].map(name => profile(name, [attack()], 25))
  expect(doubleOpening(own, doubles, slow).gain).toBeUndefined()
})

it('only uses Earthquake alongside immunity or a successful shield, falling back to single target', () => {
  const quake = attack('earthquake', 'ground', 100)
  const run = ally => doubleOpening([profile('user', [quake, attack()], 120), ally, ...reserves], doubles, foes)
  expect(run(profile('ally', [attack()])).code).toBe('direct')
  expect(run(profile('ally', [status('protect')])).code).toBe('spread')
  expect(run(profile('ally', [attack()], 80, ['flying'])).code).toBe('spread')
  const { team } = fixture()
  const own = team.map(m => resolvedProfile(m))
  expect(doubleOpening(own, { lead: [1, 2], back: [3, 4] }, foes).orders).toHaveLength(4)
})

it('does not count a spent Fake Out as an attack for the following turn', () => {
  const own = control('tailwind')
  own[1] = profile('cover', [fake], 70)
  const line = doubleOpening(own, doubles, foes)
  expect(line.gain).toMatchObject({ reserve: true, user: 'backup' })
})

it('does not use an unprotected spread move when there is no single-target fallback', () => {
  const own = [profile('user', [attack('earthquake', 'ground', 100)]), supporter, ...reserves]
  expect(doubleOpening(own, doubles, foes)).toMatchObject({ code: 'caution', friendly: true })
})
