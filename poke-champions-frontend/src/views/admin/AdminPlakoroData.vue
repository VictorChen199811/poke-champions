<script setup>
import { computed, onMounted, ref } from 'vue'
import { fetchSyncStatus, SYNC_WORKFLOW_URL } from '../../api/plakoroGithub'
import { adminApi } from '../../api/adminApi'
import { dataTodos } from '../../utils/plakoroDataStatus'
import products from '../../../../plakoro-battle/src/data/products.json'
import bundledChips from '../../../../plakoro-battle/src/data/chips.json'
import dice from '../../../../plakoro-battle/src/data/dice.json'
import faq from '../../../../plakoro-battle/src/data/faq.json'
import faqZh from '../../../../plakoro-battle/src/data/faq.zh-TW.json'
import faqEn from '../../../../plakoro-battle/src/data/faq.en.json'

const LOCALES = { 'zh-TW': '繁體中文', en: '英文' }
const datasets = [
  { label: '商品', count: products.products.length, at: products.fetchedAt },
  { label: '角色骰', count: dice.dice.length, at: dice.fetchedAt },
  { label: '規則 Q&A', count: faq.items.length, at: faq.fetchedAt },
]
// 晶片構成以資料庫為準；資料庫還沒有資料或讀不到時，才用網站打包的版本
const chips = ref(bundledChips)
const chipsSource = ref('loading') // loading | db | bundled | error
const todos = computed(() => dataTodos({ products, chips: chips.value, faq, faqTranslations: { 'zh-TW': faqZh, en: faqEn } }))
onMounted(async () => {
  try {
    const { data } = await adminApi.getPlakoroChips()
    if (data?.empty) {
      chipsSource.value = 'bundled'
    } else {
      chips.value = data
      chipsSource.value = 'db'
    }
  } catch (e) {
    console.error('Failed to load chips from DB', e)
    chipsSource.value = 'error'
  }
})

const sync = ref(null)
const syncError = ref(false)
onMounted(async () => {
  try {
    sync.value = await fetchSyncStatus()
  } catch (e) {
    console.error('Failed to load sync status', e)
    syncError.value = true
  }
})

const time = (iso) => new Date(iso).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })
const runs = computed(() => sync.value.runs.map((r) => ({
  ...r,
  ...(r.status !== 'completed' ? { text: '執行中', tone: 'warn' }
    : r.conclusion === 'success' ? { text: '成功', tone: 'ok' }
      : r.conclusion === 'failure' ? { text: '失敗', tone: 'bad' } : { text: r.conclusion, tone: 'warn' }),
})))
</script>

<template>
  <div>
    <h1 class="page-title">
      <span translate="no" class="material-symbols-rounded" aria-hidden="true">sync</span>
      PLAKORO 官方資料
    </h1>

    <section class="section">
      <div class="section-head">
        <h2>每日同步</h2>
        <a :href="SYNC_WORKFLOW_URL" target="_blank" rel="noopener" class="link">到 GitHub 手動執行</a>
      </div>
      <p v-if="syncError" class="error" role="alert">讀不到 GitHub 的同步狀態，可能是查詢次數達到上限，請稍後再試。</p>
      <p v-else-if="!sync" class="note" role="status">讀取中…</p>
      <div v-else class="panel">
        <div v-if="sync.orphanBranchUrl" class="row">
          <span class="warn">同步分支有還沒合併的更新，但沒有 PR</span>
          <a :href="sync.orphanBranchUrl" target="_blank" rel="noopener" class="link">檢視並開 PR</a>
        </div>
        <div v-for="r in runs" :key="r.id" class="row">
          <span :class="r.tone">{{ r.text }}</span>
          <a :href="r.url" target="_blank" rel="noopener" class="link">{{ time(r.at) }}</a>
        </div>
        <p v-if="!runs.length" class="row muted">還沒有執行紀錄</p>
      </div>
    </section>

    <section v-if="sync" class="section">
      <div class="section-head"><h2>待處理的 PR</h2></div>
      <div class="panel">
        <div v-for="p in sync.pulls" :key="p.number" class="row">
          <a :href="p.url" target="_blank" rel="noopener" class="link">{{ p.title }}</a>
          <span class="muted">{{ time(p.at) }}</span>
        </div>
        <div v-if="!sync.pulls.length" class="row"><span class="muted">沒有待處理的 PR</span></div>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><h2>需要人工補的資料</h2></div>
      <div class="panel">
        <div class="row">
          <span>缺晶片構成的商品</span>
          <span v-if="chipsSource === 'loading'" class="muted">讀取中…</span>
          <span v-else :class="todos.missingChips.length ? 'warn' : 'ok'">{{ todos.missingChips.map((p) => p.nameJa).join('、') || '沒有' }}</span>
        </div>
        <div class="row">
          <span>還沒確認的晶片</span>
          <span v-if="chipsSource === 'loading'" class="muted">讀取中…</span>
          <span v-else :class="todos.unverifiedChips.length ? 'warn' : 'ok'">{{ todos.unverifiedChips.join('、') || '沒有' }}</span>
        </div>
        <div v-for="f in todos.missingFaq" :key="f.locale" class="row">
          <span>Q&A 缺{{ LOCALES[f.locale] }}翻譯</span>
          <span :class="f.count ? 'warn' : 'ok'">{{ f.count ? `${f.count} 題` : '沒有' }}</span>
        </div>
      </div>
      <p class="note">
        晶片資料存在資料庫，到 <RouterLink to="/admin/plakoro/chips" class="link">晶片構成</RouterLink> 頁補資料與確認。
        <template v-if="chipsSource === 'db'">上面兩列是資料庫目前的狀態。</template>
        <template v-else-if="chipsSource === 'bundled'">資料庫還沒有晶片資料，上面兩列是網站打包版本的狀態。</template>
        <span v-else-if="chipsSource === 'error'" class="warn">讀不到資料庫，上面兩列暫時顯示網站打包版本的狀態。</span>
      </p>
    </section>

    <section class="section">
      <div class="section-head"><h2>目前上線的資料</h2></div>
      <div class="panel">
        <div v-for="d in datasets" :key="d.label" class="row">
          <span>{{ d.label }}：{{ d.count }} 筆</span><span class="muted">{{ d.at }} 匯入</span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped src="./adminPage.css"></style>
