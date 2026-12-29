/** 教學指南的文章清單（順序即建議閱讀順序）與索引頁的分組 */
export const GUIDE_GROUPS = [
  { id: 'start', icon: 'flag', slugs: ['vgc-basics', 'team-building', 'common-mistakes'] },
  { id: 'build', icon: 'tune', slugs: ['ev-training', 'damage-factors', 'damage-calc-usage', 'ko-chance', 'speed-tiers', 'speed-control-doubles'] },
  { id: 'battle', icon: 'swords', slugs: ['type-chart-basics', 'check-weaknesses', 'doubles-selection', 'rain-selection', 'tailwind-trick-room-counter'] },
  { id: 'analyze', icon: 'query_stats', slugs: ['team-analysis', 'rillaboom-partners', 'meta-reading', 'showdown-export'] },
]

export const GUIDE_SLUGS = GUIDE_GROUPS.flatMap((g) => g.slugs)

/** 網址 slug → i18n key（guides.<key>） */
export function guideKey(slug) {
  return String(slug).replaceAll('-', '_')
}

// Only fixed tool codes are reported. Never forward query strings or team data.
const guideTools = new Map([
  ['/team-builder?starter=rain', 'rain_preview'], ['/team-builder?add=rillaboom', 'rillaboom_core'],
  ['/team-builder', 'builder'], ['/team-overview', 'overview'], ['/battle-advisor', 'advisor'],
  ['/damage-calc', 'damage'], ['/speed-compare', 'speed'], ['/speed-tiers', 'tiers'],
  ['/types', 'types'], ['/pokemon', 'pokedex'], ['/meta', 'meta'], ['/meta-trends', 'trends'],
  ['/tournaments', 'tournaments'],
])

export const GUIDE_TOOLS = [...guideTools.values(), 'pokemon_detail']
export function guideTool(path) {
  return /^\/pokemon\/[a-z0-9-]+$/.test(path) ? 'pokemon_detail' : guideTools.get(path)
}

export function guideRelated(rows, allowRain) {
  return rows.filter(row => allowRain || row.path !== '/team-builder?starter=rain')
}
