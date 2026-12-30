<script setup>
// 個人戰績：總勝敗、依對戰方式與先後攻的勝率、各寶可夢的成績、最近的對戰。放在「我的 PLAKORO」。
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from './ui/PkButton.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { account } from '../game/account/auth.js'
import { records, clearRecords } from '../game/account/record.js'
import { summarize, winRate } from '../game/account/recordData.js'

const { t, locale } = useI18n()
const { pokemonLabel, pokemonImage } = usePlakoroText()

const RECENT = 10
const LEVEL_KEY = { easy: 'plakoro.levelEasy', normal: 'plakoro.levelNormal', hard: 'plakoro.levelHard' }
const POKEMON_SHOWN = 8
const stats = computed(() => summarize(records.value))
const recent = computed(() => records.value.slice(0, RECENT))
const showAllPokemon = ref(false)
const pokemonRows = computed(() => (showAllPokemon.value ? stats.value.byPokemon : stats.value.byPokemon.slice(0, POKEMON_SHOWN)))

const pct = (tally) => `${Math.round(winRate(tally) * 100)}%`
const wl = (tally) => t('account.record.wl', { w: tally.wins, l: tally.games - tally.wins })
const groups = computed(() => [
  { key: 'easy', label: `${t('account.record.cpu')}${t('site.detailSep')}${t('plakoro.levelEasy')}`, tally: stats.value.byMode.easy },
  { key: 'normal', label: `${t('account.record.cpu')}${t('site.detailSep')}${t('plakoro.levelNormal')}`, tally: stats.value.byMode.normal },
  { key: 'hard', label: `${t('account.record.cpu')}${t('site.detailSep')}${t('plakoro.levelHard')}`, tally: stats.value.byMode.hard },
  { key: 'pvp', label: t('site.nav.pvp'), tally: stats.value.byMode.pvp },
  { key: 'first', label: t('account.record.first'), tally: stats.value.byOrder.first },
  { key: 'second', label: t('account.record.second'), tally: stats.value.byOrder.second },
].filter((g) => g.tally.games))

const streakText = computed(() => {
  const s = stats.value.streak
  if (Math.abs(s) < 2) return ''
  return t(s > 0 ? 'account.record.winStreak' : 'account.record.loseStreak', { n: Math.abs(s) })
})

const dateFmt = computed(() => new Intl.DateTimeFormat(locale.value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))
const modeLabel = (r) => (r.mode === 'pvp'
  ? (r.foeName ? t('account.record.vsFriend', { who: r.foeName }) : t('site.nav.pvp'))
  : `${t('account.record.cpu')}${t('site.detailSep')}${t(LEVEL_KEY[r.level] ?? LEVEL_KEY.normal)}`)

const clearing = ref(false)
const failed = ref(false)
async function clear() {
  failed.value = false
  try {
    await clearRecords()
    clearing.value = false
  } catch {
    failed.value = true
  }
}
</script>

<template>
  <section class="rec" aria-labelledby="me-record">
    <div class="rec__head">
      <h2 id="me-record" class="rec__h2">{{ t('account.record.title') }}</h2>
      <template v-if="records.length">
        <span v-if="clearing" class="rec__actions">
          <span class="rec__hint">{{ t('account.record.clearAsk') }}</span>
          <PkButton size="sm" @click="clear">{{ t('account.record.clear') }}</PkButton>
          <PkButton size="sm" variant="ghost" @click="clearing = false">{{ t('account.cancel') }}</PkButton>
        </span>
        <PkButton v-else size="sm" variant="ghost" @click="clearing = true">{{ t('account.record.clear') }}</PkButton>
      </template>
    </div>
    <p v-if="failed" class="rec__error" role="alert">{{ t('account.saveFailed') }}</p>
    <p v-if="!account.user" class="rec__hint">{{ t('account.record.localHint') }}</p>

    <template v-if="!records.length">
      <p class="rec__hint">{{ t('account.record.empty') }}</p>
      <p class="rec__links">
        <RouterLink :to="{ name: 'battle', params: { locale } }">{{ t('home.cta.battle') }} →</RouterLink>
        <RouterLink :to="{ name: 'pvp', params: { locale } }">{{ t('home.cta.pvp') }} →</RouterLink>
      </p>
    </template>

    <template v-else>
      <p class="rec__big">
        {{ t('account.record.summary', { n: stats.total.games, w: stats.total.wins, l: stats.total.games - stats.total.wins }) }}
        <span>{{ t('account.record.rate', { p: pct(stats.total) }) }}<template v-if="streakText"> · {{ streakText }}</template></span>
      </p>

      <ul class="rec__groups">
        <li v-for="g in groups" :key="g.key" class="rec__group">
          <span class="rec__group-name">{{ g.label }}</span>
          <span class="rec__group-n">{{ wl(g.tally) }} · {{ pct(g.tally) }}</span>
          <span class="rec__bar" aria-hidden="true"><span :style="{ width: pct(g.tally) }" /></span>
        </li>
      </ul>

      <h3 class="rec__h3">{{ t('account.record.byPokemon') }}</h3>
      <table class="rec__table">
        <thead>
          <tr>
            <th scope="col">{{ t('account.record.pokemon') }}</th>
            <th scope="col">{{ t('account.record.games') }}</th>
            <th scope="col">{{ t('account.record.wlShort') }}</th>
            <th scope="col">{{ t('account.record.rateShort') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in pokemonRows" :key="p.id">
            <th scope="row">
              <RouterLink class="rec__mon" :to="{ name: 'pokemon-moves', params: { locale, pokemon: p.id } }">
                <img :src="pokemonImage(p.id)" alt="" width="28" height="28">{{ pokemonLabel(p.id) }}
              </RouterLink>
            </th>
            <td>{{ p.games }}</td>
            <td>{{ wl(p) }}</td>
            <td>{{ pct(p) }}</td>
          </tr>
        </tbody>
      </table>
      <PkButton v-if="stats.byPokemon.length > POKEMON_SHOWN" size="sm" variant="ghost" @click="showAllPokemon = !showAllPokemon">
        {{ showAllPokemon ? t('account.record.showLess') : t('account.record.showAll', { n: stats.byPokemon.length }) }}
      </PkButton>

      <h3 class="rec__h3">{{ t('account.record.recent') }}</h3>
      <ol class="rec__recent">
        <li v-for="r in recent" :key="r.id" class="rec__game">
          <span class="rec__result" :class="r.win ? 'rec__result--win' : 'rec__result--lose'">{{ r.win ? t('account.record.win') : t('account.record.lose') }}</span>
          <span class="rec__match">
            <img :src="pokemonImage(r.me)" alt="" width="24" height="24">{{ pokemonLabel(r.me) }}
            <span class="rec__vs">vs</span>
            <img :src="pokemonImage(r.foe)" alt="" width="24" height="24">{{ pokemonLabel(r.foe) }}
          </span>
          <span class="rec__meta">{{ modeLabel(r) }} · {{ r.first ? t('account.record.first') : t('account.record.second') }}<template v-if="r.turns"> · {{ t('account.record.turns', { n: r.turns }) }}</template> · {{ dateFmt.format(r.at) }}</span>
        </li>
      </ol>
      <p v-if="records.length > RECENT" class="rec__hint">{{ t('account.record.kept', { n: records.length }) }}</p>
    </template>
  </section>
</template>

<style scoped>
.rec { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.rec__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.rec__h2 { font-size: var(--fs-lg); }
.rec__h3 { margin-top: 6px; font-size: var(--fs-base); }
.rec__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.rec__hint { font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); }
.rec__error { font-weight: 700; color: var(--warning); }
.rec__links { display: flex; flex-wrap: wrap; gap: 6px 18px; }
.rec__links a { font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.rec__links a:hover { text-decoration: underline; }
.rec__big { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 10px; width: 100%; font-size: var(--fs-lg); font-weight: 800; font-variant-numeric: tabular-nums; }
.rec__big span { font-size: var(--fs-md); color: var(--text-secondary); }
.rec__groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; width: 100%; list-style: none; }
.rec__group { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.rec__group-name { font-size: var(--fs-md); font-weight: 700; }
.rec__group-n { font-size: var(--fs-sm); color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.rec__bar { grid-column: 1 / -1; display: block; height: 6px; overflow: hidden; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 999px; }
.rec__bar span { display: block; height: 100%; background: var(--accent-strong); border-radius: 999px; }
.rec__table { width: 100%; border-collapse: collapse; font-size: var(--fs-md); font-variant-numeric: tabular-nums; }
.rec__table th, .rec__table td { padding: 6px 8px; text-align: right; border-bottom: 1px solid var(--border); }
.rec__table th:first-child { text-align: left; }
.rec__table thead th { font-size: var(--fs-sm); color: var(--text-muted); }
.rec__mon { display: inline-flex; align-items: center; gap: 8px; color: var(--text-primary); font-weight: 700; text-decoration: none; }
.rec__mon:hover { text-decoration: underline; }
.rec__mon img, .rec__match img { flex: none; object-fit: contain; background: #fff; border-radius: 6px; }
.rec__recent { display: flex; flex-direction: column; gap: 6px; width: 100%; list-style: none; }
.rec__game { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; align-items: center; padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.rec__result { grid-row: span 2; min-width: 2.6em; padding: 4px 6px; font-size: var(--fs-sm); font-weight: 800; text-align: center; border-radius: 6px; }
.rec__result--win { color: #0b2b16; background: var(--success); }
.rec__result--lose { color: var(--text-secondary); background: var(--bg-elevated); border: 1px solid var(--border-light); }
.rec__match { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; font-weight: 700; }
.rec__vs { font-size: var(--fs-sm); color: var(--text-muted); }
.rec__meta { font-size: var(--fs-sm); color: var(--text-muted); }
</style>
