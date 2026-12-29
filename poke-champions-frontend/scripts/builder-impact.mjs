// Generate SQL on stdout only. No credentials, API calls or automatic queries.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

const core = readFileSync(new URL('builder-impact.sql', import.meta.url), 'utf8')
const date = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) throw Error('Invalid date: ' + value)
  return Date.parse(value)
}
const iso = ms => new Date(ms).toISOString().slice(0, 10)
const day = 86400000

export function schedule({ launch, history, through, checkpoint }) {
  const start = date(launch)
  if (!['7', '28'].includes(String(checkpoint))) throw Error('Checkpoint must be 7 or 28')
  if (date(history) > date(through)) throw Error('History starts after last available day')
  const end = start + (Number(checkpoint) - 1) * day
  if (date(history) > end) throw Error('History starts after checkpoint')
  return {
    baseline: iso(start - 28 * day), checkpointEnd: iso(end),
    scanEnd: iso(Math.min(end, date(through))), ready: date(through) >= end,
  }
}

function seasonCase(text) {
  if (!text) return "'unknown'"
  const periods = text.split(',').map(pair => {
    const [season, start, extra] = pair.split('=')
    if (!/^M[1-9]\d{0,3}$/.test(season) || extra !== undefined) throw Error('Expected M9=YYYY-MM-DD')
    return { season, start: iso(date(start)) }
  }).sort((a,b) => b.start.localeCompare(a.start))
  if (new Set(periods.map(p => p.start)).size !== periods.length) throw Error('Duplicate season boundary')
  return "CASE " + periods.map(p => "WHEN calendar_day >= '" + p.start + "' THEN '" + p.season + "'").join(' ') + " ELSE 'unknown' END"
}

const dimensions = {
  all: "'all'", region: 'region', locale: 'locale', audience: 'audience',
  channel: 'channel', traffic_source: 'origin_group', season: 'season', cohort: 'initial_group',
  format: 'COALESCE(offer_format, entry_format)', method: 'build_method',
}
const users = predicate => 'COUNT(DISTINCT CASE WHEN ' + predicate + ' THEN visitor END)'
const visits = predicate => 'COUNT(CASE WHEN ' + predicate + ' THEN 1 END)'
const empty = "initial_group = 'empty'"
const partial = "initial_group = 'partial'"
const buildable = "initial_group IN ('empty','partial')"
const mature = 'first_view = 1 AND days_seen = 7'
const offer = 'offered = 1'
const all = 'COUNT(*)'
const metrics = {
  active_users: [users('active_flag = 1')],
  sessions: [all],
  search_sessions: [visits('searched IS NOT NULL'), all],
  search_detail: [visits('detail_step IS NOT NULL'), visits('searched IS NOT NULL')],
  detail_tool: [visits('tool_step IS NOT NULL'), visits('detail_step IS NOT NULL')],
  tool_builder: [visits('built IS NOT NULL'), visits('tool_step IS NOT NULL')],
  builder_save_or_share: [visits('saved = 1'), visits('built IS NOT NULL')],
  builder_sessions: [visits('entry_step IS NOT NULL')],
  builder_incomplete: [visits(buildable + ' AND completion IS NULL'), visits(buildable)],
  empty_experience: [users(empty + ' AND viewed = 1'), users(empty)],
  empty_manual: [users(empty + " AND build_method = 'manual'"), users(empty)],
  preview_only: [visits(empty + ' AND previewed = 1 AND used = 0 AND completion IS NULL'), visits(empty)],
  import_without_advice: [visits("build_method = 'import' AND viewed = 0"), visits("build_method = 'import'")],
  partial_completion: [visits(partial + ' AND completion IS NOT NULL'), visits(partial)],
  starts_without_offer: [visits('started = 1 AND available = 0'), visits('started = 1')],
  adopted: [users(offer + ' AND last_apply > COALESCE(last_undo, 0)'), users(offer)],
  undone: [users(offer + ' AND last_undo > first_apply'), users(offer + ' AND last_apply IS NOT NULL')],
  opening_viewed: [users(offer + ' AND saw_opening = 1'), users(offer)],
  first_advice: [users('first_view = 1')],
  pending_followup: [users('first_view = 1 AND days_seen < 7')],
  return_any: [users(mature + ' AND (simulated = 1 OR settled = 1)'), users(mature)],
  return_simulation: [users(mature + ' AND simulated = 1'), users(mature)],
  return_battle: [users(mature + ' AND settled = 1'), users(mature)],
  other_entry_sessions: [visits('other_seen = 1')],
  ...Object.fromEntries(['attempts','failures','load_failures','recheck_failures','write_failures','results']
    .map(key => [key, ['SUM(' + key + ')']])),
  ...Object.fromEntries(['no_solution','missing_data','cancelled','invalid_runs','partial_runs','under_1s','from_1s','from_3s','over_5s']
    .map(key => [key, ['SUM(' + key + ')', 'SUM(results)']])),
}

function aggregate(entry, minimum, checkpoint, launch, history) {
  const dateLiteral = value => value == null ? 'NULL' : "'" + iso(date(value)) + "'"

  const names = Object.keys(metrics).filter(key => entry === 'generated' ||
    !(key === 'results' || metrics[key][1] === 'SUM(results)'))
  const labels = list => list.map(name => "SELECT '" + name + "' AS label").join(' UNION ALL ')
  const bucket = Object.entries(dimensions).map(([label, expr]) => "WHEN '" + label + "' THEN " + expr).join('\n    ')
  const values = names.flatMap(key => metrics[key].map((expr, i) => expr + ' AS ' + key + '_' + i))
  const metricCase = i => 'CASE m.label ' + names.filter(key => metrics[key][i])
    .map(key => "WHEN '" + key + "' THEN " + key + '_' + i).join('\n    ') + ' END'
  return `
CREATE TEMP TABLE totals AS
WITH slices AS (
  SELECT s.*, dim.label AS dimension, COALESCE(CASE dim.label
    ${bucket} END, 'unknown') AS bucket
  FROM sessions s CROSS JOIN (${labels(Object.keys(dimensions))}) dim
  WHERE period = 'after' OR target_seen = 0
)
SELECT period, dimension, bucket,
  ${values.join(',\n  ')}
FROM slices GROUP BY period, dimension, bucket;

WITH observed AS (
  SELECT period, dimension, bucket, m.label AS metric,
    ${metricCase(0)} AS amount,
    ${metricCase(1)} AS base
  FROM totals CROSS JOIN (${labels(names)}) m
),
pairs AS (
  SELECT dimension, bucket, metric,
    MAX(CASE WHEN period = 'baseline' THEN amount END) AS before_n,
    MAX(CASE WHEN period = 'baseline' THEN base END) AS before_total,
    MAX(CASE WHEN period = 'after' THEN amount END) AS after_n,
    MAX(CASE WHEN period = 'after' THEN base END) AS after_total
  FROM observed GROUP BY dimension, bucket, metric
),
rates AS (
  SELECT *, 1.0 * before_n / NULLIF(before_total, 0) AS before_rate,
    1.0 * after_n / NULLIF(after_total, 0) AS after_rate
  FROM pairs
),
coverage AS (
  SELECT MIN(CASE WHEN day_no < 0 THEN calendar_day END) AS before_start,
    MAX(CASE WHEN day_no < 0 THEN calendar_day END) AS before_end,
    MIN(CASE WHEN day_no >= 0 THEN calendar_day END) AS after_start,
    MAX(CASE WHEN day_no >= 0 THEN calendar_day END) AS after_end,
    COUNT(CASE WHEN day_no < 0 THEN 1 END) AS before_days,
    COUNT(CASE WHEN day_no >= 0 THEN 1 END) AS after_days,
    COUNT(DISTINCT CASE WHEN season <> 'unknown' THEN season END) AS season_count,
    COUNT(CASE WHEN season = 'unknown' THEN 1 END) AS unknown_season_days
  FROM days WHERE day_no >= -28
),
leaks AS (
  SELECT COUNT(*) AS excluded_early_sessions FROM sessions WHERE period = 'baseline' AND target_seen = 1
)
SELECT '${entry}' AS rollout, ${checkpoint} AS checkpoint_day,
  ${dateLiteral(launch)} AS launch_date, ${dateLiteral(history)} AS history_start,
  ${minimum} AS minimum_base, coverage.*, leaks.*, rates.*,
  CASE WHEN before_days < 28 OR after_days < ${checkpoint} THEN 1 ELSE 0 END AS incomplete_window,
  CASE WHEN season_count > 1 THEN 1 ELSE 0 END AS spans_seasons,
  100 * (after_rate - before_rate) AS delta_pp,
  CASE WHEN before_total IS NULL AND after_total IS NULL THEN NULL
       WHEN COALESCE(before_total, 0) < ${minimum} OR COALESCE(after_total, 0) < ${minimum} THEN 1 ELSE 0 END AS low_base
FROM coverage CROSS JOIN leaks LEFT JOIN rates ON 1 = 1
ORDER BY dimension, bucket, metric;`
}

export function calculation({ entry, minimum = 30, checkpoint = 28, launch, history }) {
  if (!['7', '28'].includes(String(checkpoint))) throw Error('Invalid checkpoint')
  if (!['starter','generated'].includes(entry)) throw Error('Entry must be starter or generated')
  if (!/^[1-9]\d{0,5}$/.test(String(minimum))) throw Error('Invalid minimum')
  const starter = entry === 'starter'
  const prefix = starter ? 'starter' : 'team_gen'
  const flag = (condition, alias) => 'CASE WHEN ' + condition + ' THEN 1 ELSE 0 END AS ' + alias
  const seen = name => `(event_name IN (${(name === 'starter' ? ['starter_open','starter_preview','starter_apply','starter_undo']
    : ['team_gen_start','team_gen_result','team_gen_apply','team_gen_undo','team_gen_advice']).map(n => "'" + n + "'").join(',')})
    OR (event_name IN ('team_complete','advice_view','builder_issue','opening_view') AND method = '${name}'))`
  return `CREATE TEMP TABLE raw AS SELECT e.*,
  ${flag(seen(entry), 'target_seen')},
  ${flag(seen(starter ? 'generated' : 'starter'), 'other_seen')},
  ${flag("event_name = '" + (starter ? 'starter_open' : 'team_gen_start') + "'", 'started')},
  ${flag(starter ? "event_name = 'starter_preview'" :
      "event_name = 'team_gen_result' AND state IN ('success','partial') AND result_count BETWEEN 1 AND 3", 'usable')},
  ${flag("event_name = '" + prefix + "_apply'", 'applied')},
  ${flag("event_name = '" + prefix + "_undo'", 'undone')},
  ${flag("event_name = 'opening_view' AND method = '" + entry + "'", 'opened')},
  ${flag("event_name = 'builder_issue' AND method = '" + entry + "'", 'failure')},
  ${flag(starter ? '1 = 0' : "event_name = 'team_gen_result'", 'generation')}
FROM events e;
${core}
${aggregate(entry, minimum, checkpoint, launch, history)}`
}

export function query(options) {
  const { entry, dataset, launch, history, checkpoint, seasons } = options
  if (!/^[a-z][a-z0-9-]*[a-z0-9]\.analytics_\d+$/.test(dataset)) throw Error('Expected project.analytics_PROPERTY')
  const { baseline, checkpointEnd, scanEnd, ready } = schedule(options)
  const suffix = d => d.replaceAll('-', '')
  const offset = "DATE_DIFF(PARSE_DATE('%Y%m%d', event_date), DATE '" + launch + "', DAY)"
  const param = (key, type = 'string') => "(SELECT value." + type + "_value FROM UNNEST(event_params) WHERE key = '" + key + "')"
  const code = (key, allowed) => `CASE WHEN ${param(key)} IN (${allowed}) THEN ${param(key)} END`
  return `-- ${entry} opens ${launch}. D${checkpoint} ends ${checkpointEnd}. Complete through ${scanEnd}.
-- Baseline starts ${baseline}. History begins ${history}. ${ready ? 'Check daily coverage below.' : 'PRELIMINARY: checkpoint not yet reached.'}
CREATE TEMP TABLE days AS
WITH daily AS (
  SELECT FORMAT_DATE('%F', PARSE_DATE('events_%Y%m%d', table_name)) AS calendar_day
  FROM \`${dataset}.INFORMATION_SCHEMA.TABLES\`
  WHERE REGEXP_CONTAINS(table_name, r'^events_[0-9]{8}$')
    AND table_name BETWEEN 'events_${suffix(history)}' AND 'events_${suffix(scanEnd)}'
)
SELECT calendar_day, DATE_DIFF(CAST(calendar_day AS DATE), DATE '${launch}', DAY) AS day_no,
  ${seasonCase(seasons)} AS season FROM daily;

CREATE TEMP TABLE events AS
SELECT ${offset} AS day_no, user_pseudo_id AS visitor,
  ${param('ga_session_id','int')} AS visit,
  event_timestamp, batch_page_id, batch_ordering_id, batch_event_index, event_name,
  ${code('initial_group', "'empty','partial','full'")} AS cohort,
  ${code('battle_format', "'singles','doubles'")} AS mode,
  ${code('source', "'manual','import','starter','generated','advisor'")} AS method,
  ${code('status', "'preview','applied','other','success','partial','no_solution','invalid','data','cancelled'")} AS state,
  ${code('action', "'load','recheck','apply','undo'")} AS action,
  ${param('result_count','int')} AS result_count,
  ${code('duration_bucket', "'lt1s','1to3s','3to5s','gt5s'")} AS duration,
  CASE WHEN geo.country = 'Japan' THEN 'Japan' WHEN geo.country IS NOT NULL THEN 'other' END AS region,
  ${code('site_locale', "'ja','en','zh-TW'")} AS locale,
  CASE WHEN ${param('ga_session_number','int')} = 1 THEN 'new'
       WHEN ${param('ga_session_number','int')} > 1 THEN 'returning' END AS audience,
  CASE LOWER(session_traffic_source_last_click.cross_channel_campaign.medium)
       WHEN 'organic' THEN 'organic' WHEN '(none)' THEN 'direct' WHEN 'referral' THEN 'referral'
       WHEN 'cpc' THEN 'paid' WHEN 'social' THEN 'social' WHEN 'share' THEN 'share'
       WHEN '(not set)' THEN NULL ELSE IF(session_traffic_source_last_click.cross_channel_campaign.medium IS NULL, NULL, 'other') END AS channel,
  CASE LOWER(session_traffic_source_last_click.cross_channel_campaign.source)
       WHEN 'google' THEN 'google' WHEN 'bing' THEN 'bing' WHEN 'yahoo' THEN 'yahoo'
       WHEN 'x' THEN 'x' WHEN 't.co' THEN 'x' WHEN '(direct)' THEN 'direct'
       WHEN 'copy_link' THEN 'copy_link' WHEN 'native_share' THEN 'native_share'
       WHEN '(not set)' THEN NULL ELSE IF(session_traffic_source_last_click.cross_channel_campaign.source IS NULL, NULL, 'other') END AS origin_group,
  IF(is_active_user, 1, 0) AS active_flag
FROM \`${dataset}.events_*\`
WHERE _TABLE_SUFFIX BETWEEN '${suffix(history)}' AND '${suffix(scanEnd)}'
  AND user_pseudo_id IS NOT NULL AND privacy_info.analytics_storage = 'Yes'
  AND (_TABLE_SUFFIX >= '${suffix(baseline)}' OR event_name IN ('advice_view','starter_preview','team_gen_result'))
  AND NOT EXISTS (SELECT 1 FROM UNNEST(event_params) WHERE key = 'debug_mode'
                  AND (value.int_value = 1 OR value.string_value IN ('1','true')));

${calculation(options)}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const keys = ['dataset','entry','launch','history','through','checkpoint','seasons','minimum']
  const { values } = parseArgs({ options: Object.fromEntries(keys.map(key => [key, { type: 'string' }])) })
  try { console.log(query(values)) } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
