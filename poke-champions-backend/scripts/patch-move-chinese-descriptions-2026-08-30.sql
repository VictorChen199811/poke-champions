-- Pokémon Champions: M-B missing move descriptions (2026-08-30)
-- Source: reviewed manual translation after Game8 data patch.
-- Idempotent: updates only the six newly patched moves.

UPDATE moves
SET chinese_description = CASE name
    WHEN 'barb-barrage' THEN '有50%的機率使目標陷入中毒。若目標已陷入中毒或劇毒，招式威力會變為2倍。'
    WHEN 'make-it-rain' THEN '使用者的特攻降低2階能力階級。'
    WHEN 'no-retreat' THEN '使用者的攻擊、防禦、特攻、特防和速度各提升1階能力階級。使用者會進入無法替換下場狀態。每次上場只能使用1次，否則招式會失敗。'
    WHEN 'rage-fist' THEN '每次使用者受到招式傷害時，此招式的威力會提高50，最高可達350。若使用者替換下場，招式威力會恢復原本的數值。'
    WHEN 'spirit-break' THEN '目標的特攻降低1階能力階級。'
    WHEN 'topsy-turvy' THEN '將目標身上所有能力階級變化反轉。'
END
WHERE name IN (
    'barb-barrage',
    'make-it-rain',
    'no-retreat',
    'rage-fist',
    'spirit-break',
    'topsy-turvy'
);
