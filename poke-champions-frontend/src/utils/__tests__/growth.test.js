import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { markdown, requests, summary, windows } from '../../../scripts/growth.mjs'

const options = { day0: '2026-12-13', through: '2026-12-26', checkpoint: 7 }

it('excludes validation day and waits for complete comparison windows', () => {
  expect(windows(options)).toEqual({
    before: ['2026-12-06','2026-12-12'], after: ['2026-12-14','2026-12-20'],
    rolling: ['2026-11-29','2026-12-26'],
  })
  expect(() => windows({ ...options, checkpoint: 28 })).toThrow(/complete/)
  expect(() => windows({ ...options, day0: '2026-02-29' })).toThrow(/YYYY/)
  expect(() => windows({ ...options, checkpoint: 10 })).toThrow(/checkpoint/)
})

it.each([[28,'2026-12-14','2027-01-10'], [30,'2026-12-16','2027-01-12'],
  [60,'2027-01-15','2027-02-11'], [90,'2027-02-14','2027-03-13']])(
  'holds the baseline fixed at day %i', (checkpoint, start, end) => {
    const w = windows({ ...options, checkpoint, through: end })
    expect(w.before).toEqual(['2026-11-15','2026-12-12'])
    expect(w.after).toEqual([start, end])
  })

it('keeps independent totals, event languages, channels and return classifications', () => {
  const input = requests(options)
  const metrics = { active_users: 9, sessions: 10, engaged_sessions: 7 }
  input.reports['after.region'].data = [{ ...metrics, country: 'Japan' }]
  input.reports['after.languages'].data = [{ ...metrics, active_users: 2, customevent_site_locale: 'ja' }]
  input.reports['after.jpChannels'].data = [{ ...metrics, active_users: 5, session_default_channel_group: 'Organic Search' }]
  input.reports['after.jpAudience'].data = [{ ...metrics, active_users: 4, new_vs_returning: 'returning' }]
  input.reports['after.events'].data = [{ event_name: 'team_create', event_count: 21 }, { event_name: 'private', event_count: 12 }]
  const md = markdown(input)
  expect(md).toContain('日本地區 | 9 | 10 | 7 | 70.00%')
  expect(md).toContain('全站 | — | — | — | —')
  expect(md).toContain('日文事件 | 2')
  expect(md).toContain('日本地區的自然搜尋 | 5')
  expect(md).toContain('日本回訪 | 4')
  expect(md).toContain('team_create | — | 21')
  expect(md).not.toContain('private')
  expect(input.reports['after.jpEvents'].request.filters).toEqual([['country','eq','Japan']])
})

it('computes CTR from totals, suppresses incomplete periods and rejects duplicate dates', () => {
  const input = requests(options)
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: '2026-12-' + (14 + i), impressions: i ? 1 : 94, clicks: i ? 0 : 7,
  }))
  input.reports['after.jpSearch'].data = days
  expect(markdown(input)).toContain('日本地區 | 7 | 100 | 7 | 7.00%')
  days.pop()
  expect(markdown(input)).toContain('日本地區 | 6 | — | — | —')
  days.push(days[0])
  expect(() => summary(input)).toThrow(/duplicate/)
})

it('rejects ambiguous aggregates, impossible counts and mismatched request metadata', () => {
  const input = requests(options)
  expect(() => summary(input)).toThrow(/No aggregate/)
  const r = input.reports['rolling.all']
  r.data = [{ active_users: 0, sessions: 0, engaged_sessions: 0 }]
  expect(markdown(input)).toContain('全站 | 0 | 0 | 0 | —')
  r.data[0].engaged_sessions = 1
  expect(() => summary(input)).toThrow(/exceed/)
  r.data.push(r.data[0])
  expect(() => summary(input)).toThrow(/Duplicate/)
  r.request.date_from = '2026-12-01'
  expect(() => summary(input)).toThrow(/Mismatched/)
})

const sql = readFileSync(new URL('../../../scripts/growth-funnel.sql', import.meta.url), 'utf8')
function funnel(visits, missing = 0) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE days(day_no);
      CREATE TABLE raw(visitor, visit, day_no, in_window, event_name, event_timestamp,
        batch_page_id, batch_ordering_id, batch_event_index, japan, japanese, organic)`)
    for (let n = 1; n <= 10; n++) if (n !== missing) db.prepare('INSERT INTO days VALUES (?)').run(n)
    const insert = db.prepare('INSERT INTO raw VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)')
    for (const [visitor, id, day, events, flags = [1,0,1]] of visits) {
      events.forEach((name, i) => insert.run(visitor, id, day, +(day <= 3),
        name.replace('*',''), day * 100, name.startsWith('*') ? i - 1 : i, ...flags))
    }
    return db.prepare('WITH ' + sql.slice(sql.indexOf('ordered AS ('))).all()
  } finally { db.close() }
}
const search = 'pokemon_search', detail = 'pokemon_detail_view', speed = 'speed_compare'
const build = 'team_create', save = 'team_save'

it('requires strictly ordered steps in one session and permits retries', () => {
  const rows = funnel([
    ['a',1,1,[speed,search,detail,speed,build,save,'team_share']],
    ['b',2,1,[search,'*'+detail,speed,build,save]],
    ['c',3,1,[search,detail,'damage_calculate',save,build], [0,1,0]],
    ['d',4,1,[search,detail]], ['d',5,1,[speed,build,save]],
    ['e',null,1,[search]], ['f',6,4,[search]],
  ])
  expect(rows.find(r => r.segment === 'all')).toMatchObject({ search_sessions: 4, detail_sessions: 3,
    tool_sessions: 2, create_sessions: 2, save_or_share_sessions: 1 })
  expect(rows.find(r => r.segment === 'Japan_organic').search_sessions).toBe(3)
  expect(rows.find(r => r.segment === 'ja').search_sessions).toBe(1)
  expect(sql).not.toMatch(/page_location|page_referrer|user_id\b/)
  expect(sql).toContain("privacy_info.analytics_storage = 'Yes'")
})

it('deduplicates per cohort and counts only new sessions on observed days 1–7', () => {
  const visits = [
    ['a',1,1,[search]], ['a',2,2,[search]], ['a',3,3,[detail]],
    ['b',1,1,[search]], ['b',2,8,[detail]],
    ['c',1,1,[search]], ['c',2,9,[detail]],
    ['d',1,1,[search]], ['d',1,2,[detail]],
    ['e',1,1,[search]], ['e',2,1,[speed]],
  ]
  expect(funnel(visits).find(r => r.segment === 'all')).toMatchObject({
    search_sessions: 6, search_users: 5, eligible_users: 5, returned_users: 2, return_rate: 0.4,
  })
  expect(funnel(visits, 6)[0]).toMatchObject({ eligible_users: 0, returned_users: null, return_rate: null })
})
