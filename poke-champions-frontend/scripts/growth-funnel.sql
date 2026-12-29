-- Phase 8A cohort, independent of the Phase 9 rollout. GoogleSQL.
-- Replace PROJECT.analytics_PROPERTY and bind DATE parameters start_date,
-- end_date (inclusive) and through_date (last reliable export day).
ASSERT (@start_date <= @end_date AND @end_date <= @through_date) AS 'Incomplete measurement window';

CREATE TEMP TABLE days AS
  SELECT UNIX_DATE(PARSE_DATE('events_%Y%m%d', table_name)) AS day_no
  FROM `PROJECT.analytics_PROPERTY.INFORMATION_SCHEMA.TABLES`
  WHERE REGEXP_CONTAINS(table_name, r'^events_[0-9]{8}$')
    AND table_name BETWEEN FORMAT_DATE('events_%Y%m%d', @start_date)
      AND FORMAT_DATE('events_%Y%m%d', LEAST(@through_date, DATE_ADD(@end_date, INTERVAL 7 DAY)));
ASSERT ((SELECT COUNT(*) FROM days WHERE day_no <= UNIX_DATE(@end_date))
  = DATE_DIFF(@end_date, @start_date, DAY) + 1) AS 'Missing daily export in measurement window';

WITH raw AS (
  SELECT UNIX_DATE(PARSE_DATE('%Y%m%d', event_date)) AS day_no,
    event_date <= FORMAT_DATE('%Y%m%d', @end_date) AS in_window,
    user_pseudo_id AS visitor,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS visit,
    event_timestamp, batch_page_id, batch_ordering_id, batch_event_index, event_name,
    IF(geo.country = 'Japan', 1, 0) AS japan,
    IF((SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'site_locale') = 'ja', 1, 0) AS japanese,
    IF(LOWER(session_traffic_source_last_click.cross_channel_campaign.medium) = 'organic', 1, 0) AS organic
  FROM `PROJECT.analytics_PROPERTY.events_*`
  WHERE _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', @start_date)
      AND FORMAT_DATE('%Y%m%d', LEAST(@through_date, DATE_ADD(@end_date, INTERVAL 7 DAY)))
    AND user_pseudo_id IS NOT NULL AND privacy_info.analytics_storage = 'Yes'
    AND event_name IN ('pokemon_search', 'advanced_filter_apply', 'pokemon_detail_view',
      'damage_calculate', 'speed_compare', 'team_create', 'team_save', 'team_share')
    AND NOT EXISTS (SELECT 1 FROM UNNEST(event_params)
      WHERE key = 'debug_mode' AND (value.int_value = 1 OR value.string_value IN ('1','true')))
),
-- Portable portion tested against synthetic rows. Tie at a step never advances it.
ordered AS (
  SELECT r.*, DENSE_RANK() OVER (PARTITION BY visitor, visit
    ORDER BY event_timestamp, batch_page_id, batch_ordering_id, batch_event_index) AS step
  FROM raw r WHERE visit IS NOT NULL AND in_window
),
searches AS (
  SELECT o.*, MIN(CASE WHEN event_name = 'pokemon_search' THEN step END)
    OVER (PARTITION BY visitor, visit) AS searched
  FROM ordered o
),
details AS (
  SELECT s.*, MIN(CASE WHEN event_name = 'pokemon_detail_view' AND step > searched THEN step END)
    OVER (PARTITION BY visitor, visit) AS detailed
  FROM searches s WHERE searched IS NOT NULL
),
tools AS (
  SELECT d.*, MIN(CASE WHEN event_name IN ('damage_calculate','speed_compare') AND step > detailed THEN step END)
    OVER (PARTITION BY visitor, visit) AS used_tool
  FROM details d
),
builds AS (
  SELECT t.*, MIN(CASE WHEN event_name = 'team_create' AND step > used_tool THEN step END)
    OVER (PARTITION BY visitor, visit) AS built
  FROM tools t
),
visits AS (
  SELECT visitor, visit, detailed, used_tool, built,
    MIN(CASE WHEN event_name = 'pokemon_search' AND step = searched THEN day_no END) AS anchor_day,
    MIN(CASE WHEN event_name = 'pokemon_search' AND step = searched THEN event_timestamp END) AS anchor_time,
    MIN(CASE WHEN event_name = 'pokemon_search' AND step = searched THEN japan END) AS japan,
    MIN(CASE WHEN event_name = 'pokemon_search' AND step = searched THEN japanese END) AS japanese,
    MIN(CASE WHEN event_name = 'pokemon_search' AND step = searched THEN organic END) AS organic,
    MAX(CASE WHEN event_name IN ('team_save','team_share') AND step > built THEN 1 ELSE 0 END) AS saved
  FROM builds
  GROUP BY visitor, visit, detailed, used_tool, built
),
segments AS (
  SELECT 'all' AS segment, v.* FROM visits v
  UNION ALL SELECT 'Japan', v.* FROM visits v WHERE japan = 1
  UNION ALL SELECT 'ja', v.* FROM visits v WHERE japanese = 1
  UNION ALL SELECT 'organic', v.* FROM visits v WHERE organic = 1
  UNION ALL SELECT 'Japan_organic', v.* FROM visits v WHERE japan = 1 AND organic = 1
),
cohorts AS (
  SELECT s.*, ROW_NUMBER() OVER (PARTITION BY segment, visitor ORDER BY anchor_time, visit) AS first_rank
  FROM segments s
),
followup AS (
  SELECT c.segment, c.visitor, COUNT(DISTINCT d.day_no) AS observed,
    MAX(CASE WHEN r.visit IS NOT NULL THEN 1 ELSE 0 END) AS came_back
  FROM cohorts c
  LEFT JOIN days d ON d.day_no BETWEEN c.anchor_day + 1 AND c.anchor_day + 7
  LEFT JOIN raw r ON r.visitor = c.visitor AND r.visit <> c.visit AND r.day_no = d.day_no
  WHERE c.first_rank = 1
  GROUP BY c.segment, c.visitor
)
SELECT c.segment, COUNT(*) AS search_sessions, COUNT(detailed) AS detail_sessions,
  COUNT(used_tool) AS tool_sessions, COUNT(built) AS create_sessions,
  SUM(saved) AS save_or_share_sessions,
  COUNT(f.visitor) AS search_users,
  COUNT(CASE WHEN f.observed = 7 THEN 1 END) AS eligible_users,
  SUM(CASE WHEN f.observed = 7 THEN f.came_back END) AS returned_users,
  1.0 * SUM(CASE WHEN f.observed = 7 THEN f.came_back END)
    / NULLIF(COUNT(CASE WHEN f.observed = 7 THEN 1 END), 0) AS return_rate
FROM cohorts c LEFT JOIN followup f ON c.segment = f.segment AND c.visitor = f.visitor AND c.first_rank = 1
GROUP BY c.segment ORDER BY c.segment;
