package com.pokechampions.backend.opgg;

import java.util.List;

public record OpggSpeciesDetail(
        String sourceKey,
        List<OpggUsageEntry> moves,
        List<OpggUsageEntry> items,
        List<OpggUsageEntry> abilities,
        List<OpggUsageEntry> teammates
) {
    public static OpggSpeciesDetail empty(String sourceKey) {
        return new OpggSpeciesDetail(sourceKey, List.of(), List.of(), List.of(), List.of());
    }

    public boolean hasDistributions() {
        return (moves != null && !moves.isEmpty())
                || (items != null && !items.isEmpty())
                || (abilities != null && !abilities.isEmpty());
    }
}
