// Phase 8. Generate read-only request specs, then render their aggregate rows offline.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

const day = 86400000
function shift(value, n) {
  const date = new Date(value)
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) throw Error('Expected YYYY-MM-DD')
  return new Date(+date + day * n).toISOString().slice(0, 10)
}

const milestones = [7, 28, 30, 60, 90]
export function windows({ day0, through, checkpoint }) {
  const n = Number(checkpoint)
  if (!milestones.includes(n)) throw Error('Expected checkpoint 7, 28, 30, 60 or 90')
  if (shift(through, 0) < shift(day0, n)) throw Error('Checkpoint not yet complete')
  const length = Math.min(28, n)
  return {
    before: [shift(day0, -length), shift(day0, -1)],
    after: [shift(day0, n - length + 1), shift(day0, n)],
    rolling: [shift(through, -27), through],
  }
}

const traffic = ['active_users', 'sessions', 'engaged_sessions']
const organic = 'session_default_channel_group'
const locale = 'customevent_site_locale'
const jp = [['country', 'eq', 'Japan']]
const events = ['event_name', 'active_users', 'sessions', 'event_count']
const core = ['pokemon_search', 'advanced_filter_apply', 'pokemon_detail_view', 'damage_calculate',
  'speed_compare', 'team_create', 'team_save', 'team_share', 'guide_read', 'language_switch']
const specs = {
  all: [traffic],
  region: [['country', ...traffic]],
  channels: [[organic, ...traffic]],
  jpChannels: [[organic, ...traffic], jp],
  languages: [[locale, ...traffic]],
  pageLanguages: [[locale, ...traffic], [['event_name', 'eq', 'page_view']]],
  jpAudience: [['new_vs_returning', ...traffic], jp],
  events: [events],
  jpEvents: [events, jp],
  search: [['date', 'impressions', 'clicks'], [], 'searchconsole'],
  jpSearch: [['date', 'impressions', 'clicks'], jp, 'searchconsole'],
}

export function requests(options) {
  const reports = {}
  for (const [period, [date_from, date_to]] of Object.entries(windows(options))) {
    for (const [key, [fields, filters = [], connector = 'googleanalytics4']] of Object.entries(specs)) {
      const account = connector === 'searchconsole' ? 'sc-domain:victorpoke-champions.com' : '532572174'
      reports[period + '.' + key] = {
        request: { connector, accounts: [account], date_from, date_to, fields, filters },
        data: null,
      }
    }
  }
  return { day0: options.day0, through: options.through, checkpoint: Number(options.checkpoint), reports }
}

// Never sum distinct users or sessions across dimension values. Country, language,
// channel and new/returning audiences can overlap.
const segments = [
  ['全站', 'all'], ['日本地區', 'region', 'Japan'],
  ['自然搜尋', 'channels', 'Organic Search'], ['日本地區的自然搜尋', 'jpChannels', 'Organic Search'],
  ['日本新訪', 'jpAudience', 'new'], ['日本回訪', 'jpAudience', 'returning'],
  ['日文事件', 'languages', 'ja'], ['繁中事件', 'languages', 'zh-TW'], ['英文事件', 'languages', 'en'],
  ['日文瀏覽事件', 'pageLanguages', 'ja'], ['繁中瀏覽事件', 'pageLanguages', 'zh-TW'],
  ['英文瀏覽事件', 'pageLanguages', 'en'], ['瀏覽事件未標語言', 'pageLanguages', '(not set)'],
]
function number(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error('Expected a non-negative integer')
  return value
}
const percent = (n, d) => d ? (100 * n / d).toFixed(2) + '%' : '—'
const count = n => n == null ? '—' : n.toLocaleString('en-US')

export function summary(input) {
  const expected = requests(input)
  if (!Object.keys(expected.reports).some(id => input.reports?.[id]?.data?.length)) {
    throw Error('No aggregate rows supplied')
  }
  return Object.entries(windows(input)).map(([period, [start, end]]) => {
    function rows(key) {
      const id = period + '.' + key
      const report = input.reports[id]
      if (!report) return []
      const request = expected.reports[id].request
      for (const [field, value] of Object.entries(request)) {
        if (JSON.stringify(report.request?.[field]) !== JSON.stringify(value)) throw Error('Mismatched ' + id + ' ' + field)
      }
      if (report.data == null) return []
      if (!Array.isArray(report.data)) throw Error('Expected rows in ' + id)
      return report.data
    }
    function one(key, value) {
      const matches = rows(key).filter(r => value == null || r[specs[key][0][0]] === value)
      if (matches.length > 1) throw Error('Duplicate aggregate in ' + key)
      return matches[0]
    }
    const audiences = segments.map(([label, key, value]) => {
      const r = one(key, value)
      if (!r) return [label, null, null, null]
      const [active, sessions, engaged] = traffic.map(k => number(r[k]))
      if (engaged > sessions) throw Error('Engaged sessions exceed sessions')
      return [label, active, sessions, engaged]
    })
    const search = ['search', 'jpSearch'].map(key => {
      const seen = new Set()
      let clicks = 0, impressions = 0
      for (const row of rows(key)) {
        const d = shift(row.date, 0)
        if (d < start || d > end || seen.has(d)) throw Error('Invalid or duplicate search day')
        seen.add(d)
        clicks += number(row.clicks)
        impressions += number(row.impressions)
      }
      const days = period === 'rolling' ? 28 : Math.min(28, expected.checkpoint)
      return seen.size === days ? { days, impressions, clicks } : { days: seen.size }
    })
    const actions = core.map(name => [name, ...['events', 'jpEvents'].map(key => {
      const row = one(key, name)
      return row ? number(row.event_count) : null
    })])
    return { period, start, end, audiences, search, actions }
  })
}

export function markdown(input) {
  const [before, after, rolling] = summary(input)
  const lines = ['# 日本市場成長追蹤', '',
    '第 0 天為 ' + input.day0 + '。資料截至 ' + input.through + '。前後各取 ' + Math.min(28, input.checkpoint) + ' 個完整日，排除驗收當日。',
    '', ...milestones.map(n => '- 第 ' + n + ' 天　' + shift(input.day0, n) + (shift(input.day0, n) > input.through ? '（待取樣）' : '')), '']
  function table(headers, rows) {
    for (const cells of [headers, headers.map(() => '---'), ...rows]) lines.push('| ' + cells.join(' | ') + ' |')
    lines.push('')
  }
  for (const [label, data] of [['最近 28 天', rolling], ['驗收前', before], ['檢查期', after]]) {
    lines.push('## ' + label + '（' + data.start + ' 至 ' + data.end + '）', '')
    table(['GA4 分組', '活躍使用者', '工作階段', '互動工作階段', '互動率'],
      data.audiences.map(([key, a, s, e]) => [key, count(a), count(s), count(e), percent(e, s)]))
    table(['Google 搜尋', '有資料日數', '曝光', '點擊', 'CTR'], data.search.map((r, i) =>
      [i ? '日本地區' : '全站', r.days, count(r.impressions), count(r.clicks), percent(r.clicks, r.impressions)]))
  }
  lines.push('## 第 ' + input.checkpoint + ' 天與驗收前比較', '')
  const delta = (a, b, rate) => {
    if (a == null || b == null) return '—'
    const diff = b - a
    return (diff > 0 ? '+' : '') + (rate ? (diff * 100).toFixed(2) + ' 個百分點' : count(diff))
  }
  const indicators = data => {
    const [, active, sessions, engaged] = data.audiences[1]
    const { impressions, clicks } = data.search[1]
    return [active, sessions, impressions, clicks, impressions ? clicks / impressions : null, sessions ? engaged / sessions : null]
  }
  const a = indicators(before), b = indicators(after)
  table(['日本地區', '驗收前', '檢查期', '差異'], ['活躍使用者', '工作階段', '曝光', '點擊', 'CTR', '互動率']
    .map((key, i) => {
      const fmt = x => i >= 4 && x != null ? percent(x, 1) : count(x)
      return [key, fmt(a[i]), fmt(b[i]), delta(a[i], b[i], i >= 4)]
    }))
  lines.push('## 核心事件次數', '')
  table(['事件', '驗收前全站', '檢查期全站', '檢查期日本', '近 28 天全站', '近 28 天日本'],
    after.actions.map(([name, all, japan], i) => [name, ...[before.actions[i][1], all, japan, ...rolling.actions[i].slice(1)].map(count)]))
  lines.push('分組可能重疊。事件語言只涵蓋帶 site_locale 的操作。日本回訪採 GA4 returning 分類。缺列、分母為零或搜尋日數不足以「—」標示。', '',
    '事件次數無法還原同次操作先後或七日回訪。詳見[報表口徑與資料限制](growth.md)。', '')
  return lines.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: Object.fromEntries(
    ['day0', 'through', 'checkpoint', 'input'].map(k => [k, { type: 'string' }])) })
  try {
    if (values.input && Object.keys(values).length !== 1) throw Error('Use --input by itself')
    if (values.input) process.stdout.write(markdown(JSON.parse(readFileSync(values.input, 'utf8'))))
    else console.log(JSON.stringify(requests(values), null, 2))
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}
