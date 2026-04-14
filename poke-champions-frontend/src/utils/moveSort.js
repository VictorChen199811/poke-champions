import { localizedName } from './localizedName'

const TYPE_ORDER = [
  'normal', 'fire', 'water', 'electric', 'grass', 'ice',
  'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug',
  'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy',
]

function getMoveTypeName(m) {
  if (typeof m.type === 'object') return m.type?.name || ''
  return m.type || m.typeName || ''
}

function compareValues(a, b, dir) {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (a < b) return dir === 'asc' ? -1 : 1
  if (a > b) return dir === 'asc' ? 1 : -1
  return 0
}

export function sortMoves(moves, sortKey, sortDir = 'asc') {
  if (!moves?.length || !sortKey) return moves
  return [...moves].sort((a, b) => {
    let va, vb
    switch (sortKey) {
      case 'name':
        va = (localizedName(a) || a.name || '').toLowerCase()
        vb = (localizedName(b) || b.name || '').toLowerCase()
        break
      case 'type':
        va = TYPE_ORDER.indexOf(getMoveTypeName(a).toLowerCase())
        vb = TYPE_ORDER.indexOf(getMoveTypeName(b).toLowerCase())
        if (va === -1) va = 999
        if (vb === -1) vb = 999
        break
      case 'category': {
        const order = { PHYSICAL: 0, SPECIAL: 1, STATUS: 2 }
        va = order[(a.category || '').toUpperCase()] ?? 3
        vb = order[(b.category || '').toUpperCase()] ?? 3
        break
      }
      case 'power':
        va = a.power
        vb = b.power
        break
      case 'accuracy':
        va = a.accuracy
        vb = b.accuracy
        break
      case 'pp':
        va = a.pp
        vb = b.pp
        break
      default:
        return 0
    }
    return compareValues(va, vb, sortDir)
  })
}
