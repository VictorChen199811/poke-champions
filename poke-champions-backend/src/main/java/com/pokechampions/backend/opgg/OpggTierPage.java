package com.pokechampions.backend.opgg;

import java.time.Instant;
import java.util.List;

public record OpggTierPage(
        OpggBattleMode battleMode,
        String season,
        String comparisonSeason,
        Instant sourceUpdatedAt,
        List<OpggRankingRow> rankings
) {
    public int rankedCount() {
        return rankings == null ? 0 : rankings.size();
    }
}
