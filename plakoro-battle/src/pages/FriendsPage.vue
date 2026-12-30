<script setup>
// 好友：自己的好友代碼、加好友、好友邀請、好友名單、從名單邀請對戰。
// 邀請對戰會開一個好友對戰的房間，對方接受後進同一個房間，之後就是原本的房間流程。
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PkButton from '../components/ui/PkButton.vue'
import PkSegmented from '../components/ui/PkSegmented.vue'
import { FORMATS, savedFormat, saveFormat } from '../game/online/roomClient.js'
import { account, signIn } from '../game/account/auth.js'
import {
  friends, liveInvites, FRIEND_CODE_RE, cleanFriendCode, friendErrorText,
  renameSelf, sendRequest, acceptRequest, declineRequest, cancelRequest, removeFriend, inviteFriend, dismissInvite, takeInvite,
} from '../game/account/friends.js'

const NAME_MAX = 16

const { t, te, locale } = useI18n()
const route = useRoute()
const router = useRouter()

const busy = ref(false)
const error = ref('')
const notice = ref('')
async function run(fn) {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await fn()
    return true
  } catch (e) {
    error.value = friendErrorText(t, te, e)
    return false
  } finally {
    busy.value = false
  }
}
const doSignIn = () => run(async () => {
  try {
    await signIn()
  } catch {
    throw { code: 'sign-in-failed' }
  }
})
const who = (name) => name || t('friends.unnamed')

// ── 自己的代碼與暱稱 ──
const shareUrl = computed(() => `${location.origin}${router.resolve({ name: 'friends-add', params: { locale: locale.value, friendCode: friends.code } }).href}`)
const copied = ref('')
const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
async function share() {
  try {
    await navigator.share({ title: t('friends.title'), text: t('friends.shareText', { code: friends.code }), url: shareUrl.value })
  } catch {
    // 使用者關掉分享面板不算錯誤
  }
}
async function copy(what, value) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = what
    setTimeout(() => { if (copied.value === what) copied.value = '' }, 1800)
  } catch {
    error.value = t('friends.copyFailed')
  }
}
const nickname = ref('')
watch(() => friends.name, (name) => { nickname.value = name }, { immediate: true })
const nicknameChanged = computed(() => nickname.value.trim() !== '' && nickname.value.trim() !== friends.name)
const saveNickname = () => run(async () => {
  await renameSelf(nickname.value)
  notice.value = t('friends.nicknameSaved')
})

// ── 加好友：輸入代碼，或從朋友給的連結進來（代碼已經填好，按一下就寄出） ──
const codeInput = ref('')
const addCode = computed(() => cleanFriendCode(codeInput.value))
const fromLink = computed(() => (typeof route.params.friendCode === 'string' ? cleanFriendCode(route.params.friendCode) : ''))
watch(fromLink, (code) => { if (code) codeInput.value = code }, { immediate: true })
const isOwnCode = computed(() => !!friends.code && addCode.value === friends.code)
async function add() {
  if (!FRIEND_CODE_RE.test(addCode.value)) {
    error.value = t('friends.errors.bad-friend-code')
    return
  }
  const ok = await run(async () => {
    const res = await sendRequest(addCode.value)
    notice.value = t(res.status === 'friends' ? 'friends.nowFriends' : 'friends.sentTo', { who: who(res.name) })
  })
  if (!ok) return
  codeInput.value = ''
  // 連結用過了，網址換回好友頁，重新整理時不會再問一次
  if (fromLink.value) router.replace({ name: 'friends', params: { locale: locale.value } })
}

// ── 好友邀請 ──
const accept = (r) => run(async () => {
  await acceptRequest(r.uid)
  notice.value = t('friends.nowFriends', { who: who(r.name) })
})
const decline = (r) => run(() => declineRequest(r.uid))
const cancel = (r) => run(() => cancelRequest(r.uid))

// ── 好友名單 ──
const removing = ref('')
async function remove(f) {
  await run(() => removeFriend(f.uid))
  removing.value = ''
}
const goRoom = (code) => router.push({ name: 'pvp-room', params: { locale: locale.value, code } })
// 邀請對戰用的賽制：和大廳開房間共用同一個記憶
const format = ref(savedFormat())
const formatOptions = computed(() => FORMATS.map((value) => ({ value, label: t(`pvp.format.${value}`) })))
async function challenge(f) {
  let code = null
  saveFormat(format.value)
  await run(async () => { code = await inviteFriend(f.uid, undefined, format.value) })
  if (code) goRoom(code)
}
const joinInvite = (invite) => goRoom(takeInvite(invite))
</script>

<template>
  <div class="container fr">
    <header>
      <p class="fr__eyebrow">{{ t('plakoro.eyebrow') }}</p>
      <h1 class="fr__title">{{ t('friends.title') }}</h1>
      <p class="fr__desc">{{ t('friends.desc') }}</p>
    </header>

    <p v-if="error" class="fr__error" role="alert">{{ error }}</p>
    <p v-else-if="notice" class="fr__notice" role="status">{{ notice }}</p>

    <p v-if="!account.ready" class="fr__hint" role="status">{{ t('friends.loading') }}</p>

    <section v-else-if="!account.user" class="fr__panel fr__panel--center">
      <h2 class="fr__h2">{{ fromLink ? t('friends.signInForLink') : t('friends.signInTitle') }}</h2>
      <p class="fr__hint">{{ t('friends.signInDesc') }}</p>
      <PkButton variant="primary" :disabled="busy" @click="doSignIn">{{ t('account.signInGoogle') }}</PkButton>
      <RouterLink :to="{ name: 'pvp', params: { locale } }" class="fr__link">{{ t('site.nav.pvp') }} →</RouterLink>
    </section>

    <p v-else-if="!friends.loaded" class="fr__hint" role="status">{{ t('friends.loading') }}</p>

    <template v-else>
      <!-- 好友寄來的對戰邀請：放最上面，一進來就看到 -->
      <section v-if="liveInvites.length" class="fr__panel fr__panel--hot" aria-labelledby="fr-invites">
        <h2 id="fr-invites" class="fr__h2">{{ t('friends.invitesTitle') }}</h2>
        <ul class="fr__list">
          <li v-for="i in liveInvites" :key="i.uid" class="fr__item">
            <span class="fr__name">{{ t('friends.inviteFrom', { who: who(i.name) }) }}<span v-if="i.format === 'bo3'" class="fr__state">{{ t('pvp.format.bo3') }}</span></span>
            <span class="fr__actions">
              <PkButton size="sm" variant="primary" @click="joinInvite(i)">{{ t('friends.join') }}</PkButton>
              <PkButton size="sm" variant="ghost" @click="dismissInvite(i.uid)">{{ t('friends.decline') }}</PkButton>
            </span>
          </li>
        </ul>
      </section>

      <section v-if="friends.requests.length" class="fr__panel" aria-labelledby="fr-requests">
        <h2 id="fr-requests" class="fr__h2">{{ t('friends.requestsTitle') }} <span class="fr__count">{{ friends.requests.length }}</span></h2>
        <ul class="fr__list">
          <li v-for="r in friends.requests" :key="r.uid" class="fr__item">
            <span class="fr__name">{{ who(r.name) }}</span>
            <span class="fr__actions">
              <PkButton size="sm" variant="primary" :disabled="busy" @click="accept(r)">{{ t('friends.accept') }}</PkButton>
              <PkButton size="sm" variant="ghost" :disabled="busy" @click="decline(r)">{{ t('friends.decline') }}</PkButton>
            </span>
          </li>
        </ul>
      </section>

      <section class="fr__panel" aria-labelledby="fr-list">
        <h2 id="fr-list" class="fr__h2">{{ t('friends.listTitle') }} <span class="fr__count">{{ friends.friends.length }}</span></h2>
        <p v-if="!friends.friends.length" class="fr__hint">{{ t('friends.empty') }}</p>
        <template v-else>
          <div class="fr__format">
            <span class="fr__hint">{{ t('pvp.format.label') }}</span>
            <PkSegmented v-model="format" :options="formatOptions" :aria-label="t('pvp.format.label')" />
          </div>
          <ul class="fr__list">
            <li v-for="f in friends.friends" :key="f.uid" class="fr__item">
              <span class="fr__dot" :class="{ 'fr__dot--on': friends.online[f.uid] }" aria-hidden="true" />
              <span class="fr__name">{{ who(f.name) }}<span class="fr__state">{{ friends.online[f.uid] ? t('friends.online') : t('friends.offline') }}</span></span>
              <span class="fr__actions">
                <template v-if="removing === f.uid">
                  <span class="fr__hint">{{ t('friends.removeAsk', { who: who(f.name) }) }}</span>
                  <PkButton size="sm" :disabled="busy" @click="remove(f)">{{ t('friends.removeYes') }}</PkButton>
                  <PkButton size="sm" variant="ghost" @click="removing = ''">{{ t('account.cancel') }}</PkButton>
                </template>
                <template v-else>
                  <PkButton size="sm" variant="primary" :disabled="busy" @click="challenge(f)">{{ t('friends.challenge') }}</PkButton>
                  <PkButton size="sm" variant="ghost" :aria-label="`${t('friends.remove')}${t('site.labelSep')}${who(f.name)}`" @click="removing = f.uid">{{ t('friends.remove') }}</PkButton>
                </template>
              </span>
            </li>
          </ul>
          <p class="fr__hint">{{ t('friends.offlineHint') }}</p>
        </template>
      </section>

      <div class="fr__cols">
        <section class="fr__panel" aria-labelledby="fr-add">
          <h2 id="fr-add" class="fr__h2">{{ t('friends.addTitle') }}</h2>
          <p class="fr__hint">{{ fromLink ? t('friends.addFromLink', { code: fromLink }) : t('friends.addDesc') }}</p>
          <form class="fr__add" @submit.prevent="add">
            <input
              :value="addCode" class="fr__input fr__input--code" type="text" inputmode="latin" autocapitalize="characters"
              autocomplete="off" spellcheck="false" maxlength="8" placeholder="ABCD2345" :aria-label="t('friends.codeLabel')"
              @input="codeInput = $event.target.value"
            />
            <PkButton :variant="addCode.length === 8 ? 'primary' : 'secondary'" :disabled="busy || addCode.length !== 8 || isOwnCode" @click="add">{{ t('friends.send') }}</PkButton>
          </form>
          <p v-if="isOwnCode" class="fr__hint">{{ t('friends.errors.friend-self') }}</p>
          <template v-if="friends.sent.length">
            <h3 class="fr__h3">{{ t('friends.sentTitle') }}</h3>
            <ul class="fr__list">
              <li v-for="r in friends.sent" :key="r.uid" class="fr__item">
                <span class="fr__name">{{ who(r.name) }}<span class="fr__state">{{ t('friends.waitingReply') }}</span></span>
                <span class="fr__actions"><PkButton size="sm" variant="ghost" :disabled="busy" @click="cancel(r)">{{ t('friends.cancel') }}</PkButton></span>
              </li>
            </ul>
          </template>
        </section>

        <section class="fr__panel" aria-labelledby="fr-code">
          <h2 id="fr-code" class="fr__h2">{{ t('friends.myCode') }}</h2>
          <p class="fr__hint">{{ t('friends.myCodeDesc') }}</p>
          <p v-if="friends.code" class="fr__bigcode">{{ friends.code }}</p>
          <p v-else class="fr__hint" role="status">{{ t('friends.loading') }}</p>
          <div v-if="friends.code" class="fr__row">
            <PkButton v-if="canShare" size="sm" variant="primary" @click="share">{{ t('friends.share') }}</PkButton>
            <PkButton size="sm" :variant="canShare ? 'secondary' : 'primary'" @click="copy('link', shareUrl)">{{ copied === 'link' ? t('friends.copied') : t('friends.copyLink') }}</PkButton>
            <PkButton size="sm" @click="copy('code', friends.code)">{{ copied === 'code' ? t('friends.copied') : t('friends.copyCode') }}</PkButton>
          </div>
          <form class="fr__add" @submit.prevent="saveNickname">
            <label class="fr__field">
              <span class="fr__label">{{ t('friends.nickname') }}</span>
              <input v-model="nickname" class="fr__input" type="text" :maxlength="NAME_MAX" autocomplete="nickname" />
            </label>
            <PkButton :disabled="busy || !nicknameChanged" @click="saveNickname">{{ t('friends.nicknameSave') }}</PkButton>
          </form>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.fr { display: flex; flex-direction: column; gap: 14px; }
.fr__eyebrow { font-size: var(--fs-xs); font-weight: 800; letter-spacing: 0.08em; color: var(--accent-text); }
.fr__title { font-size: var(--fs-title); }
.fr__desc { margin-top: 6px; color: var(--text-secondary); line-height: 1.7; }
.fr__h2 { font-size: var(--fs-lg); }
.fr__h3 { margin-top: 6px; font-size: var(--fs-md); color: var(--text-secondary); }
.fr__count { margin-left: 6px; font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.fr__hint { font-size: var(--fs-md); line-height: 1.6; color: var(--text-secondary); }
.fr__link { font-size: var(--fs-md); font-weight: 700; text-decoration: none; }
.fr__link:hover { text-decoration: underline; }
.fr__error { padding: 10px 14px; font-weight: 700; color: var(--warning); background: var(--bg-elevated); border: 1px solid var(--warning); border-radius: var(--radius-sm); }
.fr__notice { padding: 10px 14px; font-weight: 700; background: var(--bg-elevated); border: 1px solid var(--success); border-radius: var(--radius-sm); }
.fr__panel { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-width: 0; padding: 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); }
.fr__panel--center { align-items: center; text-align: center; padding: 28px 16px; }
.fr__panel--hot { border-color: var(--accent); background: var(--accent-soft); }
.fr__cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; align-items: start; }

.fr__list { display: flex; flex-direction: column; gap: 8px; width: 100%; list-style: none; }
.fr__item { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; min-height: 52px; padding: 8px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.fr__panel--hot .fr__item { background: var(--bg-card); }
.fr__name { flex: 1 1 120px; min-width: 0; display: flex; flex-direction: column; font-weight: 800; overflow-wrap: anywhere; }
.fr__state { font-size: var(--fs-sm); font-weight: 500; color: var(--text-muted); }
.fr__format { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.fr__dot { flex: none; width: 10px; height: 10px; background: transparent; border: 2px solid var(--text-muted); border-radius: 50%; }
.fr__dot--on { background: var(--success); border-color: var(--success); }
.fr__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; margin-left: auto; }

.fr__add { display: flex; align-items: flex-end; gap: 8px; width: 100%; }
.fr__add :deep(.pk-btn) { flex: none; min-height: 48px; }
.fr__field { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.fr__label { font-size: var(--fs-sm); font-weight: 700; color: var(--text-secondary); }
.fr__input {
  flex: 1; min-width: 0; width: 100%; min-height: 48px; padding: 0 12px;
  /* 16px 以上，iOS 才不會在點輸入框時放大畫面 */
  font: inherit; font-size: var(--fs-base); color: var(--text-primary);
  background: var(--bg-elevated); border: 1px solid var(--border-light); border-radius: var(--radius-sm);
}
.fr__input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.fr__input--code { text-align: center; font-size: var(--fs-xl); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
.fr__bigcode { align-self: center; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: clamp(1.6rem, 7vw, 2.3rem); font-weight: 800; letter-spacing: 0.16em; }
.fr__row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; width: 100%; }
</style>
