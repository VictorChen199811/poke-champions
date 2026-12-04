package com.pokechampions.backend.opgg;

import java.util.Map;

public record OpggPokedexPage(
        String sourceKey,
        Map<OpggBattleMode, OpggSpeciesDetail> detailsByMode
) {
}
