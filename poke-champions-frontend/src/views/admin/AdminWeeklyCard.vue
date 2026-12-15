<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { vgcMetaApi } from '../../api/vgcMeta'
import { loadItemArt, loadPokemonArt, saveImageBlob } from '../../utils/shareCardImage'
import { buildWeeklyChangesHtml, WEEKLY_CHANGES_LANGS, WEEKLY_CHANGES_WIDTH } from '../../utils/weeklyChangesCard'

// 每週「配招變化」資訊圖：讀 /api/meta/ranked/changes，預覽中文／日文版並下載 PNG
const LANG_LABELS = { zh: '中文', ja: '日文' }
const form = ref({ battleMode: 'double', days: 7, top: 30, threshold: 5, limit: 6 })
const lang = ref('zh')
const data = ref(null)
const html = ref('')
const loading = ref(false)
const rendering = ref(false)
const error = ref('')
const frame = ref(null)
const frameHeight = ref(1350)
// 預覽依外框寬度等比例縮小（不超過原尺寸）；用 transform 縮放，畫面不會失真，下載的 PNG 仍是原尺寸
const previewBox = ref(null)
const previewScale = ref(0.5)
let resizeObserver = null
function updateScale() {
  const w = previewBox.value?.clientWidth
  if (w) previewScale.value = Math.min(1, w / WEEKLY_CHANGES_WIDTH)
}
onMounted(() => {
  resizeObserver = new ResizeObserver(updateScale)
  watch(previewBox, (el, old) => {
    if (old) resizeObserver.unobserve(old)
    if (el) {
      resizeObserver.observe(el)
      updateScale()
    }
  }, { immediate: true })
})
onBeforeUnmount(() => resizeObserver?.disconnect())

/**
 * 把圖縮到 max 像素內再轉回 data URL。官方立繪原圖一張數百 KB，
 * 二十幾張塞進同一頁時 Safari 匯出會直接漏掉圖片，縮小後就穩定了。
 */
function shrink(dataUrl, max) {
  if (!dataUrl) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const ratio = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      try {
        resolve(canvas.toDataURL('image/png'))
      } catch {
        resolve(dataUrl)
      }
    }
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

const art = {
  species: async (s) => (s?.nationalDexNumber
    ? shrink(await loadPokemonArt({
      nationalDexNumber: s.nationalDexNumber, formId: s.formId, apiName: s.speciesId, isMega: s.mega,
    }), 192)
    : null),
  item: async (it) => (it?.id ? shrink(await loadItemArt(it.id), 96) : null),
}

// 內容實際高度（不用 scrollHeight：iframe 比內容高時會把多出的空白也算進去）
const contentHeight = (doc) => Math.ceil(doc.body.getBoundingClientRect().height)

const summary = computed(() => {
  const d = data.value
  if (!d) return ''
  const day = (iso) => new Date(iso).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })
  return `${day(d.base.computedAt)} → ${day(d.current.computedAt)}・比較了 ${d.comparedSpecies ?? '—'} 隻・`
    + `招式 ▲${d.moves?.totalUp ?? 0} ▼${d.moves?.totalDown ?? 0}・道具 ▲${d.items?.totalUp ?? 0} ▼${d.items?.totalDown ?? 0}`
})

async function rebuild() {
  if (!data.value) return
  html.value = await buildWeeklyChangesHtml(data.value, lang.value, art)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const { data: body } = await vgcMetaApi.getRankedChanges(form.value)
    if (!body?.current) {
      data.value = null
      html.value = ''
      error.value = body?.message || '沒有可比較的資料'
      return
    }
    data.value = body
    await rebuild()
  } catch (e) {
    console.error('Failed to load ranked changes', e)
    error.value = '讀取失敗，請稍後再試'
  } finally {
    loading.value = false
  }
}

async function loadSample() {
  error.value = ''
  data.value = (await import('../../../scripts/weekly-changes/sample-changes.json')).default
  await rebuild()
}

async function switchLang(l) {
  lang.value = l
  await rebuild()
}

function onFrameLoad() {
  const doc = frame.value?.contentDocument
  if (doc?.body) frameHeight.value = contentHeight(doc)
}

async function download() {
  if (!data.value) return
  const l = lang.value
  rendering.value = true
  error.value = ''
  try {
    const doc = frame.value.contentDocument
    await doc.fonts?.ready
    const height = contentHeight(doc)
    const { default: html2canvas } = await import('html2canvas')
    const shoot = (foreignObjectRendering) => html2canvas(doc.body, {
      scale: 1,
      width: WEEKLY_CHANGES_WIDTH,
      height,
      windowWidth: WEEKLY_CHANGES_WIDTH,
      windowHeight: height,
      backgroundColor: '#f7f4f6',
      // foreignObject 交給瀏覽器自己排版，漸層、陰影、CJK 標點才會和預覽一致；
      // 有些瀏覽器（Safari）會把這種 canvas 視為受污染而無法匯出，就改用 html2canvas 自己畫
      foreignObjectRendering,
      logging: false,
    })
    const toBlob = (canvas) => new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png')
    })
    let blob
    try {
      // Safari 第一次把 SVG（foreignObject）畫到 canvas 時常常還沒解碼裡面的圖，寶可夢圖會整排空白；
      // 先畫一次暖機，第二次才拿來輸出
      await shoot(true)
      blob = await toBlob(await shoot(true))
    } catch (e) {
      console.warn('foreignObject render failed, falling back', e)
      blob = await toBlob(await shoot(false))
    }
    const stamp = String(data.value.current.computedAt).slice(0, 10)
    await saveImageBlob(blob, `${data.value.battleMode}-${stamp}-${l}.png`)
  } catch (e) {
    console.error('Failed to render weekly card', e)
    error.value = '產圖失敗，請再試一次'
  } finally {
    rendering.value = false
  }
}
</script>

<template>
  <div>
    <h1 class="page-title">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">image</span>
      週報產圖
    </h1>

    <section class="section">
      <div class="section-head"><h2>排位配招變化</h2></div>
      <div class="panel controls">
        <label>對戰
          <select v-model="form.battleMode">
            <option value="double">雙打</option>
            <option value="single">單打</option>
          </select>
        </label>
        <label>往回天數 <input v-model.number="form.days" type="number" min="1" max="13"></label>
        <label>排名前 <input v-model.number="form.top" type="number" min="1" max="50"></label>
        <label>門檻（百分點） <input v-model.number="form.threshold" type="number" min="1" max="50" step="0.5"></label>
        <label>每欄筆數 <input v-model.number="form.limit" type="number" min="1" max="20"></label>
        <button class="btn primary" :disabled="loading" @click="load">{{ loading ? '讀取中…' : '產生' }}</button>
        <button class="btn" :disabled="loading" @click="loadSample">範例資料</button>
      </div>
      <p class="note">
        資料來源是 Battle Data 每日排位快照，只保留 14 天，所以最多往回 13 天。只出現在其中一週的招式／道具會顯示「榜外」。
      </p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </section>

    <section v-if="data" class="section">
      <div class="section-head">
        <h2>預覽</h2>
        <div class="actions">
          <button
            v-for="l in WEEKLY_CHANGES_LANGS"
            :key="l"
            :class="['btn', { primary: lang === l }]"
            @click="switchLang(l)"
          >{{ LANG_LABELS[l] }}</button>
          <button class="btn primary" :disabled="rendering" @click="download()">
            {{ rendering ? '產圖中…' : `下載 ${LANG_LABELS[lang]} PNG` }}
          </button>
        </div>
      </div>
      <p class="note">{{ summary }}</p>
      <div ref="previewBox" class="preview" :style="{ height: `${frameHeight * previewScale}px` }">
        <iframe
          ref="frame"
          :srcdoc="html"
          title="週報預覽"
          :style="{ width: `${WEEKLY_CHANGES_WIDTH}px`, height: `${frameHeight}px`, transform: `scale(${previewScale})` }"
          @load="onFrameLoad"
        />
      </div>
    </section>
  </div>
</template>

<style scoped src="./adminPage.css"></style>
<style scoped>
.controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; padding: 16px 20px; }
.controls label { display: flex; flex-direction: column; gap: 4px; font-size: var(--fs-sm); color: var(--text-muted); }
.controls input, .controls select {
  width: 110px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm, 6px);
  background: var(--bg-card); color: var(--text-primary);
}
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.btn {
  padding: 8px 14px; border: 1px solid var(--border); border-radius: var(--radius-sm, 6px);
  background: var(--bg-card); color: var(--text-primary); font-size: var(--fs-sm); cursor: pointer;
}
.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn:disabled { opacity: .6; cursor: default; }
.preview { overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius-md); width: 100%; max-width: 600px; box-sizing: border-box; }
.preview iframe { border: 0; transform-origin: 0 0; display: block; }
</style>
