package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.LimitlessStanding;
import com.pokechampions.backend.entity.MetaTrendDigest;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.MetaTrendDigestRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.TypeEffectivenessRepository;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MetaTrendServiceTest {

    @Test
    void emptySpeciesWithWeeksIsNotMissingHistory() {
        MetaTrendService service = newService(mock(PokemonRepository.class));
        MetaTrendDigest digest = new MetaTrendDigest();
        digest.setSpeciesHistoryJson("""
                {"species":[],"weeks":[
                  {"start":"2026-09-01T00:00:00Z","end":"2026-09-08T00:00:00Z","rates":{}},
                  {"start":"2026-09-08T00:00:00Z","end":"2026-09-15T00:00:00Z","rates":{}}
                ]}
                """);
        assertFalse(service.isSpeciesHistoryMissing(digest));
    }

    @Test
    void blankHistoryIsMissing() {
        MetaTrendService service = newService(mock(PokemonRepository.class));
        MetaTrendDigest digest = new MetaTrendDigest();
        digest.setSpeciesHistoryJson("");
        assertTrue(service.isSpeciesHistoryMissing(digest));
        assertTrue(service.isSpeciesHistoryMissing(null));
    }

    @Test
    void recomputeToleratesDuplicateApiName() {
        PokemonRepository pokemonRepository = mock(PokemonRepository.class);
        Pokemon maushold = new Pokemon(925, "0925-000", "Maushold", "maushold-family-of-four", false);
        maushold.applyStats(74, 75, 70, 65, 75, 111);
        when(pokemonRepository.findFirstByApiNameOrderByIdAsc("maushold-family-of-four"))
                .thenReturn(Optional.of(maushold));

        LimitlessStanding standing = new LimitlessStanding();
        standing.setDecklistJson("[{\"id\":\"maushold-family-of-four\",\"attacks\":[\"population-bomb\"]}]");

        LimitlessStandingRepository standingRepository = mock(LimitlessStandingRepository.class);
        when(standingRepository.findForAggregationWindow(eq("M-C"), any(), any()))
                .thenReturn(List.of(standing));

        MetaTrendDigestRepository digestRepository = mock(MetaTrendDigestRepository.class);
        when(digestRepository.save(any(MetaTrendDigest.class))).thenAnswer(invocation -> invocation.getArgument(0));

        TypeEffectivenessRepository typeRepository = mock(TypeEffectivenessRepository.class);
        when(typeRepository.findAll()).thenReturn(List.of());

        MetaTrendService service = new MetaTrendService(
                standingRepository, digestRepository, pokemonRepository, typeRepository);
        MetaTrendDigest digest = service.recompute("M-C");

        @SuppressWarnings("unchecked")
        List<java.util.Map<String, Object>> speciesTrend =
                (List<java.util.Map<String, Object>>) service.toResponse(digest).get("speciesTrend");
        assertEquals(1, speciesTrend.size());
        assertEquals("maushold-family-of-four", speciesTrend.get(0).get("key"));
    }

    private static MetaTrendService newService(PokemonRepository pokemonRepository) {
        return new MetaTrendService(
                mock(LimitlessStandingRepository.class),
                mock(MetaTrendDigestRepository.class),
                pokemonRepository,
                mock(TypeEffectivenessRepository.class)
        );
    }
}
