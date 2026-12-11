<script setup>
// PLAKORO 晶片構成：資料存在主站後端的資料庫，這一頁負責補缺的資料、逐片修改與人工確認。
// 資料庫還沒有資料時，以網站打包的 chips.json 當草稿，第一次存檔就會整份寫入。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { adminApi } from '../../api/adminApi'
import {
  CONCAVE_TYPES, CONVEX_TYPES, ENERGY_TYPES, TYPE_COLORS, TYPE_LABELS,
  changedKeys, emptyCells, listEntries, serializeChips, typeTotals, validateChips, withMissingProducts,
} from '../../utils/plakoroChips'
import bundledChips from '../../../../plakoro-battle/src/data/chips.json'
import productData from '../../../../plakoro-battle/src/data/products.json'
import diceData from '../../../../plakoro-battle/src/data/dice.json'
import { POKEMON } from '../../../../plakoro-battle/src/game/names.js'

const PLAKORO_BASE = '/plakoro'
const products = new Map(productData.products.map((p) => [p.id, p]))

const loading = ref(true)
const loadError = ref('')
const fromDb = ref(false)
const baseUpdatedAt = ref(null)
const original = ref(null)
const draft = ref(null)
const addedProducts = ref([])

const saving = ref(false)
const saveError = ref('')
const saveDone = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await adminApi.getPlakoroChips()
    const source = data?.empty ? bundledChips : data
    fromDb.value = !data?.empty
    baseUpdatedAt.value = data?.empty ? null : data.updatedAt
    const clean = structuredClone(source)
    delete clean.updatedAt
    original.value = clean
    const { draft: d, added } = withMissingProducts(clean, productData.products)
    draft.value = d
    addedProducts.value = added
  } catch (e) {
    console.error(e)
    loadError.value = e.response?.status === 401
      ? '登入已過期，請重新登入後台。'
      : `讀不到晶片資料：${e.response?.data?.error || e.message}`
  } finally {
    loading.value = false
  }
}
onMounted(load)

// ── 列表 ──
const entries = computed(() => (draft.value ? listEntries(draft.value) : []))
const pending = computed(() => entries.value.filter((x) => !x.entry.verified || emptyCells(x.entry)))
const filter = ref('pending')
const shown = computed(() => (filter.value === 'pending' ? pending.value : entries.value))
const verifiedCount = computed(() => entries.value.filter((x) => x.entry.verified).length)
const changed = computed(() => (draft.value && original.value ? changedKeys(original.value, draft.value) : []))
const problems = computed(() => (draft.value ? validateChips(draft.value) : []))
const isNew = (x) => addedProducts.value.includes(x.productId)

const productName = (id) => products.get(id)?.nameJa ?? id
const pokemonName = (id) => (POKEMON[id] ? `${POKEMON[id]['zh-TW']}（${POKEMON[id].en}）` : id)
const officialUrl = (id) => products.get(id)?.officialUrl
const productImage = (id) => (products.get(id)?.image ? `${PLAKORO_BASE}/images/products/${products.get(id).image}` : '')
const photoUrl = (entry) => `${PLAKORO_BASE}/images/products/${entry.photo}`
const diceThumb = (productId, pokemon) => {
  const d = diceData.dice.find((x) => x.product === productId && x.pokemon === pokemon)
    ?? diceData.dice.find((x) => x.pokemon === pokemon)
  return d ? `${PLAKORO_BASE}/images/dice/${d.thumb}` : ''
}

// ── 編輯：點一格選取，再點能量填入；填完自動跳到同一筆的下一個空格 ──
const slot = ref(null) // { key, group: 'convex'|'concave'|'double'|'single', index, half }
const same = (a, b) => !!a && !!b && a.key === b.key && a.group === b.group && a.index === b.index && (a.half ?? 0) === (b.half ?? 0)
const isSlot = (key, group, index, half = 0) => same(slot.value, { key, group, index, half })
function pick(key, group, index, half = 0) {
  const next = { key, group, index, half }
  slot.value = same(slot.value, next) ? null : next
}
const allowed = computed(() => {
  if (!slot.value) return []
  if (slot.value.group === 'convex') return CONVEX_TYPES
  if (slot.value.group === 'concave') return CONCAVE_TYPES
  return ENERGY_TYPES
})
const entryOf = (key) => entries.value.find((x) => x.key === key)?.entry

/** 一筆資料所有格子的順序（固定面 → 雙能量 → 單能量） */
function cellsOf(key) {
  const e = entryOf(key)
  if (!e || e.sameAs) return []
  return [
    ...(e.fixed?.convex ?? []).map((v, index) => ({ key, group: 'convex', index, half: 0, v })),
    ...(e.fixed?.concave ?? []).map((v, index) => ({ key, group: 'concave', index, half: 0, v })),
    ...(e.double ?? []).flatMap((c, index) => [0, 1].map((half) => ({ key, group: 'double', index, half, v: c[half] }))),
    ...(e.single ?? []).map((v, index) => ({ key, group: 'single', index, half: 0, v })),
  ]
}

function setType(type) {
  const s = slot.value
  if (!s || !allowed.value.includes(type)) return
  const e = entryOf(s.key)
  if (s.group === 'convex' || s.group === 'concave') e.fixed[s.group][s.index] = type
  else if (s.group === 'single') e.single[s.index] = type
  else e.double[s.index][s.half] = type
  e.verified = false // 改過內容就要重新確認
  saveDone.value = ''
  const cells = cellsOf(s.key)
  const at = cells.findIndex((c) => same(c, s))
  const nextEmpty = cells.slice(at + 1).find((c) => !c.v)
  slot.value = nextEmpty ? { key: nextEmpty.key, group: nextEmpty.group, index: nextEmpty.index, half: nextEmpty.half } : null
}

function mark(key, value) {
  entryOf(key).verified = value
  saveDone.value = ''
}

// 用鍵盤也能填：選取格子後按 1–9 對應能量列表
function onKey(ev) {
  if (!slot.value || ev.target?.tagName === 'INPUT') return
  if (ev.key === 'Escape') slot.value = null
  const n = Number(ev.key)
  if (n >= 1 && n <= ENERGY_TYPES.length) setType(ENERGY_TYPES[n - 1])
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// ── 存檔 ──
async function save() {
  if (problems.value.length) return
  saving.value = true
  saveError.value = ''
  saveDone.value = ''
  try {
    const { data } = await adminApi.savePlakoroChips(draft.value, baseUpdatedAt.value)
    const n = data.added + data.updated
    await load()
    saveDone.value = `已存進資料庫（新增 ${data.added} 筆、更新 ${data.updated} 筆）。PLAKORO 站重新整理後就會看到。`
    if (!n) saveDone.value = '資料庫已是最新，沒有需要更新的資料。'
  } catch (e) {
    console.error(e)
    const status = e.response?.status
    saveError.value = status === 401 ? '登入已過期，請重新登入後台再存一次（修改還在這頁上）。'
      : status === 409 ? '資料在你開啟這頁後被改過了。請先複製或下載你的修改，重新整理後再改。'
        : `存檔失敗：${e.response?.data?.error || e.message}`
  } finally {
    saving.value = false
  }
}

function reset() {
  slot.value = null
  const { draft: d } = withMissingProducts(original.value, productData.products)
  draft.value = d
  saveDone.value = ''
  saveError.value = ''
}

function download() {
  const blob = new Blob([serializeChips(draft.value)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'chips.json'
  a.click()
  URL.revokeObjectURL(a.href)
}

const time = (iso) => (iso ? new Date(iso).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }) : '')
const groupLabel = { convex: '凸面', concave: '凹面', double: '雙能量', single: '單能量' }
</script>

<template>
  <div class="chips-page">
    <h1 class="page-title">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">grid_view</span>
      PLAKORO 晶片構成
    </h1>
    <p class="lead">
      官方沒有提供晶片構成，是對照官方商品照片人工建檔的。點一格再點下方的能量填入（也可以按數字鍵 1–9），
      對照無誤就勾「已確認」，最後按「存進資料庫」。存檔後 PLAKORO 站重新整理就會用新的資料。
    </p>

    <p v-if="loading" class="note" role="status">讀取中…</p>
    <p v-else-if="loadError" class="error" role="alert">{{ loadError }}</p>

    <template v-else>
      <div v-if="!fromDb" class="banner">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">info</span>
        資料庫還沒有晶片資料。下面是網站目前打包的版本，按「存進資料庫」就會第一次整份寫入。
      </div>
      <div v-if="addedProducts.length" class="banner warn">
        <span translate="no" class="material-symbols-rounded" aria-hidden="true">add_box</span>
        已為缺資料的商品準備空白格子：{{ addedProducts.map(productName).join('、') }}。請對照官方頁面或實物填寫。
      </div>

      <div class="summary">
        <div class="stat"><span class="stat-label">全部</span><span class="stat-val">{{ entries.length }}</span></div>
        <div class="stat"><span class="stat-label">已確認</span><span class="stat-val ok">{{ verifiedCount }}</span></div>
        <div class="stat"><span class="stat-label">待處理</span><span class="stat-val" :class="pending.length ? 'warn' : 'ok'">{{ pending.length }}</span></div>
        <div class="stat"><span class="stat-label">上次存檔</span><span class="stat-time">{{ fromDb ? time(baseUpdatedAt) : '尚未存進資料庫' }}</span></div>
      </div>

      <div class="tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="filter === 'pending'" :class="{ on: filter === 'pending' }" @click="filter = 'pending'">
          待處理（{{ pending.length }}）
        </button>
        <button type="button" role="tab" :aria-selected="filter === 'all'" :class="{ on: filter === 'all' }" @click="filter = 'all'">
          全部（{{ entries.length }}）
        </button>
      </div>

      <p v-if="!shown.length" class="empty">沒有待處理的晶片資料，全部都確認過了。</p>

      <article v-for="x in shown" :key="x.key" class="entry" :class="{ verified: x.entry.verified, changed: changed.includes(x.key) }">
        <header class="entry-head">
          <div class="entry-title">
            <h2>{{ productName(x.productId) }}<template v-if="x.pokemon">・{{ pokemonName(x.pokemon) }}</template></h2>
            <div class="entry-tags">
              <code>{{ x.key }}</code>
              <span v-if="isNew(x)" class="tag new">新建</span>
              <span v-if="changed.includes(x.key)" class="tag edit">已修改</span>
              <span v-if="emptyCells(x.entry)" class="tag warn">{{ emptyCells(x.entry) }} 格未填</span>
              <a v-if="officialUrl(x.productId)" :href="officialUrl(x.productId)" target="_blank" rel="noopener" class="link">官方商品頁</a>
            </div>
          </div>
          <label class="check" :class="{ disabled: emptyCells(x.entry) > 0 }">
            <input type="checkbox" :checked="x.entry.verified" :disabled="emptyCells(x.entry) > 0"
                   @change="mark(x.key, $event.target.checked)">
            已確認
          </label>
        </header>

        <p v-if="x.entry.sameAs" class="note">
          這款沒有自己的晶片板，內容是 {{ x.entry.sameAs.map(productName).join('、') }} 的合計。
        </p>

        <div v-else class="entry-body">
          <div class="ref">
            <a v-if="x.entry.photo" :href="photoUrl(x.entry)" target="_blank" rel="noopener" title="開啟原尺寸">
              <img :src="photoUrl(x.entry)" :alt="`${productName(x.productId)} 的內容物照片`" loading="lazy">
            </a>
            <img v-else-if="x.pokemon && diceThumb(x.productId, x.pokemon)" class="dice" :src="diceThumb(x.productId, x.pokemon)" :alt="`${pokemonName(x.pokemon)} 的角色骰`" loading="lazy">
            <img v-else-if="productImage(x.productId)" :src="productImage(x.productId)" :alt="productName(x.productId)" loading="lazy">
            <p v-if="!x.entry.photo" class="ref-note">沒有晶片板照片，請對照官方商品頁或實物。</p>
          </div>

          <div class="cells">
            <section v-if="x.entry.fixed" class="group">
              <h3>固定面</h3>
              <div class="fixed">
                <div v-for="g in ['convex', 'concave']" :key="g" class="fixed-col">
                  <span class="col-label">{{ g === 'convex' ? '凸面（草火水雷鋼）' : '凹面（惡鬥超空）' }}</span>
                  <div class="cell-row">
                    <button v-for="(t, i) in x.entry.fixed[g]" :key="i" type="button" class="cell"
                            :class="[t ? `t-${t}` : 'blank', { on: isSlot(x.key, g, i) }]"
                            :style="t ? { background: TYPE_COLORS[t] } : null"
                            :aria-pressed="isSlot(x.key, g, i)"
                            :aria-label="`${groupLabel[g]} 第 ${i + 1} 個：${t ? TYPE_LABELS[t] : '未填'}`"
                            @click="pick(x.key, g, i)">{{ t ? TYPE_LABELS[t] : '?' }}</button>
                  </div>
                </div>
              </div>
            </section>

            <section class="group">
              <h3>雙能量晶片（{{ x.entry.double.length }} 片）</h3>
              <div class="cell-row">
                <span v-for="(c, i) in x.entry.double" :key="i" class="pair">
                  <button v-for="h in [0, 1]" :key="h" type="button" class="cell half"
                          :class="[c[h] ? '' : 'blank', { on: isSlot(x.key, 'double', i, h) }]"
                          :style="c[h] ? { background: TYPE_COLORS[c[h]] } : null"
                          :aria-pressed="isSlot(x.key, 'double', i, h)"
                          :aria-label="`雙能量 第 ${i + 1} 片 ${h ? '右' : '左'}半：${c[h] ? TYPE_LABELS[c[h]] : '未填'}`"
                          @click="pick(x.key, 'double', i, h)">{{ c[h] ? TYPE_LABELS[c[h]] : '?' }}</button>
                </span>
              </div>
            </section>

            <section class="group">
              <h3>單能量晶片（{{ x.entry.single.length }} 片）</h3>
              <div class="cell-row">
                <button v-for="(t, i) in x.entry.single" :key="i" type="button" class="cell"
                        :class="[t ? '' : 'blank', { on: isSlot(x.key, 'single', i) }]"
                        :style="t ? { background: TYPE_COLORS[t] } : null"
                        :aria-pressed="isSlot(x.key, 'single', i)"
                        :aria-label="`單能量 第 ${i + 1} 片：${t ? TYPE_LABELS[t] : '未填'}`"
                        @click="pick(x.key, 'single', i)">{{ t ? TYPE_LABELS[t] : '?' }}</button>
              </div>
            </section>

            <div v-if="slot?.key === x.key" class="palette" role="group" aria-label="選擇能量">
              <span class="palette-label">{{ groupLabel[slot.group] }}第 {{ slot.index + 1 }} {{ slot.group === 'double' ? `片${slot.half ? '右' : '左'}半` : (slot.group === 'single' ? '片' : '個') }}：</span>
              <button v-for="(t, n) in ENERGY_TYPES" :key="t" type="button" class="swatch"
                      :disabled="!allowed.includes(t)" :style="{ background: TYPE_COLORS[t] }"
                      :title="`${TYPE_LABELS[t]}（${n + 1}）`" @click="setType(t)">
                {{ TYPE_LABELS[t] }}<small>{{ n + 1 }}</small>
              </button>
              <button type="button" class="link-btn" @click="slot = null">完成</button>
            </div>

            <p v-if="typeTotals(x.entry).length" class="totals">
              晶片合計：
              <span v-for="[t, n] in typeTotals(x.entry)" :key="t" class="total">
                <i :style="{ background: TYPE_COLORS[t] }"></i>{{ TYPE_LABELS[t] }} {{ n }}
              </span>
            </p>
          </div>
        </div>
      </article>

      <div class="save-bar" role="region" aria-label="存檔">
        <div class="save-info">
          <strong>{{ changed.length ? `${changed.length} 筆有修改` : (fromDb ? '沒有修改' : '尚未存進資料庫') }}</strong>
          <span v-if="problems.length" class="warn" :title="problems.join('\n')">還有 {{ problems.length }} 個問題要先處理（{{ problems[0] }}{{ problems.length > 1 ? '…' : '' }}）</span>
          <span v-else-if="saveError" class="bad" role="alert">{{ saveError }}</span>
          <span v-else-if="saveDone" class="ok" role="status">{{ saveDone }}</span>
        </div>
        <div class="save-actions">
          <button type="button" class="btn-ghost" @click="download">下載 JSON</button>
          <button type="button" class="btn-ghost" :disabled="!changed.length || saving" @click="reset">還原</button>
          <button type="button" class="btn-primary" :disabled="saving || problems.length > 0 || (fromDb && !changed.length)" @click="save">
            {{ saving ? '存檔中…' : '存進資料庫' }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped src="./adminPage.css"></style>
<style scoped>
.chips-page { max-width: 1120px; padding-bottom: 140px; }
.page-title { margin-bottom: 8px; }
.lead { margin: 0 0 20px; font-size: var(--fs-sm); color: var(--text-muted); line-height: 1.7; }

.banner {
  display: flex; align-items: flex-start; gap: 8px;
  margin-bottom: 12px; padding: 10px 14px;
  border-radius: var(--radius-sm); font-size: var(--fs-sm); line-height: 1.6;
  color: var(--text-primary);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
}
.banner.warn { background: color-mix(in srgb, var(--warning) 10%, transparent); border-color: color-mix(in srgb, var(--warning) 35%, transparent); }
.banner .material-symbols-rounded { font-size: 20px; }

.summary { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin: 16px 0; }
.stat { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.stat-label { font-size: var(--fs-xs); color: var(--text-muted); }
.stat-val { font-size: var(--fs-xl); font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.stat-val.ok, .ok { color: var(--success); }
.stat-val.warn, .warn { color: var(--warning); }
.bad { color: var(--danger); }
.stat-time { font-size: var(--fs-sm); color: var(--text-primary); margin-top: 4px; }

.tabs { display: flex; gap: 6px; margin-bottom: 14px; }
.tabs button {
  padding: 7px 14px; border-radius: var(--radius-pill); font: inherit; font-size: var(--fs-sm); font-weight: 600;
  border: 1px solid var(--border); background: transparent; color: var(--text-secondary); cursor: pointer;
}
.tabs button.on { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
.empty { padding: 32px; text-align: center; color: var(--text-muted); background: var(--bg-card); border: 1px dashed var(--border); border-radius: var(--radius-md); }

.entry {
  margin-bottom: 14px; padding: 16px 18px;
  background: var(--bg-card); border: 1px solid var(--border); border-left: 4px solid var(--warning);
  border-radius: var(--radius-md);
}
.entry.verified { border-left-color: var(--success); }
.entry.changed { box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent); }
.entry-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.entry-title h2 { margin: 0 0 4px; font-size: var(--fs-md); color: var(--text-primary); }
.entry-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: var(--fs-xs); }
.entry-tags code { padding: 1px 6px; border: 1px solid var(--border); border-radius: var(--radius-xs); color: var(--text-muted); background: var(--bg-glass); }
.tag { padding: 1px 8px; border-radius: var(--radius-pill); font-weight: 700; }
.tag.new { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
.tag.edit { color: var(--accent); border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent); }
.tag.warn { color: var(--warning); background: color-mix(in srgb, var(--warning) 14%, transparent); }
.check {
  display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0;
  padding: 6px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm);
  font-size: var(--fs-sm); font-weight: 700; color: var(--text-primary); cursor: pointer;
}
.check input { width: 18px; height: 18px; }
.check.disabled { opacity: 0.5; cursor: not-allowed; }

.entry-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 18px; align-items: start; }
.ref a, .ref img { display: block; }
.ref img { width: 100%; height: auto; border-radius: var(--radius-sm); background: #fff; }
.ref img.dice { width: 140px; height: 140px; object-fit: contain; }
.ref-note { margin: 6px 0 0; font-size: var(--fs-xs); color: var(--text-muted); }

.cells { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.group h3 { margin: 0 0 6px; font-size: var(--fs-sm); color: var(--text-secondary); }
.fixed { display: flex; flex-wrap: wrap; gap: 18px; }
.fixed-col { display: flex; flex-direction: column; gap: 4px; }
.col-label { font-size: var(--fs-xs); color: var(--text-muted); }
.cell-row { display: flex; flex-wrap: wrap; gap: 6px; }
.cell {
  width: 38px; height: 38px; border-radius: 8px; border: 2px solid transparent;
  font: inherit; font-size: var(--fs-sm); font-weight: 800; color: #fff; cursor: pointer;
  text-shadow: 0 1px 1px rgba(0, 0, 0, 0.35);
}
.cell.blank { background: transparent; border: 2px dashed var(--border); color: var(--text-muted); text-shadow: none; }
.cell.on { outline: 3px solid var(--accent); outline-offset: 2px; }
.cell:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.pair { display: inline-flex; gap: 1px; padding: 2px; border-radius: 10px; background: var(--bg-glass); border: 1px solid var(--border); }
.cell.half { width: 30px; }
.pair .cell.half:first-child { border-radius: 8px 2px 2px 8px; }
.pair .cell.half:last-child { border-radius: 2px 8px 8px 2px; }

.palette {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 10px 12px; border-radius: var(--radius-sm);
  background: var(--bg-glass); border: 1px solid var(--accent);
}
.palette-label { flex-basis: 100%; font-size: var(--fs-xs); font-weight: 700; color: var(--text-secondary); }
.swatch {
  position: relative; width: 42px; height: 36px; border: none; border-radius: 8px;
  font: inherit; font-weight: 800; color: #fff; cursor: pointer; text-shadow: 0 1px 1px rgba(0, 0, 0, 0.35);
}
.swatch small { position: absolute; right: 3px; bottom: 1px; font-size: 9px; opacity: 0.85; }
.swatch:disabled { opacity: 0.2; cursor: not-allowed; }
.link-btn { margin-left: auto; border: none; background: none; color: var(--accent); font: inherit; font-size: var(--fs-sm); cursor: pointer; }

.totals { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
.total { display: inline-flex; align-items: center; gap: 4px; color: var(--text-primary); font-weight: 700; }
.total i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }

.save-bar {
  /* 後台主欄 overflow-x: hidden，sticky 不會生效，所以固定在視窗底部（左邊讓出側欄） */
  position: fixed; bottom: 12px; left: calc(220px + 32px); right: 32px; z-index: 5;
  max-width: 1120px;
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
  margin-top: 16px; padding: 12px 16px;
  background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-md);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
}
.save-info { display: flex; flex-direction: column; gap: 2px; font-size: var(--fs-sm); color: var(--text-primary); min-width: 0; }
.save-info span { font-size: var(--fs-xs); overflow-wrap: anywhere; }
.save-actions { display: flex; gap: 8px; }
.btn-primary, .btn-ghost {
  padding: 9px 16px; border-radius: var(--radius-sm); font: inherit; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; white-space: nowrap;
}
.btn-primary { border: 1px solid var(--accent); background: var(--accent); color: var(--on-accent); }
.btn-ghost { border: 1px solid var(--border); background: transparent; color: var(--text-primary); }
.btn-primary:disabled, .btn-ghost:disabled { opacity: 0.45; cursor: not-allowed; }

@media (max-width: 768px) {
  .save-bar { left: 12px; right: 12px; }
}
@media (max-width: 760px) {
  .entry-body { grid-template-columns: 1fr; }
  .ref img:not(.dice) { max-height: 280px; object-fit: contain; }
  .entry-head { flex-direction: column; }
  .save-actions { width: 100%; }
  .save-actions > button { flex: 1; }
}
</style>
