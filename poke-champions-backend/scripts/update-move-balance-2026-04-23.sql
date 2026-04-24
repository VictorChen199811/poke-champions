-- Pokemon Champions move balance hotfix (2026-04-23)
-- This script only touches columns that currently exist in `moves`.
-- Table/columns source: backend entity `Move` (name, power, accuracy, pp, description, ...).

BEGIN;

-- Buffs
UPDATE moves SET power = 100 WHERE name = 'first-impression';
UPDATE moves SET power = 85  WHERE name = 'trop-kick';
UPDATE moves SET accuracy = 95 WHERE name = 'crabhammer';
UPDATE moves SET power = 90 WHERE name = 'psyshield-bash';

-- Nerfs
UPDATE moves SET pp = 8 WHERE name = 'protect';

-- NOTE:
-- Current schema has no explicit `secondary_chance`, `tags`, or `status_effects` table/columns.
-- Therefore these changes cannot be stored directly in DB with current model:
-- 1) Dire Claw: 50% -> 30% secondary effect chance
-- 2) Moonblast: 30% -> 10% SpA drop chance
-- 3) Iron Head: 30% -> 20% flinch chance
-- 4) Shadow Claw / Dragon Claw marked as slicing (Sharpness interaction)
-- 5) Salt Cured periodic damage rule changes
--
-- Optional fallback: update text descriptions to reflect the latest behavior.
-- Uncomment if you want UI text to match while waiting for schema/rule support.
--
-- UPDATE moves
-- SET description = 'Has a 30% chance to poison, paralyze, or put the target to sleep.'
-- WHERE name = 'dire-claw';
--
-- UPDATE moves
-- SET description = 'Has a 10% chance to lower the target''s Sp. Atk by 1 stage.'
-- WHERE name = 'moonblast';
--
-- UPDATE moves
-- SET description = 'Has a 20% chance to make the target flinch.'
-- WHERE name = 'iron-head';

COMMIT;
