<script setup>
// 猜拳，贏的人選先攻或後攻。只負責畫面：出什麼拳、對手出了沒、結果如何都由外面給，
// 所以對電腦（本機決定）和好友對戰（伺服器決定）共用同一個元件。
import { useI18n } from 'vue-i18n'

defineProps({
  /** 自己這一輪出的拳；還沒出是 null。重新整理後只知道「出過了」時給 'unknown' */
  picked: { type: String, default: null },
  foePicked: { type: Boolean, default: false },
  foeName: { type: String, required: true },
  round: { type: Number, default: 1 },
  /** 上一輪平手時雙方出的拳 { mine, theirs } */
  tie: { type: Object, default: null },
  /** 分出勝負：{ mine, theirs, youWon, youFirst }；贏的人還沒選先後攻時 youFirst 是 null */
  result: { type: Object, default: null },
  /** 剩餘時間的文字；沒有時限就不顯示 */
  timeText: { type: String, default: '' },
  timeLow: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
defineEmits(['pick', 'order'])

const { t } = useI18n()
const HANDS = ['rock', 'paper', 'scissors']
const ICON = { rock: '✊', paper: '🖐️', scissors: '✌️' }
</script>

<template>
  <section class="rps" aria-labelledby="rps-title">
    <h2 id="rps-title" class="rps__title">{{ t('plakoro.rps.title') }}</h2>

    <!-- 結果：雙方出的拳，贏的人選先攻或後攻 -->
    <template v-if="result">
      <div class="rps__versus" role="status" aria-live="assertive">
        <p class="rps__hand" :class="{ 'rps__hand--win': result.youWon }">
          <span class="rps__icon" aria-hidden="true">{{ ICON[result.mine] }}</span>
          <span class="rps__who">{{ t('plakoro.board.you') }} · {{ t(`plakoro.rps.${result.mine}`) }}</span>
        </p>
        <span class="rps__vs">vs</span>
        <p class="rps__hand" :class="{ 'rps__hand--win': !result.youWon }">
          <span class="rps__icon" aria-hidden="true">{{ ICON[result.theirs] }}</span>
          <span class="rps__who">{{ foeName }} · {{ t(`plakoro.rps.${result.theirs}`) }}</span>
        </p>
      </div>
      <template v-if="result.youFirst == null">
        <p class="rps__result" :class="{ 'rps__result--win': result.youWon }" role="status">
          {{ result.youWon ? t('plakoro.rps.winChoose') : t('plakoro.rps.foeChoosing', { who: foeName }) }}
        </p>
        <div v-if="result.youWon" class="rps__choices rps__choices--order" role="group" :aria-label="t('plakoro.rps.orderPick')">
          <button type="button" class="rps__choice rps__choice--order" :disabled="disabled" @click="$emit('order', true)">{{ t('plakoro.rps.goFirst') }}</button>
          <button type="button" class="rps__choice rps__choice--order" :disabled="disabled" @click="$emit('order', false)">{{ t('plakoro.rps.goSecond') }}</button>
        </div>
        <p v-if="timeText" class="rps__time" :class="{ 'rps__time--low': timeLow }" role="timer">{{ t('plakoro.rps.time', { time: timeText }) }}</p>
        <slot />
      </template>
      <p v-else class="rps__result" :class="{ 'rps__result--win': result.youWon }">
        {{ t(`plakoro.rps.${result.youWon ? 'you' : 'foe'}Chose${result.youWon === result.youFirst ? 'First' : 'Second'}`, { who: foeName }) }}
      </p>
    </template>

    <template v-else>
      <p class="rps__desc">
        {{ t('plakoro.rps.desc') }}
        <span v-if="round > 1" class="rps__round">{{ t('plakoro.rps.round', { n: round }) }}</span>
      </p>
      <p v-if="tie" class="rps__tie" role="status">
        {{ t('plakoro.rps.tie') }}
        <span aria-hidden="true">{{ ICON[tie.mine] }} vs {{ ICON[tie.theirs] }}</span>
      </p>
      <div class="rps__choices" role="group" :aria-label="t('plakoro.rps.pick')">
        <button
          v-for="hand in HANDS"
          :key="hand"
          type="button"
          class="rps__choice"
          :class="{ 'rps__choice--on': picked === hand }"
          :disabled="disabled || !!picked"
          :aria-pressed="picked === hand"
          @click="$emit('pick', hand)"
        >
          <span class="rps__icon" aria-hidden="true">{{ ICON[hand] }}</span>
          <span>{{ t(`plakoro.rps.${hand}`) }}</span>
        </button>
      </div>
      <p class="rps__status" role="status">
        <template v-if="picked">
          {{ picked === 'unknown' ? t('plakoro.rps.picked') : t('plakoro.rps.youPicked', { hand: t(`plakoro.rps.${picked}`) }) }}
          {{ t('plakoro.rps.waitingFoe', { who: foeName }) }}
        </template>
        <template v-else>{{ foePicked ? t('plakoro.rps.foePicked', { who: foeName }) : t('plakoro.rps.choose') }}</template>
      </p>
      <p v-if="timeText" class="rps__time" :class="{ 'rps__time--low': timeLow }" role="timer">{{ t('plakoro.rps.time', { time: timeText }) }}</p>
      <slot />
    </template>
  </section>
</template>

<style scoped>
.rps { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 20px 16px; text-align: center; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.rps__title { font-size: var(--fs-xl); }
.rps__desc, .rps__status { font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); }
.rps__round { margin-left: 6px; font-weight: 700; color: var(--text-primary); }
.rps__tie { padding: 6px 14px; font-weight: 800; color: var(--warning); background: var(--bg-elevated); border: 1px solid var(--warning); border-radius: 999px; }
.rps__tie span { margin-left: 6px; }
.rps__choices { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; width: 100%; max-width: 420px; }
.rps__choice {
  display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 96px; padding: 12px 6px;
  font: inherit; font-size: var(--fs-md); font-weight: 800; color: var(--text-primary);
  background: var(--bg-elevated); border: 2px solid var(--border-light); border-radius: var(--radius); cursor: pointer;
}
.rps__choices--order { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 320px; }
.rps__choice--order { padding: 14px 8px; font-size: var(--fs-lg); }
.rps__choice:hover:not(:disabled) { border-color: var(--accent-strong); background: var(--bg-card-hover); }
.rps__choice:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.rps__choice:disabled { cursor: default; opacity: 0.45; }
.rps__choice--on, .rps__choice--on:disabled { opacity: 1; color: var(--accent-text); border-color: var(--accent-strong); background: var(--accent-soft); }
.rps__icon { font-size: 2.4rem; line-height: 1.1; }
.rps__time { font-weight: 800; font-variant-numeric: tabular-nums; }
.rps__time--low { color: var(--warning); }

.rps__versus { display: flex; align-items: center; justify-content: center; gap: 14px; }
.rps__hand { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 110px; padding: 12px; border: 2px solid var(--border); border-radius: var(--radius); opacity: 0.6; }
.rps__hand--win { opacity: 1; border-color: var(--success); }
.rps__hand .rps__icon { font-size: 3.2rem; }
.rps__who { font-size: var(--fs-sm); font-weight: 700; overflow-wrap: anywhere; }
.rps__vs { font-weight: 700; color: var(--text-muted); }
.rps__result { font-size: var(--fs-xl); font-weight: 800; }
.rps__result--win { color: var(--success); }
</style>
