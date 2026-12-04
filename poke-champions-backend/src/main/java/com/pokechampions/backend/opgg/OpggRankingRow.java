package com.pokechampions.backend.opgg;

public record OpggRankingRow(
        int rank,
        String sourceKey,
        String displayName,
        Integer rankChange,
        boolean isNew,
        double rankScore
) {
}
