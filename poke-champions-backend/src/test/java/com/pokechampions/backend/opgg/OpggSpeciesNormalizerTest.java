package com.pokechampions.backend.opgg;

import com.pokechampions.backend.entity.Pokemon;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OpggSpeciesNormalizerTest {

    @Test
    void rewritesRegionalAndPaldeanAliases() {
        OpggSpeciesNormalizer normalizer = new OpggSpeciesNormalizer();
        normalizer.reload(List.of(
                mon("ninetales-alola"),
                mon("slowking-galar"),
                mon("tauros-paldea-blaze-breed"),
                mon("aegislash-shield")
        ));
        assertEquals("ninetales-alola", normalizer.normalize("ninetales-alolan").speciesId());
        assertEquals("slowking-galar", normalizer.normalize("slowking-galarian").speciesId());
        assertEquals("tauros-paldea-blaze-breed", normalizer.normalize("tauros-paldean-blaze").speciesId());
        assertEquals("aegislash-shield", normalizer.normalize("aegislash").speciesId());
        assertFalse(normalizer.normalize("ninetales-alolan").unknown());
    }

    @Test
    void unknownSlugKeepsRewrittenKey() {
        OpggSpeciesNormalizer normalizer = new OpggSpeciesNormalizer();
        normalizer.reload(List.of(mon("garchomp")));
        OpggSpeciesNormalizer.NormalizeResult result = normalizer.normalize("missingno");
        assertEquals("missingno", result.speciesId());
        assertTrue(result.unknown());
    }

    private static Pokemon mon(String apiName) {
        return new Pokemon(0, apiName, apiName, apiName, false);
    }
}
