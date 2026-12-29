// Ship the baseline first. Unknown values leave the manual builder available.
const defaultAudience = import.meta.env?.DEV ? 'all' : 'off'
const enabled = (locale, flag) => flag === 'all' || (flag === 'ja' && locale === 'ja')

export function starterAvailable(id, disabled = import.meta.env?.VITE_DISABLED_STARTERS || '') {
  return !disabled.split(',').map(s => s.trim()).includes(id)
}
export function starterEnabled(locale, flag = import.meta.env?.VITE_STARTER_TEAMS || defaultAudience) {
  return enabled(locale, flag) && ['rain', 'tailwind', 'trick-room'].some(id => starterAvailable(id))
}
export function rainPreviewEnabled(locale, flag = import.meta.env?.VITE_STARTER_TEAMS || defaultAudience, disabled) {
  return enabled(locale, flag) && starterAvailable('rain', disabled)
}

export function generationEnabled(locale, flag = import.meta.env?.VITE_TEAM_GENERATION || defaultAudience) {
  return enabled(locale, flag)
}
