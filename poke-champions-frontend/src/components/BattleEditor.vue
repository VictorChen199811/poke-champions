<script setup>
import { trackEvent } from '../utils/analytics'
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from './ui/BaseModal.vue'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { localizedName } from '../utils/localizedName'
import { pickCount, leadCount, statKeys } from '../utils/battleLog'
import { battleApi, battleError } from '../api/battleApi'
import { saveBattle } from '../utils/battleDatabase'

const props = defineProps({ uid: { type: String, required: true }, battle: { type: Object, required: true } })
const persist = props.uid ? battleApi(props.uid).save : saveBattle
const emit = defineEmits(['close', 'saved'])
const { t, te } = useI18n()
const entry = ref(JSON.parse(JSON.stringify(props.battle)))
const limit = pickCount(entry.value.format)
const front = leadCount(entry.value.format)
const busy = ref(false)
const error = ref('')
const errorMessage = ref(null)
const own = entry.value.team.map(m => m.pokemon)
const sides = [{ key: 'picks', roster: own }, { key: 'seen', roster: entry.value.opponents }]
const label = item => localizedName(item) || item?.name || item?.apiName
const dateString = ms => {
  const d = new Date(ms)
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const played = ref(dateString(entry.value.playedAt))
const ready = computed(() => entry.value.picks.length === limit && Date.parse(played.value) > 0)
const title = computed(() => entry.value.revision ? t('log.edit') : t('log.record'))

function toggle(slots, index) {
  const pos = slots.indexOf(index)
  if (pos >= 0) slots.splice(pos, 1)
  else if (slots.length < limit) slots.push(index)
}

async function submit(result) {
  if (!ready.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const b = entry.value
    const saved = await persist({
      ...b, result, title: b.title.trim(), note: b.note.trim(), season: b.season.trim(),
      playedAt: dateString(b.playedAt) === played.value ? b.playedAt : Date.parse(played.value),
    })
    if (b.result === 'pending' && ['win', 'loss'].includes(result)) {
      trackEvent('battle_settled', { battle_format: b.format })
    }
    emit('saved', saved)
  } catch (err) {
    error.value = t(battleError(err, props.uid))
    await nextTick()
    errorMessage.value?.focus()
    busy.value = false
  }
}
</script>

<template>
  <BaseModal :open="true" :title="title" :persistent="busy" :close-on-backdrop="false"
    max-width="690px" @close="emit('close')">
    <div class="editor">
      <div class="recommend">
        <strong>{{ t(entry.format === 'singles' ? 'vgcMetaPage.modeSingle' : 'vgcMetaPage.modeDouble') }}</strong>
        {{ t('log.recommended', { plan: t('battleAdvisor.plans.' + entry.plan) }) }}
        <div class="suggested">
          <span v-for="(i, pos) in entry.recommendation" :key="i">
            <b v-if="pos === 0 || pos === front">{{ t(pos ? 'battleAdvisor.backTag' : 'battleAdvisor.leadTag') }}</b>
            {{ label(own[i]) }}
          </span>
        </div>
        <button type="button" @click="entry.picks = [...entry.recommendation]">{{ t('log.usePlan') }}</button>
      </div>

      <section v-for="side in sides" :key="side.key" :class="side.key">
        <div class="section-head">
          <h3>{{ t('log.' + side.key) }} · {{ entry[side.key].length }}/{{ limit }}</h3>
          <button type="button" @click="entry[side.key] = []">{{ t('common.clear') }}</button>
        </div>
        <p class="hint">{{ side.key === 'picks' ? t('log.order', { n: front }) : t('log.seenHint') }}</p>
        <div class="roster">
          <button v-for="(p, i) in side.roster" :key="i" type="button"
            :aria-pressed="entry[side.key].includes(i)"
            :disabled="!entry[side.key].includes(i) && entry[side.key].length >= limit"
            @click="toggle(entry[side.key], i)">
            <img :src="getPokemonImageUrl(p)" alt="" width="48" height="48"/>
            <span>{{ label(p) }}</span>
            <b v-if="entry[side.key].includes(i)" class="number" :class="{ lead: entry[side.key].indexOf(i) < front }">
              {{ entry[side.key].indexOf(i) + 1 }}
            </b>
          </button>
        </div>
      </section>

      <div class="fields">
        <label>{{ t('log.teamName') }}<input v-model="entry.title" maxlength="60" :placeholder="t('log.autoName')" /></label>
        <label>{{ t('log.season') }}<input v-model="entry.season" maxlength="32" placeholder="S1" /></label>
        <label class="wide">{{ t('log.date') }}<input v-model="played" type="datetime-local" required /></label>
        <label class="wide">{{ t('log.notes') }}<textarea v-model="entry.note" rows="2" maxlength="1000" /></label>
      </div>
      <details>
        <summary>{{ t('log.build') }}</summary>
        <div v-for="(m, i) in entry.team" :key="i" class="member">
          <strong>{{ label(m.pokemon) }}</strong>
          {{ [m.ability, m.item].filter(Boolean).map(label).join(' · ') }}
          <p>{{ te('pokemon.natures.' + m.nature) ? t('pokemon.natures.' + m.nature) : m.nature }}
            · {{ m.points.map((v, j) => t('pokemon.stats.' + statKeys[j]) + ' ' + v).join(' / ') }}</p>
          <p>{{ m.moves.map(label).join(' · ') }}</p>
        </div>
      </details>
      <p class="hint">{{ t(uid ? 'log.cloudHint' : 'log.local') }}</p>
    </div>
    <template #footer>
      <div class="save" :aria-busy="busy">
        <p v-if="error" ref="errorMessage" role="alert" tabindex="-1">{{ error }}</p>
        <p v-else-if="busy" role="status">{{ t('common.loading') }}</p>
        <p v-else-if="!ready" role="status">{{ t('log.incomplete', { n: limit }) }}</p>
        <p v-else>{{ t(uid ? 'log.saveCloud' : 'log.saveHint') }}</p>
        <div class="results">
          <button v-for="result in ['pending', 'loss', 'win']" :key="result" type="button" :class="result"
            :disabled="busy || !ready" @click="submit(result)">
            <span v-if="entry.revision && result === entry.result" aria-hidden="true">✓</span>
            {{ t('log.' + result) }}
          </button>
        </div>
      </div>
    </template>
  </BaseModal>
</template>

<style scoped>
.editor { padding: 16px; font-size: var(--fs-sm); }
.recommend { background: var(--bg-card); border-left: 4px solid var(--accent); padding: 10px 14px 0; }
.recommend strong { margin-right: 8px; }
.suggested { display: flex; gap: 4px 10px; flex-wrap: wrap; margin-top: 4px; }
.suggested b { color: var(--accent-text); font-size: var(--fs-xs); margin-right: 4px; }
.editor button { min-height: 44px; color: var(--accent-text); background: none; font-weight: 700; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }
.section-head button { padding-inline: 8px; }
.hint, .member p { font-size: var(--fs-xs); color: var(--text-secondary); }
.roster { margin-top: 8px; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.roster button {
  position: relative; display: grid; place-items: center; align-content: start;
  border: 1px solid var(--border-light); border-radius: var(--radius-sm); padding: 6px 2px;
  color: var(--text-secondary); background: var(--bg-card); font-size: var(--fs-xs);
  overflow-wrap: anywhere;
}
.roster button[aria-pressed=true] { border-color: var(--info); background: color-mix(in srgb, var(--info) 12%, var(--bg-card)); color: var(--text-primary); }
.roster button:disabled { opacity: .62; cursor: default; }
.number { position: absolute; top: 3px; left: 3px; background: var(--info); color: var(--bg-primary); border-radius: 50%; width: 20px; line-height: 20px; }
.number.lead { background: var(--warning); }
.fields { display: grid; grid-template-columns: 3fr 2fr; gap: 10px; margin-block: 18px 8px; }
.wide { grid-column: 1 / -1; }
label { min-width: 0; font-weight: 600; }
input, textarea {
  display: block; width: 100%; min-width: 0; margin-top: 4px; min-height: 44px; padding: 8px;
  font: inherit; font-weight: 400; border: 1px solid var(--border-light);
  background: var(--bg-primary); color: var(--text-primary); border-radius: var(--radius-sm);
}
input { color-scheme: dark; }
[data-theme=light] input { color-scheme: light; }
summary { cursor: pointer; line-height: 44px; font-weight: 700; }
.member { border-top: 1px solid var(--border); padding-block: 8px; }
.save { width: 100%; padding-bottom: env(safe-area-inset-bottom, 0); }
.save p { margin-bottom: 8px; text-align: center; font-size: var(--fs-xs); color: var(--text-secondary); }
.save [role=alert] { color: var(--danger); }
.results { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.results button { min-height: 46px; border-radius: var(--radius-sm); font-weight: 800; font-size: var(--fs-sm); }
.pending { color: var(--text-primary); background: var(--bg-card); }
.loss { background: var(--accent-strong); color: var(--on-accent); }
.win { background: var(--success); color: var(--bg-primary); }
.results button:disabled { opacity: .55; cursor: default; }
@media (max-width: 768px) {
  input, textarea { font-size: 16px; }
}
@media (max-width: 560px) {
  .editor { padding: 12px; }
  .roster { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .roster img { width: 38px; height: 38px; }
}
</style>
