import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { SUPPORTED_LOCALES } from '../src/utils/appLaunch.js'
import { ALL_TYPES, getAttackEffectiveness } from '../src/utils/teamStats.js'

export const messages = Object.fromEntries(SUPPORTED_LOCALES.map(locale => {
  const url = new URL(`../src/i18n/locales/${locale}.json`, import.meta.url)
  const { common, pokemon, pokemonDetail, typesPage, offlineApp } = JSON.parse(readFileSync(url, 'utf8'))
  delete typesPage.explainer
  return [locale, {
    common: { clear: common.clear }, pokemon: { types: pokemon.types },
    pokemonDetail: { matchup: pokemonDetail.matchup }, typesPage, offlineApp,
  }]
}))

// A data revision is independent of UI and application releases.
export function typeDataVersion(types, translations, effectiveness) {
  if (types.length !== 18 || new Set(types).size !== 18) throw new Error('Expected 18 unique types')
  const labels = SUPPORTED_LOCALES.map(locale => {
    const names = types.map(type => translations[locale].pokemon.types[type]?.trim())
    if (names.some(name => !name) || new Set(names).size !== types.length) {
      throw new Error(`Invalid type names for ${locale}`)
    }
    return names
  })
  const chart = types.flatMap(atk => types.map(def => effectiveness(atk, def)))
  if (chart.some(value => ![0, 0.5, 1, 2].includes(value))) throw new Error('Invalid type chart')
  return createHash('sha256').update(JSON.stringify([types, labels, chart])).digest('hex').slice(0, 8)
}

export const dataVersion = typeDataVersion(ALL_TYPES, messages, getAttackEffectiveness)
