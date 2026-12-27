<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalePath } from '../composables/useLocalePath'
import { battleApi, battleError } from '../api/battleApi'
import { useAuth } from '../composables/useAuth'
import { createBattleSync } from '../utils/battleSync'
import { listBattles, deleteBattle, restoreBattles } from '../utils/battleDatabase'
import { summarizeBattles, winRate, teamKey, leadCount, followedPlan, parseBattleBackup } from '../utils/battleLog'
import { toAdvisorQuery } from '../utils/opponentInput'
import { downloadJson } from '../utils/localBackup'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { useRoute } from 'vue-router'
import ReplayLibrary from '../components/ReplayLibrary.vue'
import BattleEditor from '../components/BattleEditor.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import BasePager from '../components/ui/BasePager.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import SegmentedControl from '../components/ui/SegmentedControl.vue'

const { t, locale } = useI18n()
const { localePath } = useLocalePath()
const props = defineProps({ uid: { type: String, required: true } })
const { user, signInWithGoogle } = useAuth()
const account = computed(() => user.value?.email || user.value?.displayName || props.uid)
const cloud = props.uid ? createBattleSync(battleApi(props.uid)) : null
const signingIn = ref(false)
const syncedAt = ref('')
const candidates = shallowRef([])
const localCount = ref(0)
const importing = shallowRef(null)
const importError = ref('')
const selectedIds = ref(new Set())
const selectedImports = computed(() => importing.value?.items.filter(b => selectedIds.value.has(b.id)) || [])
function selectImports(all) {
  selectedIds.value = new Set(all ? importing.value.items.map(b => b.id) : [])
}
const route = useRoute()
const tactics = computed(()=>route.query.view==='tactics')
const library = ref(null)
const linked = shallowRef(new Set())
function indexReplays(list) {
  linked.value=new Set(list.map(r=>r.battleId).filter(Boolean))
}
const syncing = computed(()=>busy.value || (tactics.value && library.value?.syncing))
const syncTime = computed(()=>tactics.value ? library.value?.synced : syncedAt.value)
const syncError = computed(()=>tactics.value ? library.value?.syncError : loadError.value)
const records = shallowRef([])
const busy = ref(false)
const loadError = ref('')
const notice = ref('')
const editing = ref(null)
const deleting = ref(null)
const deleteError = ref('')
const upload = ref(null)
const format = ref('')
const season = ref('')
const team = ref('')
const tab = ref('history')
const page = ref(0)
const history = ref(null)
const pendingOnly = ref(false)
async function changePage(next) {
  page.value = next
  await nextTick()
  history.value?.scrollIntoView({ block: 'start' })
}
const pageSize = 10
const name = p => localizedName(p) || p.apiName
const stamp = time => new Date(time).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
const modeLabel = f => t(f === 'singles' ? 'vgcMetaPage.modeSingle' : 'vgcMetaPage.modeDouble')
const seasons = computed(() => [...new Set(records.value.map(b => b.season).filter(Boolean))])
const versions = computed(() => {
  const index = new Map()
  for (const b of [...records.value].reverse()) {
    const key = teamKey(b)
    const previous = index.get(key)
    index.set(key, {
      number: previous?.number || index.size + 1,
      title: b.title || previous?.title || b.team.slice(0, 2).map(m => name(m.pokemon)).join(' / '),
    })
  }
  return index
})
const teamName = key => {
  const v = versions.value.get(key)
  return v ? '#' + v.number + ' ' + v.title : ''
}
const filtered = computed(() => records.value.filter(b => (!format.value || format.value === b.format)
  && (!season.value || season.value === b.season) && (!team.value || team.value === teamKey(b))))
const stats = computed(() => summarizeBattles(filtered.value))
const recentWins = computed(() => stats.value.recent.filter(b => b.result === 'win').length)
const tabs = computed(() => ['history', 'analysis'].map(value => ({ value, label: t('log.' + value) })))
const panels = [['members', 'leads'], ['teams', 'plans', 'rivals', 'seasons']]
const expanded = ref({})
const rowLimit = 6
const historyRows = computed(() => pendingOnly.value ? filtered.value.filter(b => b.result === 'pending') : filtered.value)
const totalPages = computed(() => Math.ceil(historyRows.value.length / pageSize))
const visible = computed(() => historyRows.value.slice(page.value * pageSize, (page.value + 1) * pageSize))
const hasFilters = computed(() => format.value || season.value || team.value)
const resetFilters = () => { format.value = season.value = team.value = '' }
watch(() => stats.value.pending, n => {
  if (!n) pendingOnly.value = false
})
watch([format, season, team, tab, pendingOnly], () => {
  page.value = 0
  expanded.value = {}
})

async function reload(background = false) {
  library.value?.reload()
  if (busy.value) return
  busy.value = true
  try {
    const next = cloud ? await cloud.pull() : await listBattles()
    if (next) {
      records.value = next
      if (!seasons.value.includes(season.value)) season.value = ''
      if (!versions.value.has(team.value)) team.value = ''
      page.value = Math.min(page.value, Math.max(0, totalPages.value - 1))
    }
    if (cloud) {
      syncedAt.value = new Date().toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })
      if (background === true && !next) {
        loadError.value = ''
        return
      }
      // Unavailable IndexedDB should never prevent access to the account.
      try {
        const local = await listBattles()
        candidates.value = cloud.missing(local)
        localCount.value = local.length
      } catch {
        candidates.value = []
        localCount.value = null
      }
    }
    loadError.value = ''
  } catch (e) {
    loadError.value = t(battleError(e, props.uid))
  } finally {
    busy.value = false
  }
}

function refresh() {
  if (!document.hidden && !editing.value && !deleting.value && !importing.value) reload()
}
let timer
onMounted(() => {
  reload()
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', refresh)
  if (cloud) {
    timer = setInterval(() => {
      if (!document.hidden && !editing.value && !deleting.value && !importing.value) reload(true)
    }, 30000)
    window.addEventListener('online', refresh)
  }
})
onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('focus', refresh)
  window.removeEventListener('online', refresh)
  document.removeEventListener('visibilitychange', refresh)
})

async function login() {
  signingIn.value = true
  try {
    await signInWithGoogle()
  } catch {
    notice.value = t('log.loginError')
  } finally {
    signingIn.value = false
  }
}

async function saved() {
  editing.value = null
  notice.value = t('log.updated')
  await reload()
}
async function remove() {
  if (busy.value) return
  busy.value = true
  try {
    await (cloud ? cloud.remove(deleting.value) : deleteBattle(deleting.value))
    deleting.value = null
    notice.value = t('log.removed')
  } catch (e) {
    deleteError.value = t(battleError(e, props.uid))
  } finally {
    busy.value = false
  }
  await reload()
}
function backup() {
  downloadJson({ app: 'poke-champions-battles', version: 1, records: records.value },
    'battles-' + new Date().toISOString().slice(0, 10) + '.json')
}
function askImport(items, fromBackup) {
  importError.value = ''
  notice.value = ''
  importing.value = { items, fromBackup }
  selectImports(true)
}
async function importToCloud() {
  if (busy.value || !importing.value) return
  const items = selectedImports.value
  const { fromBackup } = importing.value
  if (!items.length) return
  busy.value = true
  try {
    const added = await cloud.merge(items, fromBackup)
    notice.value = t('log.imported', { n: added, skipped: items.length - added })
    importing.value = null
  } catch (e) {
    importError.value = t(battleError(e, props.uid)) + ' ' + t('log.importRetry')
  } finally {
    busy.value = false
  }
  await reload()
}
async function restore(event) {
  const file = event.target.files[0]
  if (!file) return
  event.target.value = ''
  busy.value = true
  try {
    const incoming = parseBattleBackup(await file.text())
    if (cloud) {
      askImport(incoming, true)
      return
    }
    const n = await restoreBattles(incoming)
    notice.value = t('log.restored', { n })
  } catch (e) {
    notice.value = t(e instanceof SyntaxError || e.message === 'invalid' ? 'log.invalid' : 'log.storageError')
  } finally {
    busy.value = false
  }
  await reload()
}
function matchup(b) {
  return { path: localePath('/battle-advisor'), query: toAdvisorQuery({ format: b.format, opponents: b.opponents }) }
}
</script>

<template>
  <div class="container log">
    <header class="log-head">
      <h1>{{ t('nav.battleLog') }}</h1>
      <BaseButton class="new-battle" variant="primary" icon="add" :to="localePath('/battle-advisor')">{{ t('log.new') }}</BaseButton>
    </header>
    <nav class="sections" :aria-label="t('nav.battleLog')">
      <router-link :to="localePath('/battle-log')" :class="{selected:!tactics}">{{ t('replay.matches') }}</router-link>
      <router-link :to="{path:localePath('/battle-log'),query:{view:'tactics'}}" :class="{selected:tactics}">{{ t('replay.library') }}</router-link>
    </nav>
    <section class="storage" :class="{ connected: cloud, failed: syncError }" :aria-label="t('log.storage')">
      <div class="identity">
        <span class="material-symbols-rounded" translate="no" aria-hidden="true">{{ cloud ? (syncError ? 'cloud_off' : 'cloud_done') : 'devices' }}</span>
        <div>
          <strong>{{ t(tactics ? (cloud?'replay.account':'replay.device') : (cloud?'log.cloud':'log.device')) }}</strong>
          <span v-if="cloud" class="account">{{ account }}</span>
          <p v-if="tactics" class="sub">{{ t(cloud?'replay.cloud':'replay.guest') }}</p>
          <p v-else-if="cloud" class="sub">{{ t('log.cloudHint') }}</p>
          <p v-else class="sub">{{ t('log.local') }} {{ t('log.loginHint') }}</p>
        </div>
      </div>
      <div v-if="cloud" class="sync-actions">
        <small v-if="syncTime && !syncError">{{ t('log.lastSync', { time: syncTime }) }}</small>
        <BaseButton icon="sync" :disabled="syncing" @click="reload">{{ t(syncing ? 'log.syncing' : 'log.sync') }}</BaseButton>
      </div>
      <BaseButton v-else icon="login" :disabled="signingIn" @click="login">{{ t('log.login') }}</BaseButton>
      <div v-if="!tactics && cloud && !loadError && syncedAt && localCount !== 0" class="transfer">
        <p v-if="localCount === null">{{ t('log.localError') }}</p>
        <template v-else-if="candidates.length">
          <p>{{ t('log.available', { n: candidates.length }) }}</p>
          <BaseButton variant="primary" icon="cloud_upload" :disabled="busy"
            @click="askImport(candidates, false)">{{ t('log.import') }}</BaseButton>
        </template>
        <p v-else>{{ t('log.nothingNew') }}</p>
      </div>
    </section>
    <ConfirmDialog :open="!!importing" :busy="busy" :error="importError"
      :title="t(importing?.fromBackup ? 'log.restoreCloud' : 'log.import')"
      :message="t('log.destination', { account, n: selectedImports.length })"
      :confirm-disabled="!selectedImports.length" :confirm-label="t('log.confirmImport')" @cancel="importing = null" @confirm="importToCloud">
      <p>{{ t(importing?.fromBackup ? 'log.restoreNotice' : 'log.importNotice') }}</p>
      <template v-if="importing?.items.length">
        <label class="choose-all">
          <input type="checkbox" :disabled="busy" :checked="selectedImports.length === importing.items.length"
            :indeterminate="!!selectedImports.length && selectedImports.length < importing.items.length"
            @change="selectImports($event.target.checked)" />
          {{ t('log.selectAll') }} · {{ selectedImports.length }}/{{ importing.items.length }}
        </label>
        <div class="import-list">
          <label v-for="(b, i) in importing.items" :key="i">
            <input v-model="selectedIds" type="checkbox" :value="b.id" :disabled="busy" />
            <span>{{ b.title || b.team.slice(0, 2).map(m => name(m.pokemon)).join(' / ') }}
              <small>{{ stamp(b.playedAt) }} · {{ modeLabel(b.format) }} · {{ t('log.' + b.result) }}</small>
            </span>
          </label>
        </div>
      </template>
    </ConfirmDialog>
    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
    <ReplayLibrary ref="library" :visible="tactics" :uid="uid" :records="records"
      :filter="typeof route.query.battle==='string'?route.query.battle:''" @index="indexReplays" />
    <template v-if="!tactics">
    <section v-if="loadError" role="alert" class="empty">
      <p>{{ loadError }}</p>
      <BaseButton v-if="!cloud" @click="reload">{{ t('log.retry') }}</BaseButton>
    </section>
    <p v-if="!loadError && busy && !records.length" role="status">{{ t('common.loading') }}</p>
    <template v-else-if="!loadError || records.length">
      <div v-if="records.length" class="filters">
        <select v-model="format" :aria-label="t('vgcMetaPage.battleModeLabel')">
          <option value="">{{ t('log.allFormats') }}</option>
          <option v-for="f in ['singles', 'doubles']" :key="f" :value="f">{{ modeLabel(f) }}</option>
        </select>
        <select v-model="season" :aria-label="t('log.season')">
          <option value="">{{ t('log.allSeasons') }}</option>
          <option v-for="s in seasons" :key="s" :value="s">{{ s }}</option>
        </select>
        <select v-model="team" class="version" :aria-label="t('log.teams')">
          <option value="">{{ t('log.allTeams') }}</option>
          <option v-for="[key] in versions" :key="key" :value="key">{{ teamName(key) }}</option>
        </select>
        <button v-if="hasFilters" type="button" class="link" @click="resetFilters">{{ t('common.clear') }}</button>
      </div>

      <section class="scoreboard" :aria-label="t('log.analysis')" aria-live="polite">
        <div class="score">
          <div class="dial" :style="{ '--score': stats.total ? stats.wins / stats.total * 360 + 'deg' : '0deg' }">
            <div><strong>{{ winRate(stats.wins, stats.total) }}</strong>{{ t('log.rate') }}</div>
          </div>
          <dl>
            <div v-for="key in ['total', 'wins', 'losses', 'best']" :key="key" :class="key">
              <dt>{{ t('log.' + key) }}</dt><dd>{{ stats[key] }}</dd>
            </div>
          </dl>
        </div>
        <div class="recent">
          <h2>{{ t('log.recent') }}
            <span>{{ winRate(recentWins, stats.recent.length) }}</span>
          </h2>
          <div class="strip">
            <span v-for="n in 10" :key="n" :class="stats.recent[n-1]?.result">
              <template v-if="stats.recent[n-1]">{{ stats.recent[n-1].result === 'win' ? 'W' : 'L' }}</template>
              <template v-else>·</template>
            </span>
          </div>
          <p>{{ t('log.recentNote', { n: stats.pending }) }}</p>
        </div>
      </section>

      <div v-if="!records.length" class="empty">
        <h2>{{ t('log.empty') }}</h2>
        <p>{{ t('log.guide') }}</p>
        <BaseButton variant="primary" icon="swords" :to="localePath('/battle-advisor')">{{ t('nav.battleAdvisor') }}</BaseButton>
      </div>
      <div v-else-if="!filtered.length" class="empty">
        <p>{{ t('common.noResults') }}</p>
        <BaseButton @click="resetFilters">{{ t('log.reset') }}</BaseButton>
      </div>
      <template v-else>
        <SegmentedControl v-model="tab" :options="tabs" :aria-label="t('nav.battleLog')" stretch />
        <section v-if="tab === 'history'" ref="history" class="history">
          <label v-if="stats.pending" class="pending-only">
            <input v-model="pendingOnly" type="checkbox" />
            {{ t('log.pendingOnly', { n: stats.pending }) }}
          </label>
          <article v-for="b in visible" :key="b.id" class="match" :class="b.result">
            <div class="match-info">
              <strong class="result">{{ t('log.' + b.result) }}</strong>
              <time :datetime="new Date(b.playedAt).toISOString()">{{ stamp(b.playedAt) }}</time>
              <span>{{ modeLabel(b.format) }}</span>
              <span v-if="b.season">{{ b.season }}</span>
            </div>
            <div class="lineups">
              <div>
                <strong>#{{ versions.get(teamKey(b)).number }} {{ b.title || versions.get(teamKey(b)).title }}</strong>
                <div class="sprites">
                  <img v-for="(i, pos) in b.picks" :key="i" :src="getPokemonImageUrl(b.team[i].pokemon)"
                    :class="{ front: pos < leadCount(b.format) }" :alt="name(b.team[i].pokemon)" :title="name(b.team[i].pokemon)" loading="lazy" />
                </div>
              </div>
              <b class="versus" translate="no">VS</b>
              <div>
                <strong>{{ t(b.seen.length ? 'log.seen' : 'log.preview') }}</strong>
                <div class="sprites">
                  <img v-for="(p, pos) in (b.seen.length ? b.seen.map(i => b.opponents[i]) : b.opponents)" :key="pos"
                    :src="getPokemonImageUrl(p)" :alt="name(p)" :title="name(p)" loading="lazy"
                    :class="{ front: b.seen.length && pos < leadCount(b.format) }" />
                </div>
              </div>
            </div>
            <div class="match-foot">
              <span>{{ t('battleAdvisor.plans.' + b.plan) }} · {{ t(followedPlan(b) ? 'log.matched' : 'log.changed') }}</span>
              <div class="buttons">
                <BaseButton :variant="b.result === 'pending' ? 'primary' : 'secondary'" :disabled="busy" @click="editing = b">
                  {{ t(b.result === 'pending' ? 'log.finish' : 'log.edit') }}
                </BaseButton>
                <BaseButton v-if="linked.has(b.id)" class="linked" icon="play_arrow"
                  :to="{path:localePath('/battle-log'),query:{view:'tactics',battle:b.id}}">{{ t('replay.watch') }}</BaseButton>
                <BaseButton :to="matchup(b)">{{ t('log.rematch') }}</BaseButton>
                <button type="button" class="delete" :disabled="busy" :aria-label="t('log.delete')" @click="deleting = b; deleteError = ''">
                  <span class="material-symbols-rounded" aria-hidden="true" translate="no">delete</span>
                </button>
              </div>
            </div>
            <p v-if="b.note" class="memo">{{ b.note }}</p>
          </article>
          <BasePager :page="page" :total-pages="totalPages" @change="changePage" />
        </section>

        <div v-else-if="!stats.total" class="empty">{{ t('log.noResults') }}</div>
        <section v-else class="analysis">
          <div v-for="column in panels" :key="column[0]" class="column">
            <article v-for="key in column" :key="key">
              <h2>{{ t('log.' + key) }}</h2>
              <p>{{ t('log.' + key + 'Help') }}</p>
              <p v-if="!stats[key].length" class="no-rival">{{ t('log.noRivals') }}</p>
              <div v-for="row in (expanded[key] ? stats[key] : stats[key].slice(0, rowLimit))" :key="row.key" class="row">
                <div class="row-main">
                  <div class="breakdown">
                    <img v-for="p in row.mons" :key="p.apiName" :alt="name(p)" :src="getPokemonImageUrl(p)" loading="lazy" />
                    <b v-if="key === 'plans'">{{ t('log.' + row.key) }}</b>
                    <b v-else-if="key === 'teams'">{{ teamName(row.key) }}</b>
                    <b v-else-if="key === 'seasons'">{{ row.key || t('log.untagged') }}</b>
                    <b v-else>{{ row.mons.map(name).join(' + ') }}</b>
                  </div>
                  <small v-if="key === 'members'">{{ t('log.pickRate', { rate: winRate(row.games, row.eligible), n: row.eligible }) }}</small>
                </div>
                <div class="numbers">
                  <b>{{ winRate(row.wins, row.games) }}</b>
                  <small>{{ t('log.split', { w: row.wins, l: row.games - row.wins }) }}</small>
                </div>
                <div v-if="row.games" class="bar"><i :style="{ width: row.wins / row.games * 100 + '%' }"></i></div>
              </div>
              <button v-if="stats[key].length > rowLimit" type="button" class="link" :aria-expanded="!!expanded[key]"
                @click="expanded[key] = !expanded[key]">
                {{ expanded[key] ? t('log.less') : t('log.more', { n: stats[key].length }) }}
              </button>
            </article>
          </div>
        </section>
      </template>
    </template>

    <footer class="backup">
      <p>{{ t(cloud ? 'log.cloudBackup' : 'log.backupHint') }}</p>
      <div class="buttons">
        <BaseButton icon="download" :disabled="!records.length || busy || !!loadError" @click="backup">{{ t('log.export') }}</BaseButton>
        <BaseButton icon="upload" :disabled="busy || !!loadError" @click="upload.click()">{{ t('log.restore') }}</BaseButton>
        <input ref="upload" hidden type="file" accept=".json,application/json" @change="restore" />
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
    </footer>
    </template>

    <BattleEditor v-if="editing" :uid="uid" :battle="editing" @close="editing = null; refresh()" @saved="saved" />
    <ConfirmDialog :open="!!deleting" :busy="busy" danger :error="deleteError"
      :title="t('log.delete')" :message="t(cloud ? 'log.cloudDelete' : 'log.confirmDelete')" :confirm-label="t('log.delete')"
      @cancel="deleting = null" @confirm="remove" />
  </div>
</template>

<style scoped>
.sections { display:flex; gap:8px; margin-top:14px; border-bottom:1px solid var(--border); }
.sections a { display:grid; place-items:center; min-height:44px; padding:6px 16px; font-weight:700; color:var(--text-secondary); border-bottom:3px solid transparent; text-decoration:none; }
.sections .selected { border-color:var(--track); color:var(--text-primary); }
@media(max-width:600px) { .sections a { flex:1; text-align:center; padding-inline:4px; } }
.log {
  max-width: 1050px;
  --surface: #1b203c;
  --arena: #121931;
  --gold: #ffcc4a;
  --track: #ea3746;
  --score-font: 'Barlow Condensed', Impact, sans-serif;
}
[data-theme=light] .log { --surface: white; --arena: #fafbff; --gold: #b87700; }
.log-head, .filters, .match-info, .match-foot, .lineups, .buttons, .breakdown {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.log-head, .match-foot { justify-content: space-between; }
h1, h2 { display: flex; align-items: center; gap: 10px; font-size: var(--fs-lg); line-height: 1.35; }
h1 { font-size: var(--fs-2xl); font-weight: 900; }
h1::before, .analysis h2::before {
  content: ''; width: 14px; height: .95em; transform: skew(-16deg); margin-left: 3px;
  background: linear-gradient(90deg, var(--track) 50%, transparent 50% 67%, var(--track) 67%);
}
.sub, .analysis p, .backup p, .recent p, .match-info, .match-foot, small {
  color: var(--text-secondary); font-size: var(--fs-sm);
}
.storage, .identity, .transfer, .sync-actions { display: flex; align-items: center; gap: 12px; }
.storage {
  flex-wrap: wrap; padding: 14px 16px; margin: 14px 0 18px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md);
}
.identity { flex: 1 1 280px; min-width: 0; overflow-wrap: anywhere; }
.identity .material-symbols-rounded { color: var(--text-secondary); font-size: 28px; }
.connected .identity .material-symbols-rounded { color: var(--success); }
.failed .identity .material-symbols-rounded { color: var(--danger); }
.import-list { max-height: 32vh; overflow: auto; overscroll-behavior: contain; }
.choose-all, .import-list label {
  display: flex; align-items: center; gap: 10px; min-height: 44px;
  cursor: pointer; padding: 6px 0; border-top: 1px solid var(--border); overflow-wrap: anywhere;
}
.import-list small { display: block; }
.choose-all input, .import-list input { flex: 0 0 18px; width: 18px; height: 18px; accent-color: var(--accent-strong); }
.account { display: inline-block; max-width: 100%; margin-inline-start: 8px; color: var(--text-secondary); font-size: var(--fs-sm); }
.sub { margin-top: 4px; }
.transfer { width: 100%; justify-content: space-between; border-top: 1px solid var(--border); padding-top: 12px; font-size: var(--fs-sm); }
.sync-actions { flex-wrap: wrap; }
.storage .btn { min-height: 44px; }
@media (max-width: 640px) {
  .storage { padding: 12px; }
  .identity { align-items: flex-start; gap: 8px; }
  .account { display: block; margin-inline-start: 0; }
  .storage > .btn, .transfer, .sync-actions { width: 100%; }
  .sync-actions { justify-content: space-between; }
  .transfer { align-items: stretch; flex-direction: column; }
  .storage .btn { white-space: normal; }
}
.notice { margin: 12px 0; color: var(--accent-text); font-weight: 700; }
.filters select {
  min-height: 44px; min-width: 0; padding: 8px 12px; border: 1px solid var(--border-light);
  border-radius: var(--radius-sm); color: var(--text-primary); background: var(--surface);
}
.version { max-width: 380px; }
.link, .delete { color: var(--accent-text); font-weight: 700; min-height: 44px; padding: 0 10px; background: none; }
.scoreboard {
  display: grid; grid-template-columns: 1.4fr 1fr; align-items: center; gap: 34px;
  position: relative; isolation: isolate; overflow: hidden;
  background: var(--arena); border: 1px solid var(--border-light); border-radius: var(--radius);
  margin: 16px 0 24px; padding: 26px 32px;
}
.scoreboard::before {
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(var(--text-secondary) 1px,transparent 1.5px) 0 0 / 7px 7px;
  mask-image: linear-gradient(100deg, black, transparent 38%, black); opacity: .15;
}
.scoreboard::after {
  content: ''; position: absolute; inset: 0 0 0 auto; width: 26px;
  transform: skew(-16deg) translateX(16px); z-index: -1;
  background: var(--track); box-shadow: -4px 0 var(--arena), -8px 0 var(--track);
}
.score, dl { display: grid; align-items: center; gap: 16px; grid-template-columns: auto 1fr; }
.dial {
  width: 132px; aspect-ratio: 1; border-radius: 50%; padding: 10px;
  background: conic-gradient(var(--success) var(--score), var(--border-light) 0);
}
.dial div {
  border-radius: 50%; background: var(--arena); height: 100%; display: grid; align-content: center;
  text-align: center; font-size: var(--fs-sm); font-weight: 600;
}
.dial strong, dd, .versus { font: italic 900 36px/1.1 var(--score-font); }
dl { grid-template-columns: repeat(4,minmax(0,1fr)); gap: 8px; text-align: center; }
dt { font-size: var(--fs-sm); color: var(--text-secondary); }
dd { font-size: 40px; }
.wins dd { color: var(--success); }
.losses dd { color: var(--danger); }
.best dd { color: var(--warning); }
.recent h2 { justify-content: space-between; font-size: var(--fs-md); }
.strip { display: grid; grid-template-columns: repeat(10,minmax(0,1fr)); gap: 4px; margin: 10px 4px; }
.strip span {
  display: grid; place-items: center; transform: skew(-9deg);
  background: var(--border-light); border-radius: 4px; height: 36px;
  font: italic 900 20px var(--score-font);
}
.strip .win { color: var(--bg-primary); background: var(--success); }
.strip .loss { color: white; background: var(--accent-strong); }
.recent p, .analysis p, small { font-size: var(--fs-xs); }
.empty, .match, .analysis article {
  padding: 18px 22px; border: 1px solid var(--border); background: var(--surface);
  border-radius: var(--radius-md); min-width: 0; overflow-wrap: anywhere;
}
.empty { display: grid; justify-items: center; text-align: center; gap: 14px; padding-block: 34px; margin-top: 16px; }
.empty p { color: var(--text-secondary); max-width: 44ch; }
.history, .analysis { display: grid; gap: 14px; margin-top: 16px; }
.history { scroll-margin-top: 85px; }
.pending-only { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; font-size: var(--fs-sm); }
.pending-only input { width: 18px; height: 18px; accent-color: var(--accent-strong); }
.analysis { grid-template-columns: repeat(2,minmax(0,1fr)); align-items: start; }
.column { display: grid; gap: 14px; min-width: 0; }
.analysis h2 { margin-bottom: 6px; }
.no-rival { padding-block: 24px; text-align: center; }
.match { --outcome: var(--warning); border-left: 5px solid var(--outcome); }
.match.win { --outcome: var(--success); }
.match.loss { --outcome: var(--danger); }
.result { font-size: var(--fs-lg); font-weight: 900; color: var(--outcome); margin-right: 6px; }
.lineups { display: grid; grid-template-columns: 1fr auto 1fr; text-align: center; margin: 10px 0 16px; }
.lineups strong { font-size: var(--fs-sm); }
.versus { font-size: 24px; color: var(--text-muted); }
.sprites { display: flex; justify-content: center; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.sprites img { width: 52px; height: 52px; border-radius: var(--radius-sm); background: var(--bg-glass); }
.sprites .front { border-bottom: 3px solid var(--gold); background: color-mix(in srgb, var(--gold) 12%, transparent); }
.match-foot { padding-top: 12px; border-top: 1px solid var(--border); }
.buttons { gap: 6px; }
.delete { display: grid; place-items: center; min-width: 44px; }
.memo { white-space: pre-wrap; margin-top: 10px; font-size: var(--fs-sm); }
.row { display: grid; grid-template-columns: 1fr auto; gap: 7px 10px; align-items: center; margin-top: 14px; }
.breakdown { gap: 4px; font-size: var(--fs-sm); }
.breakdown img { width: 33px; height: 33px; }
.numbers { display: grid; text-align: right; font-variant-numeric: tabular-nums; }
.bar { grid-column: 1/-1; height: 5px; border-radius: 3px; overflow: hidden; background: var(--accent-soft); }
.bar i { display: block; height: 100%; background: var(--success); }
.backup { margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--border-light); }
.backup p { margin-block: 10px; }
@media (max-width: 900px) {
  .scoreboard { grid-template-columns: 1fr; gap: 18px; padding: 20px 26px; }
  .analysis { grid-template-columns: minmax(0,1fr); }
}
@media (max-width: 640px) {
  .log { padding-inline: 14px; }
  h1 { font-size: var(--fs-xl); }
  .log-head .btn, .buttons .btn { padding-inline: 10px; }
  .filters select { font-size: 16px; flex: 1 1 40%; padding-inline: 6px; }
  .filters .version { flex-basis: 70%; max-width: 100%; }
  .scoreboard { padding: 16px; }
  .scoreboard::after { display: none; }
  .dial { width: 112px; padding: 8px; }
  .dial strong { font-size: 30px; }
  dl { grid-template-columns: 1fr 1fr; }
  dd { font-size: 28px; }
  dt, .match-info { font-size: var(--fs-xs); }
  .match, .analysis article { padding: 12px; }
  .lineups { grid-template-columns: 1fr; text-align: left; gap: 8px; }
  .versus { display: none; }
  .sprites { justify-content: start; }
  .sprites img { width: min(12vw, 46px); height: min(12vw, 46px); }
  .buttons { width: 100%; }
  .buttons .btn { flex: 1; white-space: normal; }
  .log :deep(.segment) { min-height: 44px; }
}
</style>
