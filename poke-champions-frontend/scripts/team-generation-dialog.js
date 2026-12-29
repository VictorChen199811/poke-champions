// Development-only, isolated from saved teams, navigation, analytics and the production build.
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import '../src/style.css'
import i18n, { loadLocale, SUPPORTED_LOCALES } from '../src/i18n'
import { pokemonRosterApi } from '../src/api/pokemonRoster'
import TeamGeneration from '../src/components/TeamGeneration.vue'

export async function measureDialog({ manual, print, frame, p95 }) {
  const locale = new URLSearchParams(location.search).get('lang') || 'zh-TW'
  if (!SUPPORTED_LOCALES.includes(locale)) throw Error('Unknown language')
  const [{ data: roster }] = await Promise.all([pokemonRosterApi.getPokemonList(), loadLocale(locale)])
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:locale', name: 'fixture', component: TeamGeneration }],
  })
  router.beforeEach(async to => {
    await loadLocale(to.params.locale)
    document.documentElement.lang = i18n.global.locale.value = to.params.locale
  })
  await router.push('/' + locale)
  const members = ['whimsicott', null, null, 'garchomp', null, null].map(name => {
    if (!name) return {}
    const pokemon = roster.find(p => p.apiName === name)
    if (!pokemon) throw Error('Missing core: ' + name)
    return { pokemon, moves: [null, null, null, null], statPoints: {}, nature: 'serious' }
  })
  let close
  const closed = new Promise(resolve => { close = resolve })
  let stopped = false
  const app = createApp({
    render: () => h(TeamGeneration, {
      roster, members, format: 'doubles', rulesVersion: import.meta.env.VITE_VGC_META_FORMAT || 'M-D',
      onClose() { stopped = true; close() },
      onApply() { print('測試結束，未寫入草稿'); close() },
    }),
  })
  const query = selector => document.querySelector('.base-modal ' + selector)
  const button = key => [...document.querySelectorAll('.base-modal-footer button:enabled')]
    .find(el => el.innerText.trim() === i18n.global.t('generation.' + key) && el.getClientRects().length)
  const wait = async check => {
    const start = performance.now()
    while (true) {
      if (stopped || document.hidden) throw Error('測試中斷，請保持分頁在前景')
      if (query('[role=alert]')) throw Error(query('[role=alert]').innerText)
      if (check()) return
      if (performance.now() - start > 30000) throw Error('等待彈窗逾時')
      await frame()
    }
  }
  const ready = () => button('start') && !query('progress') && query('.panel') === document.activeElement
  const onCancel = event => {
    if (!event.target.closest('button') || event.target.closest('button') !== button('cancel')) return
    const start = event.timeStamp
    const trusted = event.isTrusted
    nextTick(async () => {
      await frame()
      await frame()
      if (!stopped) print((trusted ? '手動' : '自動') + '取消至第二畫格 ' +
        Math.round(performance.now() - start) + ' ms · ' + (ready() ? '可重試' : '未就緒'))
    })
  }
  app.use(i18n).use(router).mount('#fixture')
  try {
    await nextTick()
    if (manual) {
      document.addEventListener('click', onCancel, true)
      await closed
      return
    }
    const tactic = query('.options select')
    tactic.value = 'tailwind'
    tactic.dispatchEvent(new Event('change', { bubbles: true }))
    query('.confirm input')?.click()
    await nextTick()
    const cached = [], cancelled = []
    for (let i = 0; i <= 20; i++) {
      await wait(() => button('start'))
      const start = performance.now()
      button('start').click()
      await wait(() => query('.comparison .choices')?.children.length === 3)
      await frame()
      const elapsed = performance.now() - start
      if (i) cached.push(elapsed)
      else {
        print('首次按下生成至三案顯示（含資料載入） ' + Math.round(elapsed) + ' ms')
        print(query('.comparison > p')?.innerText || '請確認對手樣本')
      }
      button('back').click()
      await nextTick()
      button('start').click()
      // Wait for the worker, not just the initial loading message.
      await wait(() => {
        if (query('.comparison')) throw Error('錯過取消時機')
        const label = query('[role=status] progress')?.getAttribute('aria-label')
        return label && label !== i18n.global.t('generation.load') && button('cancel')
      })
      if (query('[role=status]') !== document.activeElement) throw Error('進度未取得焦點')
      const cancel = button('cancel')
      cancel.focus()
      const at = performance.now()
      cancel.click()
      await frame()
      await wait(ready)
      await frame()
      const latency = performance.now() - at
      if (i) cancelled.push(latency)
      print(i + ' · 生成 ' + Math.round(elapsed) + ' ms · 程式點擊取消至可重試 ' + Math.round(latency) + ' ms')
    }
    print('20 次快取三案 P95 ' + Math.round(p95(cached)) + ' ms · 取消 P95 ' +
      Math.round(p95(cancelled)) + ' ms · 最慢 ' + Math.round(Math.max(...cancelled)) + ' ms')
  } finally {
    document.removeEventListener('click', onCancel, true)
    app.unmount()
    document.documentElement.lang = 'zh-TW'
  }
}
