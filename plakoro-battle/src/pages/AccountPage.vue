<script setup>
// 我的 PLAKORO：登入／登出、收藏進度的總覽、自己的構築（新增、編輯、刪除）。
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PkButton from '../components/ui/PkButton.vue'
import EnergyPip from '../components/EnergyPip.vue'
import PlakoroSetup from '../components/PlakoroSetup.vue'
import BattleRecord from '../components/BattleRecord.vue'
import BuildImageModal from '../components/BuildImageModal.vue'
import { usePlakoroText } from '../game/usePlakoroText.js'
import { useProductName } from '../game/useProductName.js'
import { db, dieFaces } from '../engine/index.js'
import { DICE, DICE_SOURCES } from '../game/dice.js'
import { account, signIn, signOut } from '../game/account/auth.js'
import { userData, saveBuild, deleteBuild } from '../game/account/userData.js'
import { setupFromPlayer, cleanName, BUILD_NAME_MAX, MAX_BUILDS } from '../game/account/builds.js'

const { t, locale } = useI18n()
const { pokemonLabel, pokemonImage, moveLabel } = usePlakoroText()
const { terms } = useProductName()

const busy = ref(false)
const error = ref('')
async function run(fn, failKey = 'account.saveFailed') {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  try {
    await fn()
    return true
  } catch (e) {
    error.value = e?.message === 'limit' ? t('account.builds.limit', { n: MAX_BUILDS }) : t(failKey)
    return false
  } finally {
    busy.value = false
  }
}
const doSignIn = () => run(signIn, 'account.signInFailed')
const doSignOut = () => run(signOut)

// ── 收藏進度 ──
function sourceLabel(group) {
  if (group.startsWith('eb')) return t('product.explore', { no: group.slice(2) })
  if (group === 'dxStart') return t('product.dxStart', { no: '01' })
  return terms.value.categories[group]
}
const owned = computed(() => new Set(userData.dice))
const progress = computed(() => DICE_SOURCES.map((g) => {
  const list = DICE.filter((d) => d.group === g)
  return { group: g, label: sourceLabel(g), total: list.length, owned: list.filter((d) => owned.value.has(d.id)).length }
}))
const pct = (n, total) => `${total ? Math.round((n / total) * 100) : 0}%`

// ── 構築 ──
const builds = computed(() => userData.builds.map((b) => {
  const tally = {}
  for (const die of b.setup.dice) for (const face of dieFaces(die)) for (const e of face) tally[e] = (tally[e] || 0) + 1
  return {
    ...b,
    moves: b.setup.moves.map((id) => db.moves.get(id)).filter(Boolean),
    tally: Object.entries(tally).sort((x, y) => y[1] - x[1]),
  }
}))
/** 正在編輯的構築：{ id, setup }；id 是 null 表示新增 */
const editing = ref(null)
const editName = ref('')
const editKey = ref(0)
function edit(b) {
  editing.value = b ? { id: b.id, setup: b.setup } : { id: null, setup: null }
  editName.value = b?.name ?? ''
  editKey.value += 1
  error.value = ''
  window.scrollTo({ top: 0 })
}
async function saveEdited(config) {
  // 沒取名字就用寶可夢的名字
  const name = cleanName(editName.value) || pokemonLabel(config.player.pokemonId)
  const ok = await run(() => saveBuild({ id: editing.value.id ?? undefined, name, setup: setupFromPlayer(config.player) }))
  if (ok) editing.value = null
}
// 匯出成分享圖的構築
const exporting = ref(null)
const deleting = ref('')
async function remove(id) {
  await run(() => deleteBuild(id))
  deleting.value = ''
}
</script>

<template>
  <div class="container me">
    <header>
      <h1 class="me__title">{{ t('account.title') }}</h1>
      <p v-if="!editing" class="me__desc">{{ t('account.desc') }}</p>
    </header>

    <p v-if="error" class="me__error" role="alert">{{ error }}</p>

    <p v-if="!account.ready" class="me__hint" role="status">{{ t('account.loading') }}</p>

    <section v-else-if="!account.user" class="me__panel me__panel--center">
      <PkButton variant="primary" :disabled="busy" @click="doSignIn">{{ t('account.signInGoogle') }}</PkButton>
      <p class="me__hint">{{ t('account.shared') }}</p>
      <p class="me__hint">{{ t('account.privacy') }}</p>
    </section>

    <!-- 編輯構築：和對戰準備是同一個畫面，最後的按鈕是儲存 -->
    <template v-else-if="editing">
      <section class="me__panel">
        <h2 class="me__h2">{{ editing.id ? t('account.builds.editTitle') : t('account.builds.new') }}</h2>
        <label class="me__field">
          <span class="me__label">{{ t('account.builds.name') }}</span>
          <input v-model="editName" class="me__input" type="text" :maxlength="BUILD_NAME_MAX" :placeholder="t('account.builds.namePlaceholder')" autocomplete="off">
        </label>
        <PkButton size="sm" variant="ghost" @click="editing = null">← {{ t('account.builds.back') }}</PkButton>
      </section>
      <PlakoroSetup :key="editKey" online :build-bar="false" :persist="false" :initial="editing.setup" :submit-label="t('account.builds.save')" @start="saveEdited" />
    </template>

    <template v-else>
      <section class="me__panel me__user">
        <img v-if="account.user.photo" class="me__photo" :src="account.user.photo" alt="" width="44" height="44" referrerpolicy="no-referrer">
        <p class="me__name">{{ account.user.name || t('account.player') }}<span class="me__hint">{{ t('account.shared') }}</span></p>
        <PkButton size="sm" :disabled="busy" @click="doSignOut">{{ t('account.signOut') }}</PkButton>
      </section>

      <p v-if="!userData.loaded" class="me__hint" role="status">{{ t('account.loading') }}</p>
      <template v-else>
        <section class="me__panel" aria-labelledby="me-collection">
          <div class="me__head">
            <h2 id="me-collection" class="me__h2">{{ t('account.collection.title') }}</h2>
            <RouterLink :to="{ name: 'dice', params: { locale } }">{{ t('account.collection.open') }} →</RouterLink>
          </div>
          <p class="me__big">{{ t('account.collection.progress', { n: userData.dice.length, total: DICE.length }) }}<span>{{ pct(userData.dice.length, DICE.length) }}</span></p>
          <div class="me__bar" role="img" :aria-label="pct(userData.dice.length, DICE.length)"><span :style="{ width: pct(userData.dice.length, DICE.length) }" /></div>
          <ul class="me__sources">
            <li v-for="p in progress" :key="p.group">
              <RouterLink :to="{ name: 'dice', params: { locale }, query: { src: p.group } }" class="me__source">
                <span class="me__source-name">{{ p.label }}</span>
                <span class="me__source-n">{{ p.owned }}／{{ p.total }}</span>
                <span class="me__bar me__bar--sm" aria-hidden="true"><span :style="{ width: pct(p.owned, p.total) }" /></span>
              </RouterLink>
            </li>
          </ul>
        </section>

        <section class="me__panel" aria-labelledby="me-builds">
          <div class="me__head">
            <h2 id="me-builds" class="me__h2">{{ t('account.builds.title') }} <span class="me__count">{{ builds.length }}／{{ MAX_BUILDS }}</span></h2>
            <PkButton size="sm" variant="primary" :disabled="builds.length >= MAX_BUILDS" @click="edit(null)">＋ {{ t('account.builds.new') }}</PkButton>
          </div>
          <p class="me__hint">{{ t('account.builds.desc') }}</p>
          <p v-if="!builds.length" class="me__hint">{{ t('account.builds.empty') }}</p>
          <ul class="me__builds">
            <li v-for="b in builds" :key="b.id" class="me__build">
              <img class="me__build-img" :src="pokemonImage(b.setup.pokemonId)" alt="" width="52" height="52">
              <div class="me__build-body">
                <p class="me__build-name">{{ b.name }}</p>
                <p class="me__build-sub">{{ pokemonLabel(b.setup.pokemonId) }}<span v-for="[type, n] in b.tally" :key="type" class="me__tally"><EnergyPip :type="type" size="sm" />{{ n }}</span></p>
                <p class="me__build-moves">{{ b.moves.map(moveLabel).join(t('plakoro.listSep')) }}</p>
              </div>
              <div class="me__build-actions">
                <template v-if="deleting === b.id">
                  <span class="me__hint">{{ t('account.builds.deleteAsk') }}</span>
                  <PkButton size="sm" :disabled="busy" @click="remove(b.id)">{{ t('account.builds.delete') }}</PkButton>
                  <PkButton size="sm" variant="ghost" @click="deleting = ''">{{ t('account.cancel') }}</PkButton>
                </template>
                <template v-else>
                  <PkButton size="sm" @click="edit(b)">{{ t('account.builds.edit') }}</PkButton>
                  <PkButton size="sm" :aria-label="`${t('account.builds.image.export')}${t('site.labelSep')}${b.name}`" @click="exporting = b">{{ t('account.builds.image.export') }}</PkButton>
                  <PkButton size="sm" variant="ghost" :aria-label="`${t('account.builds.delete')}${t('site.labelSep')}${b.name}`" @click="deleting = b.id">{{ t('account.builds.delete') }}</PkButton>
                </template>
              </div>
            </li>
          </ul>
          <p v-if="builds.length" class="me__links">
            <RouterLink :to="{ name: 'battle', params: { locale } }">{{ t('site.nav.battle') }} →</RouterLink>
            <RouterLink :to="{ name: 'pvp', params: { locale } }">{{ t('site.nav.pvp') }} →</RouterLink>
          </p>
        </section>
      </template>
    </template>

    <!-- 戰績：沒登入也看得到（存在這台裝置），登入後看帳號裡的 -->
    <BuildImageModal :build="exporting" @close="exporting = null" />

    <BattleRecord v-if="account.ready && !editing && (!account.user || userData.loaded)" />
  </div>
</template>

<style scoped>
.me { display: flex; flex-direction: column; gap: 14px; }
.me__title { font-size: var(--fs-title); }
.me__desc { margin-top: 4px; color: var(--text-secondary); line-height: 1.7; }
.me__h2 { font-size: var(--fs-lg); }
.me__count { margin-left: 6px; font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.me__hint { font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); }
.me__error { padding: 10px 14px; font-weight: 700; color: var(--warning); background: var(--bg-elevated); border: 1px solid var(--warning); border-radius: var(--radius-sm); }
.me__panel { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.me__panel--center { align-items: center; text-align: center; padding: 28px 16px; }
.me__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.me__head a, .me__links a { font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.me__head a:hover, .me__links a:hover { text-decoration: underline; }
.me__links { display: flex; flex-wrap: wrap; gap: 6px 18px; }

.me__user { flex-direction: row; align-items: center; }
.me__photo { flex: none; width: 44px; height: 44px; border-radius: 50%; }
.me__name { flex: 1; min-width: 0; display: flex; flex-direction: column; font-weight: 800; overflow-wrap: anywhere; }
.me__name span { font-weight: 500; }

.me__big { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; width: 100%; font-size: var(--fs-lg); font-weight: 800; font-variant-numeric: tabular-nums; }
.me__big span { font-size: var(--fs-md); color: var(--text-secondary); }
.me__bar { display: block; width: 100%; height: 10px; overflow: hidden; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 999px; }
.me__bar span { display: block; height: 100%; background: var(--accent-strong); border-radius: 999px; }
.me__bar--sm { height: 6px; }
.me__sources { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; width: 100%; list-style: none; }
.me__source { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; padding: 8px 10px; color: var(--text-primary); text-decoration: none; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.me__source:hover { border-color: var(--accent); }
.me__source:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.me__source-name { font-size: var(--fs-md); font-weight: 700; }
.me__source-n { font-size: var(--fs-sm); color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.me__source .me__bar { grid-column: 1 / -1; }

.me__field { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 320px; }
.me__label { font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.me__input {
  min-height: 44px; padding: 0 12px; width: 100%; font: inherit; font-size: 16px; color: var(--text-primary);
  background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.me__input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.me__builds { display: flex; flex-direction: column; gap: 8px; width: 100%; list-style: none; }
.me__build { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; padding: 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.me__build-img { flex: none; width: 52px; height: 52px; object-fit: contain; background: #fff; border-radius: 12px; }
.me__build-body { flex: 1 1 200px; min-width: 0; }
.me__build-name { font-weight: 800; overflow-wrap: anywhere; }
.me__build-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: var(--fs-sm); color: var(--text-secondary); }
.me__tally { display: inline-flex; align-items: center; gap: 3px; font-weight: 700; font-variant-numeric: tabular-nums; }
.me__build-moves { font-size: var(--fs-sm); line-height: 1.5; color: var(--text-muted); }
.me__build-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-left: auto; }
</style>
