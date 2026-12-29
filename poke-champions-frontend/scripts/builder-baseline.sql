-- GA4 daily export, GoogleSQL. Replace PROJECT.analytics_PROPERTY and supply
-- @start_date / @end_date as DATE (inclusive, property time zone).
-- Only aggregate results leave the query. No team or URL fields are read.
WITH raw AS (
  SELECT event_date, user_pseudo_id AS visitor,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS visit,
    event_timestamp, batch_page_id, batch_ordering_id, batch_event_index, event_name,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'initial_group') AS cohort,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'battle_format') AS mode,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'source') AS method,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'status') AS state
  FROM `PROJECT.analytics_PROPERTY.events_*`
  WHERE _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', @start_date) AND FORMAT_DATE('%Y%m%d', @end_date)
    AND event_name IN ('builder_enter', 'team_complete', 'advice_view',
                       'starter_preview', 'starter_apply', 'team_gen_start', 'team_gen_apply')
    AND user_pseudo_id IS NOT NULL AND privacy_info.analytics_storage = 'Yes'
    AND NOT EXISTS (SELECT 1 FROM UNNEST(event_params)
                    WHERE key = 'debug_mode' AND (value.int_value = 1 OR value.string_value IN ('1','true')))
),
-- Cohort calculation. Also exercised with synthetic rows in builderBaseline.test.js.
ordered AS (
  SELECT raw.*, DENSE_RANK() OVER (
    PARTITION BY visitor, visit
    ORDER BY event_timestamp, batch_page_id, batch_ordering_id, batch_event_index
  ) AS step
  FROM raw WHERE visit IS NOT NULL
),
entries AS (
  SELECT visitor, visit, MIN(step) AS entered, COUNT(*) AS entry_count
  FROM ordered WHERE event_name = 'builder_enter'
  GROUP BY visitor, visit
),
first_entry AS (
  SELECT e.visitor, e.visit, e.entered, e.entry_count, MIN(o.cohort) AS cohort,
    MIN(o.event_date) AS entry_date
  FROM entries e JOIN ordered o ON e.visitor = o.visitor AND e.visit = o.visit AND e.entered = o.step
  WHERE o.event_name = 'builder_enter'
  GROUP BY e.visitor, e.visit, e.entered, e.entry_count
  HAVING COUNT(DISTINCT o.cohort) = 1 AND MIN(o.cohort) IN ('empty','partial','full')
),
visits AS (
  SELECT e.visitor, e.visit, e.cohort, e.entry_date, e.entry_count,
    MIN(CASE WHEN o.event_name = 'team_complete' AND o.cohort = e.cohort AND o.step > e.entered
             AND o.mode IN ('singles','doubles') AND o.method IN ('manual','import','starter','generated')
             THEN o.step END) AS finished,
    MAX(CASE WHEN o.event_name IN ('starter_preview','starter_apply','team_gen_start','team_gen_apply')
                  OR (o.event_name = 'team_complete' AND o.method IN ('starter','generated'))
                  OR (o.event_name = 'advice_view' AND o.state = 'preview') THEN 1 ELSE 0 END) AS exposed
  FROM first_entry e JOIN ordered o ON e.visitor = o.visitor AND e.visit = o.visit
  GROUP BY e.visitor, e.visit, e.cohort, e.entry_date, e.entry_count
),
outcomes AS (
  SELECT v.visitor, v.visit, v.cohort, v.entry_date, v.entry_count, v.exposed, v.finished,
    MIN(c.method) AS method,
    MAX(CASE WHEN a.step > v.finished AND a.mode = c.mode AND a.cohort = v.cohort
                  AND a.state = 'applied' THEN 1 ELSE 0 END) AS viewed
  FROM visits v
  LEFT JOIN ordered c ON c.visitor = v.visitor AND c.visit = v.visit AND c.step = v.finished
    AND c.event_name = 'team_complete' AND c.cohort = v.cohort
  LEFT JOIN ordered a ON a.visitor = v.visitor AND a.visit = v.visit AND a.event_name = 'advice_view'
  GROUP BY v.visitor, v.visit, v.cohort, v.entry_date, v.entry_count, v.exposed, v.finished
),
summary AS (
  SELECT cohort, MIN(entry_date) AS first_entry_date, MAX(entry_date) AS last_entry_date,
    COUNT(*) AS observed_sessions, SUM(exposed) AS excluded_phase9_sessions,
    SUM(entry_count - 1) AS duplicate_entries,
    COUNT(DISTINCT CASE WHEN exposed = 0 THEN visitor END) AS users_entered,
    COUNT(DISTINCT CASE WHEN exposed = 0 AND viewed = 1 THEN visitor END) AS users_completed_and_viewed,
    COUNT(DISTINCT CASE WHEN exposed = 0 AND method = 'manual' THEN visitor END) AS users_completed_manually,
    COUNT(CASE WHEN exposed = 0 THEN 1 END) AS sessions_entered,
    COUNT(CASE WHEN exposed = 0 AND finished IS NOT NULL THEN 1 END) AS sessions_completed,
    COUNT(CASE WHEN exposed = 0 AND method = 'import' AND viewed = 0 THEN 1 END) AS import_without_advice
  FROM outcomes GROUP BY cohort
)
SELECT summary.*,
  CASE WHEN cohort = 'empty' THEN 1.0 * users_completed_and_viewed / NULLIF(users_entered, 0) END AS empty_experience_rate,
  CASE WHEN cohort = 'empty' THEN 1.0 * users_completed_manually / NULLIF(users_entered, 0) END AS empty_manual_rate,
  CASE WHEN cohort = 'partial' THEN 1.0 * sessions_completed / NULLIF(sessions_entered, 0) END AS partial_completion_rate
FROM summary ORDER BY cohort
