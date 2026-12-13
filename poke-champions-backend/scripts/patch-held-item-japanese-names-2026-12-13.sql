-- Pokémon Champions: held item Japanese names (2026-12-13)
-- Source: official usable-item list, ja and en pages matched item by item
--   https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/ja/item.html
-- Fixes 15 mega stones with no japanese_name (the site fell back to the Chinese name)
-- and 8 whose japanese_name differed from the official one.
-- Also names 26 official items once sync-items has created them (see the second statement).
-- Idempotent: only touches the listed rows, and only when a value differs.
-- Tested 2026-12-13 against PostgreSQL 16 seeded with the production catalogue (152 rows):
--   first run UPDATE 23, second run UPDATE 0, the other 129 rows unchanged.
-- Applied to production (poke-champions-pg, database postgres) on 2026-12-13 with
--   gcloud sql import sql, after on-demand backup 1797164826444
--   ("pre-held-item-ja-names-patch-2026-12-13"). A before/after export of held_items showed
--   exactly these 23 rows changed, japanese_name only; 0 items without a Japanese name afterwards.
--   The 26 missing items were not in the table yet, so the second statement updated nothing.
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

-- 26 items on the official list that the catalogue did not have on 2026-12-13.
-- This patch does not create them: run POST /api/roster/sync-items first (the Game8 source page
-- lists all 26, with category and effect). Until then this statement matches no rows.
-- Once the rows exist it sets the official Japanese name, and the official Traditional Chinese
-- name only where chinese_name is still empty (names already synced from PokeAPI are kept).
UPDATE held_items AS h
SET japanese_name = v.japanese_name,
    chinese_name = COALESCE(NULLIF(h.chinese_name, ''), v.chinese_name)
FROM (VALUES
  ('choice-band', 'こだわりハチマキ', '講究頭帶'),
  ('leek', 'ながねぎ', '大蔥'),
  ('toxic-orb', 'どくどくだま', '劇毒寶珠'),
  ('flame-orb', 'かえんだま', '火焰寶珠'),
  ('choice-specs', 'こだわりメガネ', '講究眼鏡'),
  ('rocky-helmet', 'ゴツゴツメット', '凸凸頭盔'),
  ('air-balloon', 'ふうせん', '氣球'),
  ('red-card', 'レッドカード', '紅牌'),
  ('binding-band', 'しめつけバンド', '緊綁束帶'),
  ('eject-button', 'だっしゅつボタン', '逃脫按鍵'),
  ('normal-gem', 'ノーマルジュエル', '一般寶石'),
  ('weakness-policy', 'じゃくてんほけん', '弱點保險'),
  ('assault-vest', 'とつげきチョッキ', '突擊背心'),
  ('salamencite', 'ボーマンダナイト', '暴飛龍進化石'),
  ('adrenaline-orb', 'ビビリだま', '膽怯球'),
  ('terrain-extender', 'グランドコート', '大地膜'),
  ('electric-seed', 'エレキシード', '電氣種子'),
  ('psychic-seed', 'サイコシード', '精神種子'),
  ('misty-seed', 'ミストシード', '薄霧種子'),
  ('grassy-seed', 'グラスシード', '青草種子'),
  ('mirror-herb', 'ものまねハーブ', '模仿香草'),
  ('absolite-z', 'アブソルナイトＺ', '阿勃梭魯進化石Ｚ'),
  ('garchompite-z', 'ガブリアスナイトＺ', '烈咬陸鯊進化石Ｚ'),
  ('lucarionite-z', 'ルカリオナイトＺ', '路卡利歐進化石Ｚ'),
  ('golisopite', 'グソクムシャナイト', '具甲武者進化石'),
  ('baxcalibrite', 'セグレイブナイト', '戟脊龍進化石')
) AS v(name, japanese_name, chinese_name)
WHERE h.name = v.name
  AND (h.japanese_name IS DISTINCT FROM v.japanese_name
       OR h.chinese_name IS NULL OR h.chinese_name = '');


-- Verification: expect 0 rows without a Japanese name after the patch.
SELECT name, display_name, chinese_name
FROM held_items
WHERE japanese_name IS NULL OR japanese_name = '';

COMMIT;
