/**
 * 雙打的全體技（同時攻擊多個目標的攻擊招式），命中 2 個以上目標時傷害 ×0.75。
 * 後端招式資料沒有攻擊範圍欄位，這份清單取自 Smogon 傷害計算機（@smogon/calc）的冠軍賽招式資料
 * （target 為 allAdjacent / allAdjacentFoes 的攻擊招式）。
 * 重新產生：node scripts/compare-damage-calc.mjs --print-spread-moves
 */
export const SPREAD_MOVES = new Set([
  'air-cutter',
  'blizzard',
  'boomburst',
  'breaking-swipe',
  'brutal-swing',
  'bulldoze',
  'burning-jealousy',
  'clanging-scales',
  'dazzling-gleam',
  'discharge',
  'earthquake',
  'electroweb',
  'eruption',
  'explosion',
  'heat-wave',
  'hyper-voice',
  'icy-wind',
  'lava-plume',
  'make-it-rain',
  'matcha-gotcha',
  'misty-explosion',
  'mortal-spin',
  'muddy-water',
  'overdrive',
  'parabolic-charge',
  'petal-blizzard',
  'rock-slide',
  'self-destruct',
  'sludge-wave',
  'snarl',
  'sparkling-aria',
  'struggle-bug',
  'surf',
  'water-spout',
])
