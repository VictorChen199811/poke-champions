import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { calculation, query, schedule } from '../../../scripts/builder-impact.mjs'

const flags = { entry: 'generated', dataset: 'example-project.analytics_123', launch: '2027-01-01',
  history: '2026-11-30', through: '2027-02-04', checkpoint: '28' }

function report(rows, { entry = 'generated', missing = [], last = 27 } = {}) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE days(day_no, calendar_day, season);
      CREATE TABLE events(day_no, visitor, visit, event_timestamp, batch_page_id, batch_ordering_id,
        batch_event_index, event_name, cohort, mode, method, state, action, result_count, duration,
        region, locale, audience, channel, origin_group, active_flag)`)
    const addDay = db.prepare('INSERT INTO days VALUES (?, ?, ?)')
    for (let i = -32; i <= last; i++) {
      if (!missing.includes(i)) addDay.run(i, String(i).padStart(4,'0'), i < 0 ? 'M9' : 'M10')
    }
    const add = db.prepare('INSERT INTO events VALUES (?,?,?,?,1,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    for (const [visitor, visit, date, events, info = {}] of rows) {
      for (const [index, event] of events.entries()) {
        const { name, method, state, action, total, duration, mode, step } = typeof event === 'string' ? { name: event } : event
        add.run(date, visitor, visit, date * 1000 + visit, step ?? index, name, info.cohort || 'empty',
          mode || 'doubles', method ?? null, state ?? null, action ?? null, total ?? null, duration ?? null,
          info.region || 'Japan', info.locale || 'ja', info.audience || 'returning', info.channel || 'organic', info.origin || 'google', info.active ?? 1)
      }
    }
    const sql = calculation({ entry })
    const i = sql.indexOf('WITH observed AS')
    db.exec(sql.slice(0, i))
    const result = db.prepare(sql.slice(i)).all()
    return (metric, dimension = 'all', bucket = 'all') =>
      result.find(r => r.metric === metric && r.dimension === dimension && r.bucket === bucket)
  } finally { db.close() }
}

const entered = 'builder_enter'
const manual = { name: 'team_complete', method: 'manual' }
const viewed = { name: 'advice_view', method: 'advisor', state: 'applied' }
const preview = { name: 'advice_view', method: 'starter', state: 'preview' }
const offered = { name: 'team_gen_result', state: 'success', total: 3, duration: '3to5s' }
const apply = 'team_gen_apply'
const undo = 'team_gen_undo'

it('anchors independent inclusive checkpoints and caps incomplete daily exports', () => {
  expect(schedule(flags)).toEqual({ baseline: '2026-12-04', checkpointEnd: '2027-01-28', scanEnd: '2027-01-28', ready: true })
  const early = { ...flags, entry: 'starter', checkpoint: 7, launch: '2028-02-28', through: '2028-03-01' }
  expect(schedule(early)).toMatchObject({ checkpointEnd: '2028-03-05', scanEnd: '2028-03-01', ready: false })
  const sql = query({ ...early, seasons: 'M9=2027-01-01,M10=2028-02-29' })
  expect(sql).toContain("BETWEEN '20261130' AND '20280301'")
  expect(sql).toContain("privacy_info.analytics_storage = 'Yes'")
  expect(sql).toContain("key = 'debug_mode'")
  expect(sql).toContain('PRELIMINARY')
  expect(sql).toContain("'2028-02-28' AS launch_date")
  expect(sql).toContain("'2026-11-30' AS history_start")
  expect(sql.indexOf("THEN 'M10'")).toBeLessThan(sql.indexOf("THEN 'M9'"))
  expect(sql).not.toMatch(/page_location|page_referrer|user_id\b/)
})
it.each([{ entry: 'none' }, { dataset: 'x` where true' }, { launch: '2027-02-29' },
  { through: '2026-01-01' }, { history: '2027-02-01' }, { checkpoint: 14 }, { minimum: '-1' }, { seasons: 'invalid' }])(
  'rejects invalid parameters %j', patch => expect(() => query({ ...flags, ...patch })).toThrow())

it('compares ordered empty users and partial sessions with early exposure and missing days reported', () => {
  const row = report([
    ['old',1,-20,[entered,manual,viewed]],
    ['leak',1,-12,[entered,'team_gen_start']],
    ['a',1,0,[entered,entered,manual,viewed,viewed]],
    ['a',2,1,[entered]],
    ['b',1,0,[entered,viewed,{ ...manual, method: 'import' }]],
    ['c',1,0,[entered,manual,{ ...viewed, mode:'singles' }]],
    ['d',1,0,[entered,preview]],
    ['e',1,1,[entered,manual],{ cohort:'partial' }],
    ['e',2,2,[entered,'team_save'],{ cohort:'partial' }],
  ], { missing: [-28] })
  expect(row('empty_experience')).toMatchObject({ before_days:27, after_days:28, incomplete_window:1, spans_seasons:1, season_count:2, excluded_early_sessions:1,
    before_n:1, before_total:1, after_n:1, after_total:4, delta_pp:-75, low_base:1 })
  expect(row('empty_manual').after_n).toBe(2)
  expect(row('import_without_advice').after_n).toBe(1)
  expect(row('preview_only').after_n).toBe(1)
  expect(row('partial_completion').after_rate).toBe(0.5)
})

it('keeps the two first offers separate, ignores adoption in another visit and respects reapply after undo', () => {
  const rows = [
    ['a',1,0,['starter_preview','starter_apply','starter_undo',offered,apply,undo,apply,{name:'opening_view',method:'generated'}]],
    ['a',2,1,[offered,undo]],
    ['b',1,0,[apply,offered,{name:'opening_view',method:'starter'}]],
    ['b',2,1,[offered,apply]],
    ['c',1,0,[{ ...offered,state:'partial',total:1 },apply,undo,'starter_preview','starter_apply']],
    ['d',1,0,[{ ...offered,total:0 },apply]],
    ['e',1,-31,[offered]],
    ['e',2,0,[offered,apply]],
  ]
  const row = report(rows)
  expect(row('adopted')).toMatchObject({ after_n:1, after_total:3 })
  expect(row('undone')).toMatchObject({ after_n:2, after_total:2 })
  expect(row('opening_viewed').after_n).toBe(1)
  const starter = report(rows, { entry:'starter' })
  expect(starter('adopted')).toMatchObject({ after_n:1, after_total:2 })
  expect(starter('undone').after_n).toBe(1)
  expect(starter('opening_viewed').after_n).toBe(0)
})

it('counts distinct mature users only on days 1–7 in a different session', () => {
  const rows = [
    ['a',1,0,[viewed,viewed]], ['a',2,1,['tactic_run']], ['a',3,7,['battle_settled']],
    ['b',1,0,[preview]], ['b',1,1,['battle_settled']], ['b',2,0,['tactic_run']], ['b',3,8,['tactic_run']],
    ['c',1,20,[viewed]], ['c',2,27,['battle_settled']],
    ['d',1,21,[viewed]], ['d',2,22,['tactic_run']],
    ['e',1,-30,[viewed]], ['e',2,0,[viewed]], ['e',3,3,['battle_settled']],
    ['f',1,-1,[viewed]], ['f',2,0,['battle_settled']],
  ]
  const row = report(rows)
  expect(row('return_any')).toMatchObject({ before_rate:null, after_total:3, after_n:2 })
  expect(row('return_any','format','doubles').after_total).toBe(3)
  expect(row('return_battle').after_n).toBe(2)
  expect(row('return_simulation').after_n).toBe(1)
  expect(row('pending_followup')).toMatchObject({ before_n:1, after_n:1 })
  expect(report(rows, { missing:[5] })('return_any').after_total).toBe(1)
  expect(report([['a',1,0,[viewed]]], { last:6 })('return_any').after_rate).toBeNull()
})

it('reports ordered funnel steps, locale, region, visits, active users and error buckets independently', () => {
  const row = report([
    ['a',1,0,['pokemon_search','pokemon_detail_view','damage_calculate',entered,manual,'team_share'],{locale:'en'}],
    ['a',2,1,[entered,'pokemon_search','speed_compare','pokemon_detail_view','team_save'],{locale:'en'}],
    ['b',1,0,[entered,'team_gen_start',{...offered,state:'cancelled',duration:'lt1s',total:0},
      {name:'builder_issue',method:'generated',action:'apply'}, {name:'builder_issue',method:'starter',action:'load'}],
    {region:'other',active:0,channel:'referral',audience:'new'}],
  ])
  expect(row('sessions','region','Japan').after_n).toBe(2)
  expect(row('active_users','region','Japan').after_n).toBe(1)
  expect(row('sessions','locale','ja').after_n).toBe(1)
  expect(row('sessions','channel','organic').after_n).toBe(2)
  expect(row('sessions','traffic_source','google').after_n).toBe(3)
  expect(row('sessions','method','manual').after_n).toBe(1)
  expect(row('detail_tool').after_rate).toBe(0.5)
  expect(row('builder_save_or_share').after_n).toBe(1)
  for (const key of ['cancelled','under_1s','write_failures','failures','starts_without_offer']) expect(row(key).after_n).toBe(1)
  expect(row('load_failures').after_n).toBe(0)
})

it('marks unavailable windows and does not mistake old undos or full drafts for losses', () => {
  expect(report([], { last: -29 })(null, null, null)).toMatchObject({
    incomplete_window: 1, before_days: 0, after_days: 0, before_rate: null, after_rate: null,
  })
  const row = report([
    ['a',1,0,[entered,offered,undo,apply]],
    ['b',1,0,[entered], { cohort:'full' }],
  ])
  expect(row('undone')).toMatchObject({ after_n:0, after_total:1 })
  expect(row('builder_incomplete').after_total).toBe(1)
})
