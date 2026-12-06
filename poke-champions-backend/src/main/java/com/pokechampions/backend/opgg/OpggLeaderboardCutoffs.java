package com.pokechampions.backend.opgg;

import java.time.Instant;

/**
 * OP.GG 最強訓練家頁的分數線。分數為來源原值（遊戲內顯示值 ×1000，例如 2260623 = 2260.623）。
 * 只保留數字，不保留訓練家暱稱等個人資料。
 */
public record OpggLeaderboardCutoffs(
        OpggBattleMode battleMode,
        String season,
        Long topScore,
        Long top300Score,
        Long top1000Score,
        Integer rankedCount,
        Instant sourceUpdatedAt
) {
}
