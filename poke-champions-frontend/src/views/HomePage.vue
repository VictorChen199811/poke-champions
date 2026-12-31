<script setup>
import BattleModeSwitch from '../components/ui/BattleModeSwitch.vue'
import '@fontsource/barlow-condensed/latin-900-italic.css'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import CollapsibleCard from '../components/ui/CollapsibleCard.vue'
import HomeDashboard from '../components/HomeDashboard.vue'
import { useLocalePath } from '../composables/useLocalePath'
import { useBattlePreference } from '../composables/useBattlePreference'
import { starterEnabled } from '../utils/teamFeatureFlags'
import { useTeamStore } from '../composables/useTeamStore'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { useAppInstall } from '../composables/useAppInstall'
import { vInstallView } from '../utils/installView'

const { standalone, installed, prompting, install } = useAppInstall()
const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const { mode, setMode } = useBattlePreference()
const { teamMembers } = useTeamStore()
const teamCount = computed(() => teamMembers.filter(member => member?.pokemon).length)
const hasTeam = computed(() => teamCount.value > 0)
const startPractice = computed(() => !hasTeam.value && starterEnabled(locale.value))
const shortcuts = [
  { path: '/pokemon', key: 'pokedex', icon: 'menu_book' },
  { path: '/damage-calc', key: 'damageCalc', icon: 'calculate' },
  { path: '/speed-compare', key: 'speedCompare', icon: 'speed' },
  { path: '/meta', key: 'vgcMeta', icon: 'leaderboard' },
]
const groups = [
  { title: 'research', links: [
    { path: '/types', key: 'nav.types', icon: 'shield' },
    { path: '/speed-tiers', key: 'nav.speedTiers', icon: 'stacked_bar_chart' },
    { path: '/meta-trends', key: 'nav.metaTrends', icon: 'monitoring' },
  ] },
  { title: 'plan', links: [
    { path: '/teams', key: 'nav.teams', icon: 'explore' },
    { path: '/team-overview', key: 'teamBuilder.viewOverview', icon: 'summarize' },
    { path: '/guide', key: 'footer.guide', icon: 'school' },
  ] },
  { title: 'competition', links: [
    { path: '/tournaments', key: 'nav.tournaments', icon: 'emoji_events' },
    { path: '/news', key: 'nav.news', icon: 'feed' },
  ] },
]
</script>

<template>
  <div class="home">
    <section class="arena">
      <div class="container arena-inner">
        <div class="art" aria-hidden="true">
          <div class="sash"></div>
          <div class="ball"></div>
          <div class="streaks"></div>
          <img v-for="dex in [6, 94, 448]" :key="dex" :class="'dex-' + dex" alt=""
            :src="getPokemonImageUrl({ nationalDexNumber: dex })" fetchpriority="high"
            @error="$event.target.hidden = true" />
        </div>
        <div class="intro">
          <p class="tag">{{ t('home.arena.tag') }}</p>
          <h1 translate="no">Poké <span>Champions</span></h1>
        </div>
        <p v-if="standalone && hasTeam" class="summary draft">
          <span class="slots" aria-hidden="true">
            <span v-for="(member, index) in teamMembers" :key="index" :class="{ filled: member.pokemon }"></span>
          </span>
          {{ t('install.draft', { count: teamCount }) }}
        </p>
        <p v-else class="summary">{{ t('home.arena.summary') }}</p>
        <div class="actions">
          <router-link class="primary" :to="{ path: localePath('/team-builder'), query: startPractice ? { starter: '1' } : {} }">
            <span class="material-symbols-rounded" translate="no" aria-hidden="true">groups</span>
            {{ t(hasTeam ? 'home.dashboard.team.continue' : startPractice ? 'starter.start' : 'home.dashboard.team.start') }}
          </router-link>
          <router-link :to="localePath('/battle-advisor')">
            <span class="material-symbols-rounded" translate="no" aria-hidden="true">swords</span>
            {{ t('nav.battleAdvisor') }}
          </router-link>
          <button v-if="!installed" v-install-view="'home'" type="button" class="install" aria-haspopup="dialog" :disabled="prompting" @click="install('home')">
            <img src="/icon-192.png?v=2" width="24" height="24" alt="" />
            {{ t('install.action') }}
          </button>
        </div>
        <router-link v-if="standalone && !hasTeam" class="recover"
          :to="{ path: localePath('/team-builder'), query: { restore: 'showdown' } }">
          <span class="material-symbols-rounded" translate="no" aria-hidden="true">upload</span>
          {{ t('install.recover') }}
        </router-link>
      </div>
    </section>

    <section class="container tools">
      <div class="heading">
        <h2>{{ t('home.arena.tools') }}</h2>
        <div class="format">
          <span>{{ t('home.arena.format') }}</span>
          <BattleModeSwitch :model-value="mode"
            :aria-label="t('home.arena.format')" @update:model-value="setMode" />
        </div>
      </div>
      <nav class="shortcuts" :aria-label="t('home.arena.tools')">
        <router-link v-for="item in shortcuts" :key="item.key" :to="localePath(item.path)" :class="item.key">
          <span class="symbol material-symbols-rounded" translate="no" aria-hidden="true">{{ item.icon }}</span>
          <span>{{ t('home.feature.' + item.key + '.title') }}</span>
          <span class="material-symbols-rounded chevron" translate="no" aria-hidden="true">chevron_right</span>
        </router-link>
      </nav>
      <router-link class="log-link" :to="localePath('/battle-log')">
        <span class="material-symbols-rounded" translate="no" aria-hidden="true">sports_score</span>
        <strong>{{ t('nav.battleLog') }}</strong>
        <span>{{ t('log.analysis') }}</span>
        <span class="material-symbols-rounded chevron" translate="no" aria-hidden="true">chevron_right</span>
      </router-link>
    </section>

    <div class="container heading"><h2>{{ t('home.arena.intel') }}</h2></div>
    <HomeDashboard />

    <section class="container explore">
      <div class="heading"><h2>{{ t('home.arena.explore') }}</h2></div>
      <div class="groups">
        <section v-for="group in groups" :key="group.title">
          <h3>{{ t('home.arena.' + group.title) }}</h3>
          <router-link v-for="link in group.links" :key="link.path" :to="localePath(link.path)">
            <span class="material-symbols-rounded" translate="no" aria-hidden="true">{{ link.icon }}</span>
            {{ t(link.key) }}
            <span class="material-symbols-rounded chevron" translate="no" aria-hidden="true">chevron_right</span>
          </router-link>
        </section>
      </div>
      <CollapsibleCard :title="t('home.introTitle')">
        <p>{{ t('home.introBody1') }}</p>
        <p>{{ t('home.introBody2') }}</p>
      </CollapsibleCard>
      <p class="disclaimer">{{ t('home.unofficialNote') }}</p>
    </section>
  </div>
</template>

<style scoped>
.home {
  --arena: #11172f;
  --ink: #f6f8ff;
  --red: #ff534d;
  --track: #eb343c;
  --gold: #ffc942;
  --panel: #1c203b;
  --shadow: #090d23;
}
[data-theme="light"] .home {
  --arena: #f9faff;
  --ink: #141b37;
  --red: #cf2433;
  --track: #e9313b;
  --panel: #fff;
  --shadow: #cfd5e5;
}
.arena {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  background: var(--arena);
  border-bottom: 1px solid var(--border-light);
}
.arena::before { z-index: -2; pointer-events: none; }
.arena::before, .sash::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(currentColor 1px, transparent 1.5px) 0 0 / 8px 8px;
  opacity: .13;
  mask-image: linear-gradient(110deg, black, transparent 28%, black 78%);
}
.arena-inner {
  position: relative;
  padding-block: clamp(40px, 4vw, 60px);
}
.tag, .heading h2 {
  display: flex;
  align-items: center;
  gap: 12px;
  font-weight: 900;
  color: var(--ink);
}
.tag { font-size: var(--fs-sm); letter-spacing: .065em; }
.tag::before, .heading h2::before {
  content: '';
  width: 20px;
  height: 1em;
  transform: skew(-19deg);
  margin-left: 3px;
  background: linear-gradient(90deg, var(--track) 0 43%, transparent 43% 55%, var(--track) 55% 80%, transparent 80% 90%, var(--track) 90%);
}
h1 {
  color: var(--ink);
  font: italic 900 clamp(75px, 8.4vw, 106px)/.86 'Barlow Condensed', Impact, sans-serif;
  text-transform: uppercase;
  letter-spacing: -.025em;
  margin: 24px 0 22px;
  width: fit-content;
  transform: rotate(-3deg);
  transform-origin: bottom left;
}
h1 span { display: block; color: var(--red); }
.summary { max-width: 43%; color: var(--text-secondary); font-size: var(--fs-md); font-weight: 500; }
.draft, .recover { display: flex; align-items: center; gap: 10px; }
.slots { display: inline-flex; gap: 3px; transform: skew(-12deg); }
.slots span { width: 10px; height: 16px; background: var(--border-light); border: 1px solid var(--text-secondary); }
.slots .filled { background: var(--red); border-color: var(--red); }
.recover {
  width: fit-content; min-height: 44px; margin-top: 10px;
  color: var(--ink); font-size: var(--fs-sm); font-weight: 600;
  text-decoration: underline; text-underline-offset: 3px;
}
.recover span { font-size: 20px; }
.actions { display: grid; grid-template-columns: auto auto; width: fit-content; gap: 14px; margin: 24px 0 0 5px; }
.actions a, .actions .install {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  min-height: 52px;
  padding: 0 28px;
  color: var(--ink);
  background: var(--panel);
  font-size: var(--fs-md);
  font-weight: 800;
  border: 2px solid var(--ink);
  border-radius: 9px;
  transform: skew(-9deg);
  box-shadow: 0 4px var(--shadow);
  transition: translate .16s;
}
.actions .primary { background: #cf2734; border-color: #cf2734; color: white; }
.actions .install {
  grid-column: 1 / -1;
  min-height: 44px;
  background: var(--gold);
  border-color: var(--gold);
  color: #11172f;
}
.install img { transform: skew(9deg); border-radius: 6px; }
.install:hover { filter: brightness(1.08); }
.actions .material-symbols-rounded { font-size: 23px; font-variation-settings: 'FILL' 1; }
.art {
  position: absolute;
  z-index: -1;
  inset: 0 0 0 44%;
  pointer-events: none;
}
.sash {
  position: absolute;
  inset: 0 -100vw 0 20%;
  transform: skew(-19deg);
  background: linear-gradient(125deg, var(--track), #a51031 520px);
  box-shadow: -8px 0 var(--arena), -17px 0 var(--track), -22px 0 var(--arena), -25px 0 var(--track);
}
.sash::before { color: #370b26; opacity: .36; mask-image: none; }
.ball {
  position: absolute;
  width: 79%;
  aspect-ratio: 1;
  left: 16%;
  top: 49%;
  transform: translateY(-50%) rotate(-21deg);
  border: 5px solid white;
  outline: 2px solid white;
  outline-offset: 12px;
  border-radius: 50%;
  background: radial-gradient(circle, transparent 16%, white 16% 21%, transparent 21%),
    linear-gradient(transparent 45%, white 45% 55%, transparent 55%);
  opacity: .22;
}
.streaks {
  position: absolute;
  inset: 0 -24% 0 -6%;
  background: var(--gold);
  clip-path: polygon(0 79%, 12% 72%, 10% 76%, 50% 63%, 12% 81%, 16% 76%,
    0 79%, 90% 12%, 75% 22%, 76% 17%, 57% 29%, 80% 14%, 79% 19%, 90% 12%);
}
.art img {
  position: absolute;
  height: auto;
  aspect-ratio: 1;
  object-fit: contain;
  filter: drop-shadow(2px 2px 0 #fff) drop-shadow(-2px -2px 0 #fff) drop-shadow(0 10px 0 #13183255);
}
.dex-6 { width: 62%; left: 14%; top: -3%; transform: rotate(-8deg); }
.dex-94 { width: 45%; left: 52%; bottom: -4%; transform: rotate(10deg); }
.dex-448 { width: 46%; left: 1%; bottom: -8%; transform: scaleX(-1) rotate(-6deg); }
.log-link {
  display: flex; align-items: center; gap: 10px; margin-top: 12px; padding: 12px 16px;
  background: linear-gradient(110deg, var(--accent-soft), transparent 64%), var(--panel);
  border: 1px solid var(--border-light); border-left: 4px solid var(--track);
  border-radius: var(--radius-sm); color: var(--text-secondary); font-size: var(--fs-sm);
}
.log-link strong { color: var(--text-primary); }
.log-link:hover { border-color: var(--track); }
.log-link .material-symbols-rounded:first-child { color: var(--accent-text); }
@media (max-width: 420px) {
  .log-link { padding-inline: 10px; gap: 6px; font-size: var(--fs-xs); }
}
.heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 16px;
}
.heading h2 { font-size: var(--fs-xl); }
.heading h2::before { width: 14px; }
.tools, .explore { margin-block: 32px; }
.format { display: flex; align-items: center; gap: 10px; color: var(--text-secondary); font-size: var(--fs-sm); }
.format :deep(.segment.active) { color: var(--panel); background: var(--ink); }
.shortcuts, .groups { display: grid; gap: 16px; }
.shortcuts { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.shortcuts a, .groups a {
  display: flex;
  gap: 14px;
  align-items: center;
  font-size: var(--fs-lg);
  font-weight: 800;
}
.shortcuts a {
  position: relative;
  isolation: isolate;
  padding: 22px 18px;
  overflow: hidden;
  border: 1px solid var(--border-light);
  border-bottom: 3px solid var(--tone);
  border-radius: var(--radius-md);
  background: var(--panel);
  transition: translate .16s;
}
.shortcuts a::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(110deg, color-mix(in srgb, var(--tone) 17%, transparent) 29%, transparent 29.3%),
    repeating-linear-gradient(110deg, transparent 0 5px, color-mix(in srgb, var(--tone) 9%, transparent) 5px 7px) right / 23% 100% no-repeat;
}
.pokedex { --tone: var(--accent-text); }
.damageCalc { --tone: var(--violet); }
.speedCompare { --tone: var(--info); }
.vgcMeta { --tone: var(--warning); }
.symbol { font-size: 36px; color: var(--tone); font-variation-settings: 'FILL' 1; }
.chevron { margin-left: auto; color: var(--text-secondary); font-size: 19px; }
.groups { grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 28px; }
.groups section { padding: 16px 20px; background: var(--bg-card); border-radius: var(--radius-md); }
.groups h3 { margin-bottom: 8px; font-size: var(--fs-md); }
.groups a { min-height: 46px; font-size: var(--fs-sm); color: var(--text-secondary); font-weight: 600; border-top: 1px solid var(--border); }
.groups a:hover { color: var(--accent-text); }
.disclaimer { margin-top: 18px; font-size: var(--fs-xs); color: var(--text-muted); }
@media (hover: hover) {
  .actions a:hover, .shortcuts a:hover { translate: 0 -3px; }
  .shortcuts a:hover { border-color: var(--tone); }
}
@media (max-width: 980px) {
  .shortcuts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .art { inset: 0 -5% 0 46%; }
  .dex-6 { top: 6%; width: 72%; }
  .actions a { padding-inline: 18px; }
}
@media (max-width: 768px) {
  .container, .home :deep(.dashboard) { padding-inline: 16px; }
  .arena-inner { padding-block: 28px 24px; }
  .art { inset: 0 -4% 0 48%; }
  .tag { font-size: var(--fs-xs); gap: 6px; }
  h1 { font-size: 10vw; }
  .summary { max-width: 46%; font-size: var(--fs-sm); }
  .actions a { font-size: var(--fs-sm); min-height: 46px; gap: 6px; }
  .heading h2 { font-size: var(--fs-lg); gap: 8px; }
  .heading { margin-bottom: 12px; }
  .tools, .explore { margin-block: 20px 26px; }
  .shortcuts, .groups { gap: 10px; }
  .shortcuts a { padding: 15px 12px; font-size: var(--fs-md); gap: 10px; }
  .symbol { font-size: 28px; }
  .groups { grid-template-columns: 1fr; }
  .format { gap: 6px; font-size: var(--fs-xs); }
  .format :deep(.segment) { min-height: 44px; padding: 0 10px; }
}
@media (min-width: 601px) and (max-width: 760px) {
  .actions { gap: 8px; }
  .actions a { padding-inline: 10px; }
  .actions .material-symbols-rounded { display: none; }
}
@media (max-width: 600px) {
  .arena-inner { padding-top: 0; }
  .intro { height: clamp(166px, 44vw, 242px); display: flex; flex-direction: column; justify-content: center; }
  .intro .tag { font-size: clamp(10px, 2.6vw, 13px); max-width: 49%; letter-spacing: 0; }
  .tag::before { width: 11px; flex-shrink: 0; }
  h1 { margin: 12px 0 0; font-size: 10.2vw; }
  .art { inset: 0 -2% auto 46%; height: clamp(166px, 44vw, 242px); overflow: hidden; }
  .sash { left: 26%; }
  .ball { width: 84%; }
  .dex-6 { top: -2%; width: 78%; left: 10%; }
  .dex-94 { width: 49%; left: 46%; bottom: -4%; }
  .dex-448 { width: 55%; left: 0; bottom: -7%; }
  .summary { margin-top: 12px; max-width: none; }
  .actions { margin: 16px 3px 0; gap: 10px; width: auto; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .actions a { padding-inline: 5px; }
  .actions .material-symbols-rounded { font-size: 19px; }
  .format > span { display: none; }
  .format:lang(zh) > span { display: inline; }
  .actions a { text-align: center; line-height: 1.3; }
  .shortcuts a { font-size: var(--fs-sm); padding: 14px 10px; gap: 8px; }
  .shortcuts .chevron { display: none; }
  .symbol { font-size: 25px; }
}
@media (max-width: 380px) {
  .actions .material-symbols-rounded, .format:lang(zh) > span { display: none; }
  .format :deep(.segment) { padding-inline: 8px; font-size: var(--fs-xs); }
  .shortcuts a { gap: 6px; line-height: 1.4; }
}
</style>
