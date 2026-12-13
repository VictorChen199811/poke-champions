-- Pokémon Champions: held item Japanese names (2026-12-13)
-- Source: official usable-item list, ja and en pages matched item by item
--   https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/ja/item.html
-- Fixes 15 mega stones with no japanese_name (the site fell back to the Chinese name)
-- and 8 whose japanese_name differed from the official one.
-- Idempotent: only touches these 23 rows, and only when the value differs.
-- Note: POST /api/roster/sync-item-chinese-names?forceRefresh=true takes Japanese names
-- from PokeAPI and can overwrite the 8 corrected names; re-run this patch afterwards.

BEGIN;

UPDATE held_items AS h
SET japanese_name = v.japanese_name
FROM (VALUES
  -- no japanese_name before this patch
  ('eelektrossite', 'シビルドナイト'),
  ('falinksite', 'タイレーツナイト'),
  ('scolipite', 'ペンドラナイト'),
  ('dragalgite', 'ドラミドナイト'),
  ('scraftinite', 'ズルズキナイト'),
  ('pyroarite', 'カエンジシナイト'),
  ('malamarite', 'カラマネナイト'),
  ('barbaracite', 'ガメノデスナイト'),
  ('raichunite-x', 'ライチュウナイトＸ'),
  ('raichunite-y', 'ライチュウナイトＹ'),
  ('staraptite', 'ムクホークナイト'),
  ('heatranite', 'ヒードラナイト'),
  ('latiosite', 'ラティオスナイト'),
  ('latiasite', 'ラティアスナイト'),
  ('tatsugirinite', 'シャリタツナイト'),
  -- japanese_name differed from the official list
  ('clefablite', 'ピクシナイト'),
  ('drampanite', 'ジジーロナイト'),
  ('emboarite', 'エンブオナイト'),
  ('dragoninite', 'カイリュナイト'),
  ('starminite', 'スターミナイト'),
  ('chesnaughtite', 'ブリガロナイト'),
  ('scovillainite', 'スコヴィラナイト'),
  ('delphoxite', 'マフォクシナイト')
) AS v(name, japanese_name)
WHERE h.name = v.name
  AND h.japanese_name IS DISTINCT FROM v.japanese_name;

-- Verification: expect 0 rows without a Japanese name after the patch.
SELECT name, display_name, chinese_name
FROM held_items
WHERE japanese_name IS NULL OR japanese_name = '';

COMMIT;
