<script setup>
// 晶片資料的人工確認頁。只在本機開發環境存在（正式建置不會註冊這個路由），
// 所以文字直接寫繁體中文，沒有放進語系檔。
// 用法：對照左邊的官方照片檢查右邊抄錄的結果，有錯就點那一格再點下面的能量改掉，
// 沒問題就勾「已確認」，最後按「寫回檔案」存進 src/data/chips.json。
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import EnergyPip from '../components/EnergyPip.vue'
import EnergyFace from '../components/EnergyFace.vue'
import PkButton from '../components/ui/PkButton.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'
import { ENERGY_TYPES, CONVEX_TYPES, CONCAVE_TYPES } from '../engine/index.js'
import { typeTotals, resolveChips } from '../game/chips.js'
import source from '../data/chips.json'

const { locale } = useI18n()
const text = usePlakoroText()
const { productName } = useProductName()

const draft = reactive(structuredClone(source))
const ids = Object.keys(draft.products)
// 探險盒組：盒內隨機一隻，每一隻附的晶片各自一筆，各自確認（代號是「商品:寶可夢」）
const packItems = Object.entries(draft.randomPacks ?? {}).flatMap(([productId, pack]) =>
  Object.keys(pack.contents).map((pokemon) => ({ key: `${productId}:${pokemon}`, productId, pokemon })))
/** 代號對應到草稿裡的那一筆資料 */
const entryOf = (key) => {
  if (!key.includes(':')) return draft.products[key]
  const [productId, pokemon] = key.split(':')
  return draft.randomPacks[productId].contents[pokemon]
}
const allKeys = [...ids, ...packItems.map((x) => x.key)]
const photoUrl = (p) => `${import.meta.env.BASE_URL}images/products/${p.photo}`
const columns = 3 // 晶片板上一列 3 片，照同樣的排法顯示才好對照

/** 目前選中的格子：{ id, group: 'convex'|'concave'|'double'|'single', index, half } */
const slot = ref(null)
const isSlot = (id, group, index, half = 0) =>
  !!slot.value && slot.value.id === id && slot.value.group === group && slot.value.index === index && slot.value.half === half
const pick = (id, group, index, half = 0) => (slot.value = isSlot(id, group, index, half) ? null : { id, group, index, half })
const allowed = computed(() => {
  if (!slot.value) return []
  if (slot.value.group === 'convex') return CONVEX_TYPES
  if (slot.value.group === 'concave') return CONCAVE_TYPES
  return ENERGY_TYPES
})

function setType(type) {
  const s = slot.value
  if (!s || !allowed.value.includes(type)) return
  const p = entryOf(s.id)
  if (s.group === 'convex' || s.group === 'concave') p.fixed[s.group][s.index] = type
  else if (s.group === 'single') p.single[s.index] = type
  else p.double[s.index][s.half] = type
  // 改過內容就要重新確認
  p.verified = false
  dirty.value = true
}

// 寫回檔案後，開發伺服器偵測到資料檔變動會重新載入整頁；
// 先把「剛存好」和捲動位置記下來，重新載入後接回原本的位置並顯示結果
const SAVED_KEY = 'plakoro-chip-review-saved'
const dirty = ref(false)
const status = ref('')
onMounted(() => {
  const saved = sessionStorage.getItem(SAVED_KEY)
  if (!saved) return
  sessionStorage.removeItem(SAVED_KEY)
  status.value = '已寫回 src/data/chips.json。'
  nextTick(() => window.scrollTo({ top: Number(saved) || 0 }))
})
const saving = ref(false)
function mark(id, value) {
  entryOf(id).verified = value
  dirty.value = true
}
const verifiedCount = computed(() => allKeys.filter((key) => entryOf(key).verified).length)
const totals = (id) => typeTotals(resolveChips(id, draft.products)).map(([type, n]) => ({ type, n }))

async function save() {
  saving.value = true
  status.value = ''
  try {
    // 重新載入可能比回應更早發生，所以先記下來；失敗時再清掉
    sessionStorage.setItem(SAVED_KEY, String(window.scrollY))
    const res = await fetch(`${import.meta.env.BASE_URL}__review/chips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    })
    const body = await res.json()
    if (!body.ok) throw new Error(body.error || `HTTP ${res.status}`)
    dirty.value = false
    status.value = '已寫回 src/data/chips.json。'
  } catch (e) {
    sessionStorage.removeItem(SAVED_KEY)
    status.value = `寫入失敗：${e.message}`
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="container rv" lang="zh-TW">
    <header>
      <RouterLink :to="{ name: 'chips', params: { locale } }" class="rv__back">← 回到晶片搜尋器</RouterLink>
      <h1 class="rv__title">晶片資料確認</h1>
      <p class="rv__desc">
        這一頁只在本機開發環境出現。請對照官方照片檢查每款商品抄錄的固定面與晶片：有錯就點那一格，再點下方的能量類型修正；確認無誤後勾選「已確認」。最後按「寫回檔案」。
      </p>
      <p class="rv__desc">照片上的排列順序：晶片板由左到右、由上到下；上半是雙能量晶片、下半是單能量晶片。固定面框架左排是凸面、右排是凹面。</p>
    </header>

    <div class="rv__bar">
      <span class="rv__progress" role="status">已確認 {{ verifiedCount }} ／ {{ allKeys.length }} 筆</span>
      <span v-if="status" class="rv__status" role="status">{{ status }}</span>
      <PkButton variant="primary" :disabled="!dirty || saving" @click="save">{{ saving ? '寫入中…' : '寫回檔案' }}</PkButton>
    </div>

    <div class="rv__palette" role="group" aria-label="選擇能量類型">
      <span class="rv__palette-label">{{ slot ? '點一個能量來修改選中的格子' : '先點右邊任何一格' }}</span>
      <button v-for="type in ENERGY_TYPES" :key="type" type="button" class="rv__type" :disabled="!allowed.includes(type)" :aria-label="text.typeLabel(type)" @click="setType(type)">
        <EnergyPip :type="type" size="lg" />
      </button>
    </div>

    <article v-for="id in ids" :key="id" class="rv__item" :class="{ 'rv__item--ok': draft.products[id].verified }">
      <header class="rv__item-head">
        <h2 class="rv__name">{{ productName(id) }} <span class="rv__id">{{ id }}</span></h2>
        <label class="rv__check">
          <input type="checkbox" :checked="draft.products[id].verified" @change="mark(id, $event.target.checked)">
          已確認
        </label>
      </header>

      <p v-if="draft.products[id].sameAs" class="rv__desc">
        這款沒有自己的晶片板照片，內容是 {{ draft.products[id].sameAs.map(productName).join('、') }} 三盒的合計。請確認官方有這樣標示後再勾選。
      </p>

      <div v-else class="rv__grid">
        <a class="rv__photo" :href="photoUrl(draft.products[id])" target="_blank" rel="noopener" title="點擊開啟原尺寸">
          <img :src="photoUrl(draft.products[id])" :alt="`${productName(id)} 的官方內容物照片`" loading="lazy" width="1200" height="1200">
        </a>

        <div class="rv__data">
          <section>
            <h3 class="rv__h3">固定面</h3>
            <div class="rv__fixed">
              <div v-for="group in ['convex', 'concave']" :key="group" class="rv__col">
                <span class="rv__col-label">{{ group === 'convex' ? '凸面（左排）' : '凹面（右排）' }}</span>
                <button
                  v-for="(type, i) in draft.products[id].fixed[group]"
                  :key="i"
                  type="button"
                  class="rv__cell"
                  :class="{ 'rv__cell--on': isSlot(id, group, i) }"
                  :aria-pressed="isSlot(id, group, i)"
                  :aria-label="`${group === 'convex' ? '凸面' : '凹面'} 第 ${i + 1} 個：${text.typeLabel(type)}`"
                  @click="pick(id, group, i)"
                >
                  <EnergyFace :energies="[type]" size="lg" />
                </button>
              </div>
            </div>
          </section>

          <section>
            <h3 class="rv__h3">雙能量晶片（{{ draft.products[id].double.length }} 片）</h3>
            <div class="rv__sheet" :style="{ gridTemplateColumns: `repeat(${columns}, auto)` }">
              <span v-for="(chip, i) in draft.products[id].double" :key="i" class="rv__cell rv__cell--double" :class="{ 'rv__cell--on': slot?.id === id && slot.group === 'double' && slot.index === i }">
                <EnergyFace
                  :energies="chip"
                  size="lg"
                  halves
                  :selected-half="slot?.id === id && slot.group === 'double' && slot.index === i ? slot.half : null"
                  :label="`雙能量 第 ${i + 1} 片`"
                  @pick-half="(h) => pick(id, 'double', i, h)"
                />
              </span>
            </div>
          </section>

          <section>
            <h3 class="rv__h3">單能量晶片（{{ draft.products[id].single.length }} 片）</h3>
            <div class="rv__sheet" :style="{ gridTemplateColumns: `repeat(${columns}, auto)` }">
              <button
                v-for="(type, i) in draft.products[id].single"
                :key="i"
                type="button"
                class="rv__cell"
                :class="{ 'rv__cell--on': isSlot(id, 'single', i) }"
                :aria-pressed="isSlot(id, 'single', i)"
                :aria-label="`單能量 第 ${i + 1} 片：${text.typeLabel(type)}`"
                @click="pick(id, 'single', i)"
              >
                <EnergyFace :energies="[type]" size="lg" />
              </button>
            </div>
          </section>

          <p class="rv__totals">
            合計：
            <span v-for="x in totals(id)" :key="x.type" class="rv__total"><EnergyPip :type="x.type" size="sm" />{{ x.n }}</span>
          </p>
        </div>
      </div>
    </article>

    <h2 v-if="packItems.length" class="rv__section">探險盒組（盒內隨機一隻，每一隻附的晶片各自確認）</h2>
    <p v-if="packItems.length" class="rv__desc">
      這幾筆沒有官方的晶片板照片可以對照，資料來自玩家整理的 pla-koro.com。請對照手邊的實物或其他可靠來源；每盒是 2 片雙能量、2 片單能量，沒有能量骰所以沒有固定面。
    </p>
    <article v-for="x in packItems" :key="x.key" class="rv__item" :class="{ 'rv__item--ok': entryOf(x.key).verified }">
      <header class="rv__item-head">
        <h2 class="rv__name">{{ productName(x.productId) }}・{{ text.pokemonLabel(x.pokemon) }} <span class="rv__id">{{ x.key }}</span></h2>
        <label class="rv__check">
          <input type="checkbox" :checked="entryOf(x.key).verified" @change="mark(x.key, $event.target.checked)">
          已確認
        </label>
      </header>
      <div class="rv__pack">
        <img class="rv__pack-img" :src="text.pokemonImage(x.pokemon)" :alt="`${text.pokemonLabel(x.pokemon)} 的角色骰`" loading="lazy" width="120" height="120">
        <div class="rv__data">
          <section>
            <h3 class="rv__h3">雙能量晶片（{{ entryOf(x.key).double.length }} 片）</h3>
            <div class="rv__sheet" :style="{ gridTemplateColumns: `repeat(${columns}, auto)` }">
              <span v-for="(chip, i) in entryOf(x.key).double" :key="i" class="rv__cell rv__cell--double" :class="{ 'rv__cell--on': slot?.id === x.key && slot.group === 'double' && slot.index === i }">
                <EnergyFace
                  :energies="chip"
                  size="lg"
                  halves
                  :selected-half="slot?.id === x.key && slot.group === 'double' && slot.index === i ? slot.half : null"
                  :label="`雙能量 第 ${i + 1} 片`"
                  @pick-half="(h) => pick(x.key, 'double', i, h)"
                />
              </span>
            </div>
          </section>
          <section>
            <h3 class="rv__h3">單能量晶片（{{ entryOf(x.key).single.length }} 片）</h3>
            <div class="rv__sheet" :style="{ gridTemplateColumns: `repeat(${columns}, auto)` }">
              <button
                v-for="(type, i) in entryOf(x.key).single"
                :key="i"
                type="button"
                class="rv__cell"
                :class="{ 'rv__cell--on': isSlot(x.key, 'single', i) }"
                :aria-pressed="isSlot(x.key, 'single', i)"
                :aria-label="`單能量 第 ${i + 1} 片：${text.typeLabel(type)}`"
                @click="pick(x.key, 'single', i)"
              >
                <EnergyFace :energies="[type]" size="lg" />
              </button>
            </div>
          </section>
        </div>
      </div>
    </article>
  </div>
</template>

<style scoped>
.rv { display: flex; flex-direction: column; gap: 16px; }
.rv__back { font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.rv__title { margin-top: 6px; font-size: var(--fs-title); }
.rv__desc { margin-top: 6px; font-size: var(--fs-md); line-height: 1.7; color: var(--text-secondary); }

.rv__bar, .rv__palette { position: sticky; z-index: 3; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; background: var(--bg-secondary); border: 1px solid var(--border-light); border-radius: var(--radius-sm); }
.rv__bar { top: 58px; }
.rv__palette { top: 122px; }
.rv__progress { font-weight: 800; }
.rv__status { flex: 1; font-size: var(--fs-md); color: var(--text-secondary); }
.rv__bar :deep(.pk-btn) { margin-left: auto; }
.rv__palette-label { flex-basis: 100%; font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.rv__type { padding: 3px; background: transparent; border: 1px solid var(--border); border-radius: var(--radius-xs); cursor: pointer; }
.rv__type:disabled { opacity: 0.3; cursor: not-allowed; }
.rv__type:focus-visible, .rv__cell:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.rv__item { padding: 14px; background: var(--bg-card); border: 2px solid var(--border); border-radius: var(--radius); }
.rv__item--ok { border-color: var(--success); }
.rv__item-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.rv__name { font-size: var(--fs-lg); }
.rv__id { font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); }
.rv__check { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 10px; font-weight: 800; cursor: pointer; border: 1px solid var(--border-light); border-radius: var(--radius-sm); }
.rv__check input { width: 20px; height: 20px; }

.rv__section { margin-top: 8px; font-size: var(--fs-xl); }
.rv__pack { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 16px; }
.rv__pack-img { width: 120px; height: 120px; object-fit: contain; background: #fff; border-radius: var(--radius-sm); }
.rv__grid { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.rv__photo { display: block; background: #fff; border-radius: var(--radius-sm); overflow: hidden; }
.rv__photo img { display: block; width: 100%; height: auto; }
.rv__data { display: flex; flex-direction: column; gap: 14px; }
.rv__h3 { margin-bottom: 6px; font-size: var(--fs-md); }
.rv__fixed { display: flex; gap: 20px; }
.rv__col { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.rv__col-label { font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); }
.rv__sheet { display: inline-grid; gap: 6px; }
.rv__cell { display: inline-flex; padding: 4px; background: transparent; border: 2px solid transparent; border-radius: 10px; cursor: pointer; }
.rv__cell--double { cursor: default; }
.rv__cell--on { border-color: var(--accent); background: var(--accent-soft); }
.rv__totals { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: var(--fs-md); color: var(--text-secondary); }
.rv__total { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; }

@media (max-width: 760px) {
  .rv__grid { grid-template-columns: 1fr; }
  .rv__bar, .rv__palette { position: static; }
}
</style>
