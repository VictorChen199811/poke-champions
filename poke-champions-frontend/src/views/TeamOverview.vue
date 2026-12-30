<script setup>
import AsyncState from '../components/ui/AsyncState.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import BaseButton from '../components/ui/BaseButton.vue'
import { computed, ref } from 'vue'
// import { nextTick } from 'vue'
// import { useTheme } from '../composables/useTheme'
import { useI18n } from 'vue-i18n'
import { typeBadgeClasses } from '../utils/pokemonTypesDisplay'
import { teamToShowdownPaste } from '../utils/showdownTeamExport'
import { useTeamStore, ALL_TYPES } from '../composables/useTeamStore'
import { useLocalePath } from '../composables/useLocalePath'
import ShareTeamModal from '../components/ShareTeamModal.vue'
import { useAuth } from '../composables/useAuth'
import ShareCardModal from '../components/ShareCardModal.vue'
import TeamMemberCard from '../components/TeamMemberCard.vue'
import ToolInfoPanel from '../components/ToolInfoPanel.vue'
import { defenseMultipliers, attackType } from '../utils/battleRules'
import { useMegaEffectiveTypes } from '../composables/useMegaEffectiveTypes'
import { trackEvent } from '../utils/analytics'

const { t } = useI18n()
const { localePath } = useLocalePath()
const { teamMembers } = useTeamStore()
// const { resolvedTheme } = useTheme()

const { effectiveTypesOf, effectivePokemonOf } = useMegaEffectiveTypes(() => teamMembers)

const filledMembers = computed(() =>
  teamMembers
    .map((m, idx) => ({ ...m, slotIdx: idx }))
    .filter(m => m.pokemon)
    .map(m => ({ ...m, types: effectiveTypesOf(m) }))
)

const teamCount = computed(() => filledMembers.value.length)

// 分享卡片：持有 Mega 石的成員以 Mega 後的樣子顯示
const shareCardMembers = computed(() =>
  filledMembers.value.map(m => ({ ...m, displayPokemon: effectivePokemonOf(m) }))
)

// ═══════════════════════════════════════════════════
//  隊伍整體分析
// ═══════════════════════════════════════════════════
const teamDefenseAnalysis = computed(() => {
  const members = filledMembers.value
  if (members.length === 0) return { perType: [], warnings: [], uncovered: [] }

  const perType = ALL_TYPES.map(atkType => {
    let weakCount = 0, resistCount = 0, immuneCount = 0
    members.forEach(m => {
      if (!m.types?.length) return
      const mult = defenseMultipliers(m.types, m.ability)[atkType]
      if (mult === 0) immuneCount++
      else if (mult > 1) weakCount++
      else if (mult < 1) resistCount++
    })
    return { type: atkType, typeZh: t('pokemon.types.' + atkType), weakCount, resistCount, immuneCount }
  })

  const warnings = perType.filter(t => t.weakCount >= 2).sort((a, b) => b.weakCount - a.weakCount)
  const uncovered = perType.filter(t => t.resistCount === 0 && t.immuneCount === 0)

  return { perType, warnings, uncovered }
})

const teamTypesCoverage = computed(() => {
  const attackTypes = new Set()
  filledMembers.value.forEach(m => {
    m.moves.forEach(mv => {
      // 變化招不算攻擊覆蓋
      const type = attackType(mv)
      if (type) attackTypes.add(type)
    })
  })
  return ALL_TYPES.map(tp => ({
    type: tp,
    typeZh: t('pokemon.types.' + tp),
    covered: attackTypes.has(tp),
  }))
})

const uncoveredAttackTypes = computed(() =>
  teamTypesCoverage.value.filter(t => !t.covered)
)

const overviewRoot = ref(null)
// const downloading = ref(false)
// const exportOverlayVisible = ref(false)
const exportMenu = ref(null)
const shareModalVisible = ref(false)
const { isLoggedIn } = useAuth()
const shareCardVisible = ref(false)

function openShareCard() {
  if (teamCount.value === 0) return
  closeExportMenu()
  shareCardVisible.value = true
}

function closeExportMenu() {
  const el = exportMenu.value
  if (el) el.open = false
}

function onExportSummaryClick(e) {
  if (teamCount.value === 0) e.preventDefault()
}

// ── 整頁 PNG 匯出（已停用）────────────────────────────────
// 由分享卡片（ShareCardModal）取代。要恢復時：取消這一段、上方 useTheme／nextTick／
// downloading／exportOverlayVisible，以及 template 裡選單按鈕與載入遮罩的註解。
//
// // 1×1 透明 PNG，最終備援，避免 canvas 被污染
// const TRANSPARENT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
//
// async function tryFetchDataUrl(src) {
//   try {
//     const res = await fetch(src, { mode: 'cors' })
//     if (!res.ok) return null
//     const blob = await res.blob()
//     return new Promise((resolve) => {
//       const reader = new FileReader()
//       reader.onload = () => resolve(reader.result)
//       reader.onerror = () => resolve(null)
//       reader.readAsDataURL(blob)
//     })
//   } catch {
//     return null
//   }
// }
//
// async function imgToDataUrl(dexNumber, apiName) {
//   // PokeAPI JSON → 取得正確形態的 sprite URL
//   if (apiName) {
//     try {
//       const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${apiName}`)
//       if (res.ok) {
//         const data = await res.json()
//         const spriteUrl = data.sprites?.front_default
//         if (spriteUrl) {
//           const sprite = await tryFetchDataUrl(spriteUrl)
//           if (sprite) return sprite
//         }
//       }
//     } catch { /* ignore */ }
//   }
//   // 備援：僅用圖鑑號碼（apiName 查不到時）
//   if (dexNumber) {
//     const fallback = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${dexNumber}.png`
//     const secondary = await tryFetchDataUrl(fallback)
//     if (secondary) return secondary
//   }
//   return null
// }
//
// async function downloadOverviewPng() {
//   if (teamCount.value === 0 || !overviewRoot.value) return
//   downloading.value = true
//   exportOverlayVisible.value = true
//   await nextTick()
//
//   const EXPORT_WIDTH = 1280
//   const el = overviewRoot.value
//   const prevMinWidth = el.style.minWidth
//   const prevWidth = el.style.width
//   el.style.minWidth = EXPORT_WIDTH + 'px'
//   el.style.width = EXPORT_WIDTH + 'px'
//
//   const avatarImgs = Array.from(el.querySelectorAll('.mc-avatar'))
//   const originalSrcs = avatarImgs.map(img => img.src)
//   await Promise.all(avatarImgs.map(async (img) => {
//     const dex = img.dataset.dex
//     const apiName = img.dataset.apiname
//     const dataUrl = await imgToDataUrl(dex, apiName)
//     img.src = dataUrl ?? TRANSPARENT_PNG
//   }))
//   const itemImgs = Array.from(el.querySelectorAll('.item-sprite'))
//   const itemOriginalSrcs = itemImgs.map(img => img.src)
//   await Promise.all(itemImgs.map(async (img) => {
//     const dataUrl = await tryFetchDataUrl(img.src)
//     img.src = dataUrl ?? TRANSPARENT_PNG
//   }))
//   await nextTick()
//
//   try {
//     const { default: html2canvas } = await import('html2canvas')
//     const canvas = await html2canvas(el, {
//       scale: 2,
//       useCORS: false,
//       windowWidth: EXPORT_WIDTH,
//       backgroundColor: resolvedTheme.value === 'light' ? '#f0f1f8' : '#0f1023',
//       logging: false,
//       ignoreElements: el => !!el.closest?.('.overview-export-ignore'),
//     })
//     const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
//     const dataUrl = canvas.toDataURL('image/png')
//     const link = document.createElement('a')
//     link.download = `poke-champions-team-overview-${stamp}.png`
//     link.href = dataUrl
//     document.body.appendChild(link)
//     link.click()
//     setTimeout(() => document.body.removeChild(link), 200)
//     trackEvent('team_share', { method: 'image', member_count: teamCount.value })
//   } catch (err) {
//     console.error('overview export failed', err)
//   } finally {
//     avatarImgs.forEach((img, i) => { img.src = originalSrcs[i] })
//     itemImgs.forEach((img, i) => { img.src = itemOriginalSrcs[i] })
//     el.style.minWidth = prevMinWidth
//     el.style.width = prevWidth
//     downloading.value = false
//     exportOverlayVisible.value = false
//     closeExportMenu()
//   }
// }

function downloadShowdownTxt() {
  if (teamCount.value === 0) return
  const text = teamToShowdownPaste(filledMembers.value)
  if (!text.trim()) return
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'showdown.txt'
  link.click()
  trackEvent('team_share', { method: 'showdown_text', member_count: teamCount.value })
  URL.revokeObjectURL(url)
  closeExportMenu()
}
</script>

<template>
  <div ref="overviewRoot" class="container arena-page team-overview">
    <!-- 頁首 -->
    <PageHeader icon="summarize" :title="t('teamOverview.title')">
      <template v-if="teamCount" #actions>
        <div class="page-header-actions overview-export-ignore">
          <details ref="exportMenu" class="export-dropdown" :class="{ 'is-disabled': teamCount === 0 }">
            <summary class="btn-export-summary" @click="onExportSummaryClick">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">download</span>
              {{ t('teamOverview.export') }}
              <span translate="no" class="material-symbols-rounded export-dropdown-chevron" aria-hidden="true">expand_more</span>
            </summary>
            <div class="export-dropdown-panel">
              <button
                type="button"
                class="export-dropdown-item"
                :disabled="teamCount === 0"
                @click="openShareCard"
              >
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">photo_library</span>
                {{ t('teamShareCard.open') }}
              </button>
              <!-- 整頁 PNG 匯出已停用，改用上面的分享卡片；要恢復時連同 script 裡的 downloadOverviewPng 一起取消註解
              <button
                type="button"
                class="export-dropdown-item"
                :disabled="teamCount === 0 || downloading"
                @click="downloadOverviewPng"
              >
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">image</span>
                {{ downloading ? t('teamOverview.exporting') : t('teamOverview.downloadPng') }}
              </button>
              -->
              <button
                type="button"
                class="export-dropdown-item"
                :disabled="teamCount === 0"
                @click="downloadShowdownTxt"
              >
                <span translate="no" class="material-symbols-rounded" aria-hidden="true">description</span>
                {{ t('teamOverview.exportShowdown') }}
              </button>
            </div>
          </details>
          <BaseButton variant="primary" :icon="isLoggedIn ? 'share' : 'save'" :disabled="teamCount === 0" @click="shareModalVisible = true">
            {{ isLoggedIn ? t('teamShare.shareModal.title') : t('localTeams.saveTitle') }}
          </BaseButton>
          <BaseButton v-if="teamCount >= 3" icon="swords" :to="localePath('/battle-advisor')">
            {{ t('nav.battleAdvisor') }}
          </BaseButton>
          <BaseButton icon="edit" :to="localePath('/team-builder')">
            {{ t('teamOverview.editTeam') }}
          </BaseButton>
        </div>
      </template>
    </PageHeader>

    <template v-if="teamCount === 0">
      <AsyncState state="empty" icon="group_off" :message="t('teamOverview.emptyTeam')">
        <BaseButton variant="primary" :to="localePath('/team-builder')">{{ t('home.dashboard.team.start') }}</BaseButton>
      </AsyncState>
    </template>

    <template v-else>
      <!-- ═══ 成員卡片 ═══ -->
      <section class="members-grid">
        <TeamMemberCard v-for="m in filledMembers" :key="m.slotIdx" :member="m" />
      </section>

      <!-- ═══ 隊伍分析區 ═══ -->
      <section class="analysis-section overview-export-ignore">
        <h2 class="section-title">
          <span translate="no" class="material-symbols-rounded" aria-hidden="true">analytics</span>
          {{ t('teamOverview.analysis') }}
        </h2>

        <div class="analysis-grid">
          <!-- 防禦弱點 -->
          <div class="analysis-card">
            <h3 class="analysis-card-title">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">shield</span>
              {{ t('teamOverview.defenseWeakness') }}
            </h3>
            <div v-if="teamDefenseAnalysis.warnings.length" class="warn-list">
              <div v-for="w in teamDefenseAnalysis.warnings" :key="w.type" class="warn-row">
                <span :class="typeBadgeClasses(w.type)" class="ov-type-badge">{{ w.typeZh }}</span>
                <span class="warn-count">{{ t('teamOverview.weakCount', { count: w.weakCount }) }}</span>
              </div>
            </div>
            <div v-else class="analysis-ok">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
              {{ t('teamOverview.noMajorWeakness') }}
            </div>
          </div>

          <!-- 防禦無覆蓋 -->
          <div class="analysis-card">
            <h3 class="analysis-card-title">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">remove_moderator</span>
              {{ t('teamOverview.noResistCoverage') }}
            </h3>
            <div v-if="teamDefenseAnalysis.uncovered.length" class="uncovered-list">
              <span
                v-for="entry in teamDefenseAnalysis.uncovered"
                :key="entry.type"
                :class="typeBadgeClasses(entry.type)"
                class="ov-type-badge"
              >{{ entry.typeZh }}</span>
            </div>
            <div v-else class="analysis-ok">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
              {{ t('teamOverview.fullResistCoverage') }}
            </div>
          </div>

          <!-- 攻擊覆蓋 -->
          <div class="analysis-card">
            <h3 class="analysis-card-title">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">swords</span>
              {{ t('teamOverview.attackCoverage') }}
            </h3>
            <div class="coverage-grid">
              <span
                v-for="entry in teamTypesCoverage"
                :key="entry.type"
                :class="[...typeBadgeClasses(entry.type), { 'badge-dim': !entry.covered }]"
                class="ov-type-badge"
              >{{ entry.typeZh }}</span>
            </div>
            <p v-if="uncoveredAttackTypes.length" class="coverage-note">
              {{ t('teamOverview.missingAttack', { types: uncoveredAttackTypes.map(tp => tp.typeZh).join(t('common.listSep')) }) }}
            </p>
            <div v-else class="analysis-ok" style="margin-top:8px">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">check_circle</span>
              {{ t('teamOverview.fullAttackCoverage') }}
            </div>
          </div>

          <!-- 完整相性表 -->
          <div class="analysis-card analysis-card-wide">
            <h3 class="analysis-card-title">
              <span translate="no" class="material-symbols-rounded" aria-hidden="true">grid_on</span>
              {{ t('teamOverview.defenseTable') }}
            </h3>
            <div class="defense-full-grid">
              <div
                v-for="entry in teamDefenseAnalysis.perType"
                :key="entry.type"
                class="dfg-cell"
                :class="{
                  'dfg-danger': entry.weakCount >= 2,
                  'dfg-good': entry.resistCount >= 2 || entry.immuneCount >= 1,
                }"
              >
                <span :class="typeBadgeClasses(entry.type)" class="dfg-badge">{{ entry.typeZh }}</span>
                <div class="dfg-counts">
                  <span v-if="entry.weakCount" class="dfg-c dfg-w">{{ entry.weakCount }}{{ t('teamOverview.weak') }}</span>
                  <span v-if="entry.resistCount" class="dfg-c dfg-r">{{ entry.resistCount }}{{ t('teamOverview.resist') }}</span>
                  <span v-if="entry.immuneCount" class="dfg-c dfg-i">{{ entry.immuneCount }}{{ t('teamOverview.immune') }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>

    <!-- 說明區不放進匯出的圖片 -->
    <div class="overview-export-ignore">
      <ToolInfoPanel section-key="teamOverview" />
    </div>

    <ShareTeamModal :visible="shareModalVisible" @close="shareModalVisible = false" />
    <ShareCardModal :open="shareCardVisible" :members="shareCardMembers" @close="shareCardVisible = false" />
  </div>

  <!-- 整頁 PNG 匯出的載入遮罩（功能已停用，見上方 script 的說明）
  <Teleport to="body">
    <div v-if="exportOverlayVisible" class="export-overlay">
      <span translate="no" class="material-symbols-rounded export-overlay-spinner" aria-hidden="true">downloading</span>
      <span class="export-overlay-text">{{ t('teamOverview.exporting') }}</span>
    </div>
  </Teleport>
  -->
</template>

<style scoped>
/* ═══ 頁首 ═══ */
.page-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

/* ═══ 匯出下拉（Showdown / PNG）═══ */
.export-dropdown {
  position: relative;
}

.export-dropdown.is-disabled {
  opacity: 0.45;
  pointer-events: none;
}

.export-dropdown > summary {
  list-style: none;
  cursor: pointer;
}

.export-dropdown > summary::-webkit-details-marker {
  display: none;
}

.btn-export-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 20px;
  background: var(--accent-soft);
  border: 1px solid var(--accent-glow);
  border-radius: var(--radius-sm);
  color: var(--accent-text);
  font-size: var(--fs-sm);
  font-weight: 600;
  font-family: inherit;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.2s, opacity 0.2s;
  user-select: none;
}

.btn-export-summary:hover {
  background: var(--accent-strong);
  border-color: var(--accent);
  color: var(--on-accent);
}

.btn-export-summary .material-symbols-rounded:first-of-type {
  font-size: 18px;
}

.export-dropdown-chevron {
  font-size: 20px;
  margin-left: 2px;
  transition: transform 0.2s;
}

.export-dropdown[open] .export-dropdown-chevron {
  transform: rotate(180deg);
}

.export-dropdown-panel {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  min-width: 220px;
  padding: 6px;
  /* 不透明底色：半透明的 --bg-card 會透出後面的成員卡片，選單文字難讀 */
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  z-index: 50;
}

.export-dropdown-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 12px;
  border: none;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--text-primary);
  font-size: var(--fs-sm);
  font-weight: 600;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s;
}

.export-dropdown-item:hover:not(:disabled) {
  background: var(--bg-glass);
}

.export-dropdown-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.export-dropdown-item .material-symbols-rounded {
  font-size: 20px;
  color: var(--accent-text);
}

/* ═══ 空狀態 ═══ */
/* ═══ 成員卡片 ═══ */
.members-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
  margin-bottom: 40px;
}

/* ═══ 分析區 ═══ */
.analysis-section { margin-bottom: 24px; }

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-xl);
  font-weight: 800;
  margin-bottom: 20px;
}

.section-title .material-symbols-rounded { font-size: 24px; color: var(--accent-text); }

.analysis-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
}

.analysis-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 18px;
}

.analysis-card-wide {
  grid-column: 1 / -1;
}

.analysis-card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
  font-weight: 700;
  margin-bottom: 12px;
}

.analysis-card-title .material-symbols-rounded { font-size: 18px; color: var(--accent-text); }

.analysis-ok {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
  color: var(--eff-good);
}

.analysis-ok .material-symbols-rounded { font-size: 18px; }

/* 弱點列表 */
.warn-list { display: flex; flex-direction: column; gap: 6px; }

.warn-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(255, 60, 60, 0.06);
  border-radius: var(--radius-xs);
}

.warn-count { font-size: var(--fs-xs); color: var(--eff-weak); font-weight: 600; }

.ov-type-badge {
  font-size: var(--fs-2xs) !important;
  padding: 2px 8px !important;
}

/* 無覆蓋 */
.uncovered-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

/* 攻擊覆蓋 */
.coverage-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.badge-dim { opacity: 0.2; }

.coverage-note {
  margin-top: 10px;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}

/* 完整防禦表 */
.defense-full-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 6px;
}

.dfg-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 8px 4px;
  border-radius: var(--radius-xs);
  background: var(--bg-glass);
  border: 1px solid transparent;
}

.dfg-cell.dfg-danger {
  background: rgba(255, 60, 60, 0.1);
  border-color: rgba(255, 60, 60, 0.25);
}

.dfg-cell.dfg-good {
  background: rgba(98, 188, 90, 0.06);
  border-color: rgba(98, 188, 90, 0.15);
}

.dfg-badge {
  font-size: 0.56rem !important;
  padding: 1px 7px !important;
}

.dfg-counts { display: flex; gap: 3px; }

.dfg-c {
  font-size: var(--fs-2xs);
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 3px;
}

.dfg-w { background: rgba(255,60,60,0.15); color: var(--eff-weak); }
.dfg-r { background: rgba(74,144,217,0.15); color: var(--eff-resist); }
.dfg-i { background: rgba(180,180,180,0.12); color: var(--eff-immune); }

/* ═══ 匯出遮罩 ═══ */
:global(.export-overlay) {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(6px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  pointer-events: all;
}

:global(.export-overlay-spinner) {
  font-size: 48px;
  color: var(--on-accent);
  animation: export-spin 1.2s linear infinite;
}

:global(.export-overlay-text) {
  font-size: var(--fs-md);
  font-weight: 600;
  color: rgba(255, 255, 255, 0.85);
  letter-spacing: 0.02em;
}

@keyframes export-spin {
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
}

/* ═══ 響應式 ═══ */
@media (max-width: 1024px) {
  .analysis-grid {
    grid-template-columns: 1fr;
  }

  .analysis-card-wide {
    grid-column: auto;
  }

  .members-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 768px) {

  .page-header-actions {
    width: 100%;
    flex-wrap: wrap;
  }

  /* 手機上匯出按鈕靠左，選單比按鈕寬；靠右對齊會超出畫面左側 */
  .export-dropdown-panel {
    right: auto;
    left: 0;
  }

  .members-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .defense-full-grid {
    grid-template-columns: repeat(3, 1fr);
  }

}

.analysis-card { border-top: 3px solid var(--border-light); }
.analysis-card-title { font-weight: 800; }
@media (max-width: 640px) {
  .page-header-actions { width: 100%; justify-content: start; }
  .page-header-actions > :is(.btn, details) { flex: 1 1 42%; min-width: 0; }
  .page-header-actions .btn, .btn-export-summary { padding-inline: 8px; white-space: normal; min-height: 44px; justify-content: center; }
}
</style>
