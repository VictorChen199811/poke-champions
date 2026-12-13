<script setup>
/**
 * 隊伍分享卡片（Phase 7A）：固定 1200×675，給 html2canvas 截成圖片用。
 * - 顏色全部寫死，不跟隨網站深淺主題；不使用 html2canvas 不支援的寫法
 *   （object-fit、text-overflow、color-mix 等），圖片一律用 background-image。
 * - 圖片由呼叫端先轉成 data URL 再傳進來（art / itemArt），避免 canvas 被跨域圖片污染。
 */
import { useI18n } from 'vue-i18n'
import { localizedName } from '../utils/localizedName'
import { typeColor, moveTypeOf, cardPokemonName, CARD_WIDTH, CARD_HEIGHT } from '../utils/teamShareCard'

defineProps({
  /** buildCardMembers 的結果：長度 6，空位為 null */
  members: { type: Array, required: true },
  title: { type: String, default: '' },
  formatLabel: { type: String, default: '' },
  teamId: { type: String, default: '' },
  /** teamWeaknesses 的結果 */
  weaknesses: { type: Array, default: () => [] },
  /** 與 members 同索引的寶可夢圖 data URL；沒有就留空 */
  art: { type: Array, default: () => [] },
  /** 與 members 同索引的道具圖 data URL */
  itemArt: { type: Array, default: () => [] },
})

const { t, locale } = useI18n()

function pokemonName(p) {
  return cardPokemonName(p, localizedName(p), locale.value)
}

function typeStyle(type) {
  const c = typeColor(type)
  return { background: c.bg, color: c.fg }
}

function bgImage(url) {
  return url ? { backgroundImage: `url("${url}")` } : null
}
</script>

<template>
  <div class="tsc" :style="{ width: CARD_WIDTH + 'px', height: CARD_HEIGHT + 'px' }">
    <div class="tsc-head">
      <div class="tsc-title">{{ title }}</div>
      <span v-if="formatLabel" class="tsc-pill">{{ formatLabel }}</span>
      <span v-if="teamId" class="tsc-pill tsc-pill-id">{{ t('teamShareCard.cardTeamId') }} {{ teamId }}</span>
    </div>

    <div class="tsc-grid">
      <div
        v-for="(m, i) in members"
        :key="i"
        class="tsc-cell"
        :class="{ 'tsc-mega': m?.isMega, 'tsc-empty': !m }"
      >
        <template v-if="m">
          <div class="tsc-body" :class="{ 'tsc-body-compact': !m.hasSpread }">
            <div class="tsc-name-row">
              <span class="tsc-name">{{ pokemonName(m.pokemon) }}</span>
              <span v-for="tp in m.types" :key="tp" class="tsc-type" :style="typeStyle(tp)">{{ t('pokemon.types.' + tp) }}</span>
            </div>
            <div class="tsc-sub">
              <template v-if="m.ability">{{ localizedName(m.ability) }}</template>
              <template v-if="m.ability && m.nature">・</template>
              <template v-if="m.nature">{{ t('pokemon.natures.' + m.nature) }}</template>
              <template v-if="m.heldItem && !itemArt[i]">・{{ localizedName(m.heldItem) }}</template>
            </div>
            <div class="tsc-moves">
              <span
                v-for="(mv, mi) in m.moves"
                :key="mi"
                class="tsc-move"
                :class="{ 'tsc-move-empty': !mv }"
                :style="mv ? { borderLeftColor: typeColor(moveTypeOf(mv)).bg } : null"
              >{{ mv ? localizedName(mv) : '—' }}</span>
            </div>
            <div v-if="m.hasSpread" class="tsc-evs">
              <span
                v-for="s in m.stats"
                :key="s.key"
                class="tsc-ev"
                :class="{ 'tsc-ev-up': s.trend === 'up', 'tsc-ev-down': s.trend === 'down' }"
              >
                <span class="tsc-ev-label">{{ t('teamShareCard.statShort.' + s.key) }}{{ s.trend === 'up' ? '↑' : s.trend === 'down' ? '↓' : '' }}</span>
                <span class="tsc-ev-val">{{ s.points || '-' }}</span>
              </span>
            </div>
          </div>
          <div class="tsc-art">
            <div class="tsc-art-img" :style="bgImage(art[i])"></div>
            <div v-if="itemArt[i]" class="tsc-item"><div class="tsc-item-img" :style="bgImage(itemArt[i])"></div></div>
          </div>
        </template>
      </div>
    </div>

    <div class="tsc-foot">
      <span class="tsc-foot-label">{{ weaknesses.length ? t('teamShareCard.cardWeakness') : t('teamShareCard.cardNoWeakness') }}</span>
      <span class="tsc-foot-types">
        <span v-for="w in weaknesses" :key="w.type" class="tsc-type" :style="typeStyle(w.type)">{{ t('pokemon.types.' + w.type) }} ×{{ w.count }}</span>
      </span>
      <span class="tsc-site">victorpoke-champions.com</span>
    </div>
  </div>
</template>

<style scoped>
.tsc {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 22px 28px 18px;
  background: #14162e;
  color: #f1f2fb;
  font-family: 'Inter', 'Noto Sans TC', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  line-height: 1.2;
  overflow: hidden;
  text-align: left;
}
.tsc *, .tsc *::before, .tsc *::after { box-sizing: border-box; }

.tsc-head {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  flex: none;
  white-space: nowrap;
}
.tsc-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 30px;
  font-weight: 700;
  line-height: 44px;
  color: #ffffff;
}
.tsc-pill {
  flex: none;
  padding: 0 14px;
  border-radius: 8px;
  background: #34388a;
  color: #dcdefd;
  font-size: 18px;
  font-weight: 600;
  line-height: 34px;
}
.tsc-pill-id {
  background: #14162e;
  border: 2px solid #534ab7;
  line-height: 30px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.tsc-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr 1fr;
  gap: 10px 12px;
}
.tsc-cell {
  display: flex;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  padding: 10px 12px 10px 14px;
  border: 3px solid #1e2145;
  border-radius: 12px;
  background: #1e2145;
  overflow: hidden;
}
.tsc-mega { border-color: #e0609a; }
.tsc-empty { background: #181a38; border-color: #181a38; }

.tsc-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
/* 沒有努力值列時，內容靠上排、招式列加高，不要被拉開 */
.tsc-body-compact { justify-content: flex-start; gap: 8px; }
.tsc-body-compact .tsc-move { line-height: 32px; font-size: 17px; }
.tsc-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  white-space: nowrap;
  overflow: hidden;
}
.tsc-name {
  min-width: 0;
  overflow: hidden;
  font-size: 23px;
  font-weight: 700;
  line-height: 30px;
  color: #ffffff;
  margin-right: 4px;
}
.tsc-type {
  flex: none;
  display: inline-block;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 15px;
  font-weight: 600;
  line-height: 24px;
  white-space: nowrap;
}
.tsc-sub {
  height: 22px;
  overflow: hidden;
  white-space: nowrap;
  font-size: 16px;
  line-height: 22px;
  color: #b6b9e0;
}
.tsc-moves {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 6px;
}
.tsc-move {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  padding: 0 8px;
  border-left: 5px solid #3a3e78;
  border-radius: 5px;
  background: #14162e;
  color: #e9eafb;
  font-size: 16px;
  line-height: 26px;
}
.tsc-move-empty { color: #6f73a6; }
.tsc-evs {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}
.tsc-ev {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  border-radius: 5px;
  background: #14162e;
  font-size: 14px;
  line-height: 24px;
}
.tsc-ev-label { color: #b6b9e0; }
.tsc-ev-val { color: #ffffff; font-weight: 700; }
.tsc-ev-up { background: #7a2445; }
.tsc-ev-up .tsc-ev-label { color: #ffd0e0; }
.tsc-ev-down { background: #17477f; }
.tsc-ev-down .tsc-ev-label { color: #cfe3fb; }

.tsc-art {
  position: relative;
  flex: none;
  width: 132px;
}
.tsc-art-img {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background-repeat: no-repeat;
  background-position: center;
  background-size: contain;
}
.tsc-item {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 44px;
  height: 44px;
  border-radius: 22px;
  background: #14162e;
  border: 2px solid #3a3e78;
}
.tsc-item-img {
  position: absolute;
  top: 4px;
  right: 4px;
  bottom: 4px;
  left: 4px;
  background-repeat: no-repeat;
  background-position: center;
  background-size: contain;
  image-rendering: pixelated;
}

.tsc-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  flex: none;
  padding-top: 8px;
  border-top: 2px solid #2c3063;
  white-space: nowrap;
}
.tsc-foot-label { flex: none; font-size: 16px; color: #b6b9e0; }
.tsc-foot-types { flex: 1; min-width: 0; overflow: hidden; display: flex; gap: 6px; }
.tsc-site { flex: none; font-size: 18px; font-weight: 700; color: #ffffff; }
</style>
