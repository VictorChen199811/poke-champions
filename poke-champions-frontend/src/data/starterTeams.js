import { STAT_KEYS } from '../utils/teamStats'

// Reviewed teaching adaptations, not tournament results. Points follow STAT_KEYS
// (HP / Atk / Def / SpA / SpD / Spe). The active ability is the Mega ability.
function set(apiName, item, ability, nature, points, moves, baseAbility) {
  return {
    pokemon: { apiName }, heldItem: { name: item }, ability: { name: ability }, nature,
    baseAbility: baseAbility ? { name: baseAbility } : null,
    statPoints: Object.fromEntries(STAT_KEYS.map((key, i) => [key, points[i]])),
    moves: moves.split(' ').map(name => ({ name })),
  }
}

const edition = {
  version: 1, format: 'doubles', rulesVersion: 'M-D', season: 'M9',
  reviewedAt: '2026-12-29', expiresAt: '2027-01-06T02:00:00Z',
  reviewUrl: 'https://crob.at/teams/champions/regulation-m-d',
  adapted: true, enabled: true,
}

// One original sparring roster with different expected leads for each lesson.
// Independent of the other samples: withdrawing one paste cannot break another.
const opponents = [
  set('garchomp', 'life-orb', 'rough-skin', 'jolly', [2,32,0,0,0,32], 'rock-slide dragon-claw stomping-tantrum protect'),
  set('sylveon', 'fairy-feather', 'pixilate', 'modest', [32,0,2,32,0,0], 'hyper-voice moonblast shadow-ball protect'),
  set('rotom-wash', 'sitrus-berry', 'levitate', 'modest', [32,0,2,32,0,0], 'hydro-pump thunderbolt will-o-wisp protect'),
  set('metagross', 'metal-coat', 'clear-body', 'adamant', [32,32,2,0,0,0], 'meteor-mash psychic-fangs bullet-punch protect'),
  set('corviknight', 'leftovers', 'mirror-armor', 'impish', [32,2,32,0,0,0], 'iron-head brave-bird tailwind roost'),
  set('incineroar', 'rocky-helmet', 'intimidate', 'careful', [32,2,0,0,32,0], 'fake-out flare-blitz darkest-lariat parting-shot'),
]
const picks = (a, b, c, d) => ({ lead: [a, b], back: [c, d] })
const practice = (...names) => ({ slots: structuredClone(opponents), picks: picks(...names) })
// T1 is a possible exchange, not a prediction. T2/3 are conditional lines
// assuming the indicated actors are still active. Text never drives validation.
const action = (actor, move, target) => ({ actor, move, target })

export const starterTeams = [
  {
    ...edition, id: 'rain', sourceUrl: 'https://pokepast.es/0047c3e847701f35',
    sourceDigest: '355054c3d93ac484c1525ee33c6c9417092914eff07110dd44df38e0dd107367',
    slots: [
      set('pelipper', 'damp-rock', 'drizzle', 'bold', [32,0,16,18,0,0], 'weather-ball hurricane wide-guard helping-hand'),
      set('basculegion-female', 'focus-sash', 'swift-swim', 'modest', [2,0,0,32,0,32], 'muddy-water shadow-ball ice-beam protect'),
      set('archaludon', 'leftovers', 'stamina', 'calm', [32,0,2,0,32,0], 'electro-shot dragon-pulse snarl protect'),
      set('raichu', 'raichunite-x', 'electric-surge', 'jolly', [2,32,0,0,0,32], 'volt-tackle volt-switch feint fake-out', 'lightning-rod'),
      set('golisopod', 'golisopite', 'tough-claws', 'adamant', [32,32,2,0,0,0], 'leech-life iron-head sucker-punch protect', 'emergency-exit'),
      set('sneasler', 'electric-seed', 'unburden', 'adamant', [4,32,0,0,0,30], 'poison-jab close-combat swords-dance protect'),
    ],
    basic: picks('pelipper', 'basculegion-female', 'archaludon', 'raichu'),
    alternative: picks('raichu', 'archaludon', 'pelipper', 'basculegion-female'),
    practice: practice('garchomp', 'sylveon', 'incineroar', 'rotom-wash'),
    opening: [action('garchomp', 'rock-slide', 'foes'), action('sylveon', 'hyper-voice', 'foes')],
    turns: [
      [action('pelipper', 'wide-guard', 'team'), action('basculegion-female', 'ice-beam', 'garchomp')],
      [action('pelipper', 'weather-ball', 'sylveon'), action('basculegion-female', 'muddy-water', 'foes')],
      [action('basculegion-female', 'protect', 'self')],
    ],
  },
  {
    ...edition, id: 'tailwind', sourceUrl: 'https://pokepast.es/0673ceb524a6bab6',
    sourceDigest: 'aa730904c7d28e25c659d147d5b00a73e050bba723e4c719ecd4a944e4b3dba0',
    slots: [
      set('whimsicott', 'focus-sash', 'prankster', 'timid', [2,0,0,32,0,32], 'protect encore moonblast tailwind'),
      set('charizard', 'charizardite-y', 'drought', 'modest', [2,0,0,32,0,32], 'weather-ball protect heat-wave solar-beam', 'blaze'),
      set('garchomp', 'life-orb', 'rough-skin', 'jolly', [2,32,0,0,0,32], 'rock-slide earthquake dragon-claw protect'),
      set('kingambit', 'chople-berry', 'defiant', 'adamant', [32,32,2,0,0,0], 'sucker-punch iron-head kowtow-cleave low-kick'),
      set('sneasler', 'white-herb', 'unburden', 'adamant', [2,32,0,0,0,32], 'close-combat dire-claw rock-tomb protect'),
      set('froslass', 'froslassite', 'snow-warning', 'timid', [2,0,0,32,0,32], 'blizzard aurora-veil shadow-ball protect', 'cursed-body'),
    ],
    basic: picks('whimsicott', 'charizard', 'garchomp', 'kingambit'),
    alternative: picks('garchomp', 'charizard', 'whimsicott', 'kingambit'),
    practice: practice('rotom-wash', 'metagross', 'garchomp', 'incineroar'),
    opening: [action('rotom-wash', 'thunderbolt', 'charizard'), action('metagross', 'meteor-mash', 'whimsicott')],
    turns: [
      [action('whimsicott', 'tailwind', 'team'), action('charizard', 'solar-beam', 'rotom-wash')],
      [action('charizard', 'heat-wave', 'foes')],
      [action('charizard', 'protect', 'self')],
    ],
  },
  {
    ...edition, id: 'trick-room', sourceUrl: 'https://pokepast.es/fac2881a93929130',
    sourceDigest: '6a67fd4d5a39b27a8f74e0cc533507f8d7bae60145f7fecc592b504d9fe43fec',
    slots: [
      set('indeedee-female', 'psychic-seed', 'psychic-surge', 'relaxed', [32,0,32,0,2,0], 'psychic healing-wish follow-me trick-room'),
      set('hatterene', 'life-orb', 'magic-bounce', 'quiet', [32,0,2,32,0,0], 'expanding-force dazzling-gleam trick-room protect'),
      set('camerupt', 'cameruptite', 'sheer-force', 'quiet', [32,0,2,32,0,0], 'heat-wave earth-power ancient-power protect', 'solid-rock'),
      set('kingambit', 'black-glasses', 'defiant', 'brave', [32,32,0,0,2,0], 'kowtow-cleave iron-head sucker-punch protect'),
      set('farigiraf', 'sitrus-berry', 'armor-tail', 'quiet', [32,0,16,0,18,0], 'expanding-force thunderbolt trick-room protect'),
      set('incineroar', 'white-herb', 'intimidate', 'brave', [32,32,0,0,2,0], 'flare-blitz throat-chop close-combat fake-out'),
    ],
    basic: picks('indeedee-female', 'hatterene', 'camerupt', 'kingambit'),
    alternative: picks('incineroar', 'farigiraf', 'camerupt', 'hatterene'),
    practice: practice('rotom-wash', 'corviknight', 'metagross', 'sylveon'),
    opening: [action('rotom-wash', 'thunderbolt', 'hatterene'), action('corviknight', 'iron-head', 'hatterene')],
    turns: [
      [action('indeedee-female', 'follow-me', 'self'), action('hatterene', 'trick-room', 'field')],
      [action('hatterene', 'expanding-force', 'foes')],
      [action('hatterene', 'protect', 'self')],
    ],
  },
]
