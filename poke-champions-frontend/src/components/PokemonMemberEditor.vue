<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { moveRosterApi } from '../api/moveRoster'
import { itemRosterApi } from '../api/itemRoster'
import { getPokemonImageUrl } from '../utils/pokemonImage'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { localizedName, localizedDescription, localizedEffect } from '../utils/localizedName'
import { sortMoves } from '../utils/moveSort'
import NatureGridSelector from './NatureGridSelector.vue'
import ItemIcon from './ItemIcon.vue'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { normalizeSearchKeyword, includesNormalized } from '../utils/searchNormalize'
import {
  STAT_KEYS, STAT_COLORS, TOTAL_EV, MAX_PER,
  calcStat,
} from '../composables/useTeamStore'

const props = defineProps({
  member: { type: Object, required: true },
})

const emit = defineEmits(['update', 'change-pokemon'])

const { t } = useI18n()

const allPokemon = ref([])
const allMoves = ref([])
const allItems = ref([])
const availableAbilities = ref([])
const learnableMoves = ref([])
const dataLoading = ref(true)

const editTab = ref('stats')

onMounted(async () => {
  try {
    const [pokRes, movRes, itmRes] = await Promise.all([
      pokemonRosterApi.getPokemonList(),
      moveRosterApi.getMoves(),
      itemRosterApi.getItems(),
    ])
    allPokemon.value = pokRes.data || []
    allMoves.value = movRes.data || []
    allItems.value = itmRes.data || []

    if (props.member.pokemon) {
      await loadPokemonDetails(props.member.pokemon.apiName)
    }
  } catch (e) {
    console.error('Editor data load failed', e)
  } finally {
    dataLoading.value = false
  }
})

async function loadPokemonDetails(apiName) {
  const [abRes, mvRes] = await Promise.allSettled([
    pokemonRosterApi.getPokemonAbilities(apiName),
    pokemonRosterApi.getPokemonMoves(apiName),
  ])
  if (abRes.status === 'fulfilled') {
    availableAbilities.value = Array.isArray(abRes.value.data) ? abRes.value.data : []
  }
  if (mvRes.status === 'fulfilled') {
    learnableMoves.value = Array.isArray(mvRes.value.data) ? mvRes.value.data : []
  }
}

function emitUpdate(changes) {
  emit('update', { ...props.member, ...changes })
}

// ── Pokemon Picker ──
const pokemonPickerOpen = ref(false)
const pokemonSearch = ref('')

const nonMegaPokemon = computed(() => allPokemon.value.filter(p => !p.mega))

const filteredPokemon = computed(() => {
  const q = normalizeSearchKeyword(pokemonSearch.value)
  if (!q) return nonMegaPokemon.value
  return nonMegaPokemon.value.filter(p =>
    includesNormalized(p.displayName, q) ||
    includesNormalized(p.chineseName, q) ||
    includesNormalized(p.japaneseName, q) ||
    includesNormalized(p.apiName, q)
  )
})

async function selectPokemon(p) {
  pokemonPickerOpen.value = false
  pokemonSearch.value = ''

  const [typesRes, movesRes, abilitiesRes] = await Promise.allSettled([
    pokemonRosterApi.getPokemonTypes(p.apiName),
    pokemonRosterApi.getPokemonMoves(p.apiName),
    pokemonRosterApi.getPokemonAbilities(p.apiName),
  ])

  const types = typesRes.status === 'fulfilled'
    ? (Array.isArray(typesRes.value.data) ? typesRes.value.data.map(t => t.type).filter(Boolean) : [])
    : []

  learnableMoves.value = movesRes.status === 'fulfilled'
    ? (Array.isArray(movesRes.value.data) ? movesRes.value.data : [])
    : []

  availableAbilities.value = abilitiesRes.status === 'fulfilled'
    ? (Array.isArray(abilitiesRes.value.data) ? abilitiesRes.value.data : [])
    : []

  const ability = availableAbilities.value.length === 1 ? availableAbilities.value[0] : null

  emitUpdate({
    pokemon: p,
    types,
    ability,
    statPoints: { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 },
    nature: 'serious',
    moves: [null, null, null, null],
    heldItem: null,
  })
}

// ── Stats ──
const statPoints = computed(() => props.member.statPoints || {})

const remainingPoints = computed(() => {
  const used = STAT_KEYS.reduce((s, k) => s + (statPoints.value[k] || 0), 0)
  return TOTAL_EV - used
})

function adjustStatPoint(key, delta) {
  const pts = { ...statPoints.value }
  const cur = pts[key] || 0
  if (delta > 0 && (remainingPoints.value <= 0 || cur >= MAX_PER)) return
  if (delta < 0 && cur <= 0) return
  pts[key] = cur + delta
  emitUpdate({ statPoints: pts })
}

function maxStatPoint(key) {
  const pts = { ...statPoints.value }
  const cur = pts[key] || 0
  const add = Math.min(MAX_PER - cur, remainingPoints.value)
  if (add > 0) pts[key] = cur + add
  emitUpdate({ statPoints: pts })
}

function clearStatPoint(key) {
  const pts = { ...statPoints.value }
  pts[key] = 0
  emitUpdate({ statPoints: pts })
}

function natureTrendForStat(natureId, statKey) {
  if (statKey === 'hp') return 'neutral'
  const mult = NATURE_DEFS[natureId]?.mult?.[statKey]
  if (mult == null) return 'neutral'
  if (mult > 1) return 'up'
  if (mult < 1) return 'down'
  return 'neutral'
}

const statRows = computed(() => {
  const p = props.member.pokemon
  if (!p) return []
  const pts = statPoints.value
  const nature = props.member.nature || 'serious'

  return STAT_KEYS.map(key => {
    const base = Number(p[key] ?? 0)
    const actual = calcStat(p, key, pts, nature)
    const barPct = Math.min((actual / 260) * 100, 100)
    return {
      key, label: t('pokemon.stats.' + key), base, actual, barPct,
      color: STAT_COLORS[key],
      natureTrend: natureTrendForStat(nature, key),
    }
  })
})

// ── Nature ──
const natureExpanded = ref(false)
const currentNature = computed(() => props.member.nature || 'serious')

function setNature(val) {
  emitUpdate({ nature: val })
}

// ── Moves ──
const movePickerSlot = ref(-1)
const moveSearch = ref('')
const movePickerSortKey = ref('type')

const filteredMoves = computed(() => {
  const q = normalizeSearchKeyword(moveSearch.value)
  let list = learnableMoves.value
  if (q) {
    list = list.filter(m =>
      includesNormalized(m.chineseName, q) ||
      includesNormalized(m.japaneseName, q) ||
      includesNormalized(m.displayName, q) ||
      includesNormalized(m.name, q)
    )
  }
  const dir = (movePickerSortKey.value === 'power' || movePickerSortKey.value === 'pp') ? 'desc' : 'asc'
  return sortMoves(list, movePickerSortKey.value, dir)
})

function selectMove(move) {
  if (movePickerSlot.value < 0) return
  const moves = [...(props.member.moves || [null, null, null, null])]
  moves[movePickerSlot.value] = move
  emitUpdate({ moves })
  movePickerSlot.value = -1
}

function clearMove(idx) {
  const moves = [...(props.member.moves || [null, null, null, null])]
  moves[idx] = null
  emitUpdate({ moves })
}

// ── Items ──
const itemSearch = ref('')
const itemPickerOpen = ref(false)

const filteredItems = computed(() => {
  const q = normalizeSearchKeyword(itemSearch.value)
  if (!q) return allItems.value
  return allItems.value.filter(i =>
    includesNormalized(i.chineseName, q) ||
    includesNormalized(i.japaneseName, q) ||
    includesNormalized(i.displayName, q) ||
    includesNormalized(i.name, q)
  )
})

function selectItem(item) {
  emitUpdate({ heldItem: item })
  itemPickerOpen.value = false
  itemSearch.value = ''
}

// ── Ability ──
function selectAbility(a) {
  emitUpdate({ ability: a })
}

function moveTypeStr(mv) {
  const t = mv?.type || mv?.typeName
  if (typeof t === 'object' && t !== null) return t.name || ''
  return t || ''
}
</script>

<template>
  <div class="member-editor" v-if="!dataLoading">
    <template v-if="member.pokemon">
      <div class="editor-header">
        <img :src="getPokemonImageUrl(member.pokemon)" class="editor-avatar" />
        <div>
          <h3 class="editor-name">{{ localizedName(member.pokemon) }}</h3>
          <div class="editor-types">
            <span v-for="tp in member.types" :key="tp" :class="typeBadgeClasses(tp)">{{ t('pokemon.types.' + tp) }}</span>
          </div>
        </div>
        <button class="btn-change" @click="pokemonPickerOpen = true">
          <span class="material-symbols-rounded" aria-hidden="true">swap_horiz</span>
          {{ t('common.change') }}
        </button>
      </div>

      <!-- Ability -->
      <div v-if="availableAbilities.length" class="ability-section">
        <div class="ability-row">
          <span class="ability-label">{{ t('teamBuilder.ability') }}</span>
          <div class="ability-options">
            <button
              v-for="a in availableAbilities"
              :key="a.name"
              class="ability-btn"
              :class="{ selected: member.ability?.name === a.name }"
              @click="selectAbility(a)"
            >{{ localizedName(a) }}</button>
          </div>
        </div>
        <p v-if="member.ability && localizedDescription(member.ability)" class="ability-desc">
          {{ localizedDescription(member.ability) }}
        </p>
      </div>

      <!-- Tabs -->
      <nav class="edit-tabs">
        <button
          v-for="tab in [{id:'stats',label:t('teamBuilder.tabs.stats'),icon:'bar_chart'},{id:'moves',label:t('teamBuilder.tabs.moves'),icon:'bolt'},{id:'item',label:t('teamBuilder.tabs.items'),icon:'inventory_2'}]"
          :key="tab.id"
          class="edit-tab"
          :class="{ active: editTab === tab.id }"
          @click="editTab = tab.id"
        >
          <span class="material-symbols-rounded" aria-hidden="true">{{ tab.icon }}</span>
          {{ tab.label }}
        </button>
      </nav>

      <!-- Stats Tab -->
      <div v-if="editTab === 'stats'" class="tab-panel">
        <div class="nature-section">
          <button class="nature-toggle" @click="natureExpanded = !natureExpanded">
            <span class="nature-toggle-label">{{ t('teamBuilder.nature') }}</span>
            <span class="nature-tag">{{ t('pokemon.natures.' + currentNature) }}</span>
            <span class="material-symbols-rounded toggle-arrow" :class="{ open: natureExpanded }" aria-hidden="true">expand_more</span>
          </button>
          <div v-show="natureExpanded" class="nature-body">
            <NatureGridSelector :modelValue="currentNature" @update:modelValue="setNature" />
          </div>
        </div>

        <div class="ev-remaining">
          {{ t('teamBuilder.remainingPoints') }}<strong :class="{ zero: remainingPoints === 0 }">{{ remainingPoints }}</strong> / {{ TOTAL_EV }}
        </div>

        <div class="stat-rows">
          <div v-for="row in statRows" :key="row.key" class="stat-row">
            <span class="stat-label" :style="{ color: row.color }">{{ row.label }}</span>
            <div class="stat-bar-track">
              <div class="stat-bar-fill" :style="{ width: row.barPct + '%', background: row.color }"></div>
            </div>
            <span class="stat-actual">{{ row.actual }}</span>
            <div class="stat-stepper">
              <button class="step-btn" @click="clearStatPoint(row.key)">--</button>
              <button class="step-btn" @click="adjustStatPoint(row.key, -1)">−</button>
              <span class="step-val">{{ statPoints[row.key] || 0 }}</span>
              <button class="step-btn" @click="adjustStatPoint(row.key, 1)">+</button>
              <button class="step-btn" @click="maxStatPoint(row.key)">++</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Moves Tab -->
      <div v-if="editTab === 'moves'" class="tab-panel">
        <div class="move-slots">
          <div v-for="(move, mi) in member.moves" :key="mi" class="move-slot" @click="movePickerSlot = mi; moveSearch = ''">
            <template v-if="move">
              <span :class="typeBadgeClasses(moveTypeStr(move))" class="move-type-tag">{{ t('pokemon.types.' + moveTypeStr(move)) }}</span>
              <div class="move-slot-info">
                <span class="move-slot-name">{{ localizedName(move) }}</span>
                <span class="move-slot-meta">
                  {{ move.category ? t('pokemon.categories.' + move.category) : '' }}
                  <template v-if="move.power">{{ t('teamBuilder.movePower', { power: move.power }) }}</template>
                </span>
              </div>
              <button type="button" class="move-slot-clear" :aria-label="t('common.remove')" @click.stop="clearMove(mi)">
                <span class="material-symbols-rounded" aria-hidden="true">close</span>
              </button>
            </template>
            <template v-else>
              <span class="material-symbols-rounded move-slot-empty" aria-hidden="true">add</span>
              <span class="move-slot-empty-text">{{ t('teamBuilder.moveSlot', { n: mi + 1 }) }}</span>
            </template>
          </div>
        </div>

        <div v-if="movePickerSlot >= 0" class="picker-panel">
          <div class="picker-header">
            <h4>{{ t('teamBuilder.selectMove', { n: movePickerSlot + 1 }) }}</h4>
            <button type="button" class="picker-close" :aria-label="t('common.close')" @click="movePickerSlot = -1">
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <div class="picker-toolbar">
            <input v-model="moveSearch" class="picker-search" :placeholder="t('teamBuilder.searchMove')" autofocus />
            <select v-model="movePickerSortKey" class="picker-sort">
              <option value="type">{{ t('teamBuilder.sortByType') }}</option>
              <option value="power">{{ t('teamBuilder.sortByPower') }}</option>
              <option value="name">{{ t('teamBuilder.sortByName') }}</option>
            </select>
          </div>
          <div class="picker-list">
            <div v-for="m in filteredMoves" :key="m.name" class="picker-item" @click="selectMove(m)">
              <span :class="typeBadgeClasses(m.type || m.typeName)" class="picker-item-type">{{ t('pokemon.types.' + (m.type || m.typeName)) }}</span>
              <span class="picker-item-name">{{ localizedName(m) }}</span>
              <span class="picker-item-power">{{ m.power ?? '—' }}</span>
            </div>
            <div v-if="filteredMoves.length === 0" class="picker-empty">{{ t('common.noResults') }}</div>
          </div>
        </div>
      </div>

      <!-- Item Tab -->
      <div v-if="editTab === 'item'" class="tab-panel">
        <div v-if="member.heldItem" class="item-current">
          <ItemIcon :item="member.heldItem" :size="30" />
          <div class="item-info">
            <span class="item-name">{{ localizedName(member.heldItem) }}</span>
            <p class="item-effect">{{ localizedEffect(member.heldItem) }}</p>
          </div>
          <button type="button" class="item-clear" :aria-label="t('common.remove')" @click="emitUpdate({ heldItem: null })">
            <span class="material-symbols-rounded" aria-hidden="true">delete</span>
          </button>
        </div>
        <div v-else class="item-none">{{ t('teamBuilder.noItem') }}</div>

        <button class="btn-pick-item" @click="itemPickerOpen = true">
          <span class="material-symbols-rounded" aria-hidden="true">search</span>
          {{ member.heldItem ? t('teamBuilder.changeItem') : t('teamBuilder.selectItem') }}
        </button>

        <div v-if="itemPickerOpen" class="picker-panel">
          <div class="picker-header">
            <h4>{{ t('teamBuilder.selectItemTitle') }}</h4>
            <button type="button" class="picker-close" :aria-label="t('common.close')" @click="itemPickerOpen = false">
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <input v-model="itemSearch" class="picker-search" :placeholder="t('teamBuilder.searchItem')" autofocus />
          <div class="picker-list">
            <div v-for="item in filteredItems" :key="item.name" class="picker-item" @click="selectItem(item)">
              <ItemIcon :item="item" :size="20" />
              <span class="picker-item-name">{{ localizedName(item) }}</span>
              <span class="picker-item-cat">{{ item.category }}</span>
            </div>
            <div v-if="filteredItems.length === 0" class="picker-empty">{{ t('common.noResults') }}</div>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="empty-editor">
        <button class="btn-add" @click="pokemonPickerOpen = true">
          <span class="material-symbols-rounded" aria-hidden="true">add_circle</span>
          {{ t('teamBuilder.selectPokemon') }}
        </button>
      </div>
    </template>

    <!-- Pokemon Picker Modal -->
    <Teleport to="body">
      <div v-if="pokemonPickerOpen" class="modal-backdrop" @click.self="pokemonPickerOpen = false">
        <div class="modal-content">
          <div class="picker-header">
            <h4>{{ t('teamBuilder.selectPokemon') }}</h4>
            <button type="button" class="picker-close" :aria-label="t('common.close')" @click="pokemonPickerOpen = false">
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <input v-model="pokemonSearch" class="picker-search" :placeholder="t('teamBuilder.searchPokemon')" autofocus />
          <div class="picker-list pokemon-list">
            <div v-for="p in filteredPokemon" :key="`${p.apiName}-${p.formId || ''}`" class="picker-item pokemon-item" @click="selectPokemon(p)">
              <img :src="getPokemonImageUrl(p)" class="pokemon-img" />
              <div class="pokemon-info">
                <span class="pokemon-name">{{ localizedName(p) }}</span>
                <span class="pokemon-sub">{{ p.displayName }}</span>
              </div>
            </div>
            <div v-if="filteredPokemon.length === 0" class="picker-empty">{{ t('common.noResults') }}</div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
  <div v-else class="editor-loading">
    <span class="material-symbols-rounded spin" aria-hidden="true">progress_activity</span>
  </div>
</template>

<style scoped>
.member-editor { padding: 16px; }

.editor-header { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; }
.editor-avatar { width: 64px; height: 64px; object-fit: contain; image-rendering: pixelated; background: var(--bg-glass); border-radius: 10px; padding: 4px; }
.editor-name { font-size: 1.15rem; font-weight: 700; margin: 0 0 4px; color: var(--text-primary); }
.editor-types { display: flex; gap: 5px; }
.btn-change { margin-left: auto; display: flex; align-items: center; gap: 4px; padding: 7px 14px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 8px; color: var(--text-secondary); font-size: 0.82rem; font-family: inherit; cursor: pointer; }
.btn-change:hover { color: var(--text-primary); }

.ability-section { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 8px; }
.ability-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ability-label { font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); }
.ability-options { display: flex; gap: 6px; flex-wrap: wrap; }
.ability-btn { padding: 4px 12px; border-radius: 16px; font-size: 0.78rem; background: rgba(255,255,255,0.04); border: 1px solid var(--border); color: var(--text-secondary); cursor: pointer; font-family: inherit; transition: all 0.2s; }
.ability-btn:hover { color: var(--text-primary); }
.ability-btn.selected { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
.ability-desc { margin: 0; font-size: 0.76rem; line-height: 1.5; color: var(--text-muted); padding: 4px 2px 0; }

.edit-tabs { display: flex; gap: 4px; margin-bottom: 16px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.edit-tab { display: flex; align-items: center; gap: 4px; padding: 7px 14px; border-radius: 8px; font-size: 0.82rem; font-weight: 500; color: var(--text-muted); background: none; border: none; cursor: pointer; font-family: inherit; transition: all 0.2s; }
.edit-tab:hover { color: var(--text-secondary); background: var(--bg-glass); }
.edit-tab.active { color: var(--accent-text); background: var(--accent-soft); }
.edit-tab .material-symbols-rounded { font-size: 18px; }

.nature-section { margin-bottom: 14px; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
.nature-toggle { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; background: var(--bg-glass); color: var(--text-primary); font-size: 0.82rem; border: none; cursor: pointer; font-family: inherit; }
.nature-toggle-label { font-weight: 600; }
.nature-tag { padding: 2px 10px; border-radius: 16px; background: var(--accent-soft); color: var(--accent-text); font-size: 0.76rem; font-weight: 600; }
.toggle-arrow { margin-left: auto; font-size: 18px; transition: transform 0.2s; }
.toggle-arrow.open { transform: rotate(180deg); }
.nature-body { padding: 10px; border-top: 1px solid var(--border); }

.ev-remaining { font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 10px; }
.ev-remaining strong { color: var(--accent-text); }
.ev-remaining strong.zero { color: var(--text-muted); }

.stat-rows { display: flex; flex-direction: column; gap: 6px; }
.stat-row { display: grid; grid-template-columns: 52px 1fr 36px auto; align-items: center; gap: 6px; }
.stat-label { font-size: 0.76rem; font-weight: 600; }
.stat-bar-track { height: 8px; background: rgba(255,255,255,0.05); border-radius: 4px; overflow: hidden; }
.stat-bar-fill { height: 100%; border-radius: 4px; transition: width 0.3s; }
.stat-actual { font-size: 0.8rem; font-weight: 700; color: var(--text-primary); text-align: right; }
.stat-stepper { display: flex; align-items: center; gap: 2px; }
.step-btn { width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border-radius: 6px; background: var(--bg-glass); border: 1px solid var(--border); color: var(--text-secondary); font-size: 0.7rem; font-weight: 700; cursor: pointer; font-family: inherit; }
.step-btn:hover { background: var(--bg-elevated); color: var(--text-primary); }
.step-val { width: 24px; text-align: center; font-size: 0.76rem; font-weight: 600; color: var(--accent-text); }

.move-slots { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 14px; }
.move-slot { display: flex; align-items: center; gap: 8px; padding: 10px 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 8px; cursor: pointer; transition: all 0.2s; min-height: 50px; }
.move-slot:hover { border-color: var(--border-light); }
.move-slot :deep(.type-badge) { padding: 2px 6px; border-radius: 4px; font-size: 0.6rem; font-weight: 600; line-height: 1.4; letter-spacing: 0.3px; flex-shrink: 0; }
.move-slot-info { flex: 1; min-width: 0; }
.move-slot-name { display: block; font-size: 0.82rem; font-weight: 600; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.move-slot-meta { font-size: 0.7rem; color: var(--text-muted); }
.move-slot-clear { width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border-radius: 50%; background: rgba(255,60,60,0.1); color: var(--danger); border: none; cursor: pointer; }
.move-slot-clear .material-symbols-rounded { font-size: 14px; }
.move-slot-empty { font-size: 22px; color: var(--text-muted); }
.move-slot-empty-text { font-size: 0.78rem; color: var(--text-muted); }

.item-current { display: flex; align-items: flex-start; gap: 10px; padding: 12px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px; }
.item-info { flex: 1; }
.item-name { font-weight: 700; font-size: 0.9rem; color: var(--text-primary); }
.item-effect { margin: 4px 0 0; font-size: 0.76rem; color: var(--text-secondary); line-height: 1.4; }
.item-clear { padding: 6px; border-radius: 8px; background: rgba(255,60,60,0.1); color: var(--danger); border: none; cursor: pointer; }
.item-none { padding: 16px; text-align: center; color: var(--text-muted); font-size: 0.86rem; }
.btn-pick-item { display: flex; align-items: center; gap: 6px; width: 100%; padding: 8px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 8px; color: var(--text-secondary); font-size: 0.82rem; justify-content: center; cursor: pointer; font-family: inherit; }
.btn-pick-item:hover { color: var(--text-primary); }

.picker-panel { margin-top: 14px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-secondary); overflow: hidden; }
.picker-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid var(--border); }
.picker-header h4 { font-size: 0.86rem; font-weight: 600; margin: 0; }
.picker-close { width: 26px; height: 26px; display: flex; align-items: center; justify-content: center; border-radius: 6px; background: none; color: var(--text-muted); border: none; cursor: pointer; }
.picker-close:hover { background: var(--bg-glass); }
.picker-close .material-symbols-rounded { font-size: 16px; }
.picker-toolbar { display: flex; border-bottom: 1px solid var(--border); }
.picker-search { flex: 1; padding: 8px 12px; background: var(--bg-glass); border: none; color: var(--text-primary); font-size: 0.82rem; outline: none; font-family: inherit; }
.picker-sort { padding: 4px 8px; background: var(--bg-glass); border: none; border-left: 1px solid var(--border); color: var(--text-secondary); font-size: 0.72rem; outline: none; cursor: pointer; }
.picker-list { max-height: 240px; overflow-y: auto; }
.picker-item { display: flex; align-items: center; gap: 8px; padding: 7px 12px; cursor: pointer; font-size: 0.8rem; transition: background 0.15s; }
.picker-item:hover { background: var(--bg-glass); }
.picker-item-type { font-size: 0.6rem !important; padding: 1px 7px !important; flex-shrink: 0; }
.picker-item-name { flex: 1; font-weight: 500; color: var(--text-primary); }
.picker-item-power { color: var(--text-muted); font-size: 0.72rem; }
.picker-item-cat { color: var(--text-muted); font-size: 0.68rem; }
.picker-empty { padding: 20px; text-align: center; color: var(--text-muted); font-size: 0.8rem; }

.empty-editor { display: flex; align-items: center; justify-content: center; min-height: 200px; }
.btn-add { display: flex; align-items: center; gap: 8px; padding: 12px 24px; background: var(--accent-soft); border: 2px dashed var(--accent); border-radius: 10px; color: var(--accent-text); font-size: 0.94rem; font-weight: 600; cursor: pointer; font-family: inherit; }
.btn-add:hover { background: var(--accent-strong); color: var(--on-accent); border-style: solid; }

.modal-backdrop { position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,0.6); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: 20px; }
.modal-content { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 14px; width: 100%; max-width: 460px; max-height: 80vh; display: flex; flex-direction: column; overflow: hidden; }
.pokemon-list { max-height: 60vh; }
.pokemon-item { gap: 12px; padding: 10px 14px; }
.pokemon-img { width: 40px; height: 40px; object-fit: contain; image-rendering: pixelated; }
.pokemon-info { display: flex; flex-direction: column; }
.pokemon-name { font-weight: 600; font-size: 0.86rem; color: var(--text-primary); }
.pokemon-sub { font-size: 0.7rem; color: var(--text-muted); }

.editor-loading { display: flex; align-items: center; justify-content: center; padding: 40px; color: var(--text-muted); }

@keyframes spin { to { transform: rotate(360deg); } }
.spin { animation: spin 1s linear infinite; }

@media (max-width: 640px) {
  .move-slots { grid-template-columns: 1fr; }
  .stat-row { grid-template-columns: 48px 1fr 32px; }
  .stat-stepper { grid-column: 1 / -1; justify-content: center; margin-top: 2px; }
}
</style>
