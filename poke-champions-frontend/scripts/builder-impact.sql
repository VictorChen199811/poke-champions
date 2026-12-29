-- Portable part of the GA4 report. The driver supplies raw and days.
-- Retain history before the comparison windows to find first observed events.
CREATE TEMP TABLE ranked AS
WITH sequenced AS (
  SELECT r.*, CASE WHEN day_no < 0 THEN 'baseline' ELSE 'after' END AS period,
    DENSE_RANK() OVER (PARTITION BY visitor ORDER BY event_timestamp,
      batch_page_id, batch_ordering_id, batch_event_index, visit) AS seq
  FROM raw r WHERE visit IS NOT NULL AND visitor IS NOT NULL
)
SELECT s.*,
  MIN(CASE WHEN usable = 1 THEN seq END) OVER (PARTITION BY visitor) AS first_offer,
  MIN(CASE WHEN event_name = 'advice_view' AND state IN ('preview','applied','other')
           AND mode IN ('singles','doubles') THEN seq END) OVER (PARTITION BY visitor) AS first_advice
FROM sequenced s;

-- A return needs a new session on a later calendar date and seven observed
-- follow-up dates in the same period. Missing export days never count as churn.
CREATE TEMP TABLE followup AS
SELECT a.visitor, a.visit, a.period,
  COUNT(DISTINCT d.day_no) AS days_seen,
  MAX(CASE WHEN r.event_name = 'tactic_run' THEN 1 ELSE 0 END) AS simulated,
  MAX(CASE WHEN r.event_name = 'battle_settled' THEN 1 ELSE 0 END) AS settled
FROM ranked a
LEFT JOIN days d ON d.day_no BETWEEN a.day_no + 1 AND a.day_no + 7
  AND (a.period = 'after' OR d.day_no < 0)
LEFT JOIN ranked r ON r.visitor = a.visitor AND r.day_no = d.day_no AND r.visit <> a.visit
  AND r.event_name IN ('tactic_run','battle_settled')
WHERE a.seq = a.first_advice AND a.event_name = 'advice_view' AND a.day_no >= -28
GROUP BY a.visitor, a.visit, a.period;

-- Each stage must be strictly later than its predecessor. A later retry
-- can qualify even when another detail or tool event happened before search.
CREATE TEMP TABLE sessions AS
WITH entered AS (
  SELECT r.*,
    MIN(seq) OVER w AS arrival,
    MIN(CASE WHEN locale IS NOT NULL THEN seq END) OVER w AS first_localized,
    MIN(CASE WHEN event_name = 'builder_enter' THEN seq END) OVER w AS entry_step,
    MIN(CASE WHEN event_name = 'pokemon_search' THEN seq END) OVER w AS searched
  FROM ranked r WHERE day_no >= -28
  WINDOW w AS (PARTITION BY visitor, visit, period)
),
details AS (
  SELECT e.*,
    CASE WHEN MIN(CASE WHEN seq = entry_step AND event_name = 'builder_enter' THEN cohort END) OVER w
            = MAX(CASE WHEN seq = entry_step AND event_name = 'builder_enter' THEN cohort END) OVER w
         THEN MIN(CASE WHEN seq = entry_step AND event_name = 'builder_enter' THEN cohort END) OVER w END AS initial_group,
    MIN(CASE WHEN event_name = 'pokemon_detail_view' AND seq > searched THEN seq END) OVER w AS detail_step
  FROM entered e WINDOW w AS (PARTITION BY visitor, visit, period)
),
tools AS (
  SELECT d.*,
    MIN(CASE WHEN seq > entry_step AND event_name = 'team_complete' AND cohort = initial_group
      AND mode IN ('singles','doubles') AND method IN ('manual','import','generated','starter') THEN seq END) OVER w AS completion,
    MIN(CASE WHEN event_name IN ('damage_calculate','speed_compare') AND seq > detail_step THEN seq END) OVER w AS tool_step
  FROM details d WINDOW w AS (PARTITION BY visitor, visit, period)
),
builds AS (
  SELECT t.*,
    MIN(CASE WHEN seq = completion AND event_name = 'team_complete' THEN mode END) OVER w AS completed_mode,
    MIN(CASE WHEN event_name = 'builder_enter' AND seq > tool_step THEN seq END) OVER w AS built
  FROM tools t WINDOW w AS (PARTITION BY visitor, visit, period)
),
visits AS (
  SELECT visitor, visit, period, initial_group,
    MIN(CASE WHEN seq = COALESCE(entry_step, arrival) THEN day_no END) AS anchor_day,
    MIN(CASE WHEN seq = COALESCE(entry_step, arrival) THEN region END) AS region,
    COALESCE(MIN(CASE WHEN seq = entry_step THEN locale END),
      MIN(CASE WHEN seq = first_localized THEN locale END)) AS locale,
    COALESCE(MIN(CASE WHEN seq = entry_step AND event_name = 'builder_enter' THEN mode END),
      MIN(CASE WHEN seq = first_advice AND event_name = 'advice_view' THEN mode END)) AS entry_format,
    MIN(CASE WHEN seq = first_offer AND usable = 1 THEN mode END) AS offer_format,
    MIN(CASE WHEN seq = completion AND event_name = 'team_complete' THEN method END) AS build_method,
    MAX(audience) AS audience, MAX(channel) AS channel, MAX(origin_group) AS origin_group,
    MAX(active_flag) AS active_flag,
    MAX(searched) AS searched, MAX(detail_step) AS detail_step, MAX(tool_step) AS tool_step, MAX(built) AS built,
    MAX(CASE WHEN seq > built AND event_name IN ('team_save','team_share') THEN 1 ELSE 0 END) AS saved,
    MAX(entry_step) AS entry_step, MAX(completion) AS completion,
    MAX(CASE WHEN seq > completion AND event_name = 'advice_view' AND state = 'applied'
      AND mode = completed_mode AND cohort = initial_group THEN 1 ELSE 0 END) AS viewed,
    MAX(CASE WHEN event_name = 'advice_view' AND state = 'preview' AND seq > entry_step THEN 1 ELSE 0 END) AS previewed,
    MAX(CASE WHEN seq > entry_step AND event_name IN ('starter_apply','team_gen_apply') THEN 1 ELSE 0 END) AS used,
    MAX(CASE WHEN seq = first_advice AND event_name = 'advice_view' THEN 1 ELSE 0 END) AS first_view,
    MAX(CASE WHEN seq = first_offer AND usable = 1 THEN 1 ELSE 0 END) AS offered,
    MIN(CASE WHEN seq > first_offer AND applied = 1 THEN seq END) AS first_apply,
    MAX(CASE WHEN seq > first_offer AND applied = 1 THEN seq END) AS last_apply,
    MAX(CASE WHEN seq > first_offer AND undone = 1 THEN seq END) AS last_undo,
    MAX(CASE WHEN seq > first_offer AND opened = 1 THEN 1 ELSE 0 END) AS saw_opening,
    MAX(target_seen) AS target_seen, MAX(other_seen) AS other_seen,
    MAX(started) AS started, MAX(usable) AS available,
    SUM(started) AS attempts, SUM(failure) AS failures,
    SUM(CASE WHEN failure = 1 AND action = 'load' THEN 1 ELSE 0 END) AS load_failures,
    SUM(CASE WHEN failure = 1 AND action = 'recheck' THEN 1 ELSE 0 END) AS recheck_failures,
    SUM(CASE WHEN failure = 1 AND action IN ('apply','undo') THEN 1 ELSE 0 END) AS write_failures,
    SUM(CASE WHEN generation = 1 THEN 1 ELSE 0 END) AS results,
    SUM(CASE WHEN generation = 1 AND state = 'no_solution' THEN 1 ELSE 0 END) AS no_solution,
    SUM(CASE WHEN generation = 1 AND state = 'data' THEN 1 ELSE 0 END) AS missing_data,
    SUM(CASE WHEN generation = 1 AND state = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
    SUM(CASE WHEN generation = 1 AND state = 'invalid' THEN 1 ELSE 0 END) AS invalid_runs,
    SUM(CASE WHEN generation = 1 AND state = 'partial' THEN 1 ELSE 0 END) AS partial_runs,
    SUM(CASE WHEN generation = 1 AND duration = 'lt1s' THEN 1 ELSE 0 END) AS under_1s,
    SUM(CASE WHEN generation = 1 AND duration = '1to3s' THEN 1 ELSE 0 END) AS from_1s,
    SUM(CASE WHEN generation = 1 AND duration = '3to5s' THEN 1 ELSE 0 END) AS from_3s,
    SUM(CASE WHEN generation = 1 AND duration = 'gt5s' THEN 1 ELSE 0 END) AS over_5s
  FROM builds GROUP BY visitor, visit, period, initial_group
)
SELECT v.*, d.season, f.days_seen, f.simulated, f.settled
FROM visits v JOIN days d ON d.day_no = v.anchor_day
LEFT JOIN followup f ON f.visitor = v.visitor AND f.visit = v.visit AND f.period = v.period;
