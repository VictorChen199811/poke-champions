import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'

// Substitute only the BigQuery export reader. Run the actual window functions,
// ordered joins, exclusions and rate denominators against closed synthetic data.
const sql = readFileSync(new URL('../../../scripts/builder-baseline.sql', import.meta.url), 'utf8')
function report(rows) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE raw(event_date, visitor, visit, event_timestamp, batch_page_id,
      batch_ordering_id, batch_event_index, event_name, cohort, mode, method, state)`)
    const insert = db.prepare("INSERT INTO raw VALUES ('20261229', ?, ?, 1, 1, 1, ?, ?, ?, ?, ?, ?)")
    for (const [visitor, visit, group, ...steps] of rows) {
      steps.forEach((event, i) => {
        const [name, source, state, mode = 'doubles'] = event
        insert.run(visitor, visit, i, name, group, mode, source || null, state || null)
      })
    }
    return db.prepare('WITH ' + sql.slice(sql.indexOf('ordered AS ('))).all()
  } finally { db.close() }
}
const enter = ['builder_enter']
const manual = ['team_complete', 'manual']
const imported = ['team_complete', 'import']
const viewed = ['advice_view', 'advisor', 'applied']

it('counts distinct empty users, ordered same-session advice and partial sessions separately', () => {
  const [empty, full, partial] = report([
    ['a', 1, 'empty', enter, enter, manual, viewed, viewed],
    ['a', 2, 'empty', enter, imported],
    ['b', 1, 'empty', enter, viewed, imported],
    ['b', 2, 'empty', enter, viewed],
    ['c', 1, 'empty', enter, manual, ['advice_view', 'advisor', 'other']],
    ['d', 1, 'empty', enter, imported, ['advice_view', 'advisor', 'applied', 'singles']],
    ['e', 1, 'empty', enter, ['team_gen_start'], manual, viewed],
    ['a', 3, 'partial', enter, manual, manual],
    ['a', 4, 'partial', enter, ['team_create'], ['team_save']],
    ['a', 5, 'full', enter, viewed],
    ['x', null, 'full', enter, manual],
    ['y', 1, 'full', manual],
  ])
  expect(empty).toMatchObject({ users_entered: 4, users_completed_and_viewed: 1, duplicate_entries: 1,
    empty_experience_rate: 0.25, empty_manual_rate: 0.5, excluded_phase9_sessions: 1, import_without_advice: 3 })
  expect(full).toMatchObject({ sessions_entered: 1, sessions_completed: 0, partial_completion_rate: null })
  expect(partial).toMatchObject({ users_entered: 1, sessions_entered: 2, sessions_completed: 1, partial_completion_rate: 0.5 })
})

it('does not report a zero conversion rate for an empty denominator', () => {
  expect(report([])).toEqual([])
  expect(report([['x', 1, 'empty', enter, ['starter_preview']]])[0])
    .toMatchObject({ excluded_phase9_sessions: 1, users_entered: 0, empty_experience_rate: null })
})
