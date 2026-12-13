/** 教學指南的文章清單（順序即建議閱讀順序）與索引頁的分組 */
export const GUIDE_GROUPS = [
  { id: 'start', icon: 'flag', slugs: ['vgc-basics', 'team-building', 'common-mistakes'] },
  { id: 'build', icon: 'tune', slugs: ['ev-training', 'damage-factors', 'damage-calc-usage', 'ko-chance', 'speed-tiers', 'speed-control-doubles'] },
  { id: 'battle', icon: 'swords', slugs: ['type-chart-basics', 'check-weaknesses', 'doubles-selection', 'tailwind-trick-room-counter'] },
  { id: 'analyze', icon: 'query_stats', slugs: ['team-analysis', 'meta-reading', 'showdown-export'] },
]

export const GUIDE_SLUGS = GUIDE_GROUPS.flatMap((g) => g.slugs)

/** 網址 slug → i18n key（guides.<key>） */
export function guideKey(slug) {
  return String(slug).replaceAll('-', '_')
}
