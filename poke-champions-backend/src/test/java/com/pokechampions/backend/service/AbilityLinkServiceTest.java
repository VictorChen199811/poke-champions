package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonAbility;
import com.pokechampions.backend.repository.AbilityRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class AbilityLinkServiceTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void everyLinkedAbilityHasLocalizedText() {
        JsonNode links = new AbilityLinkService(null, null, null, mapper).load().path("pokemon");
        JsonNode overrides = new TextOverrideService(null, null, mapper).load().path("abilities");
        assertTrue(links.has("rillaboom"));
        links.fields().forEachRemaining(e -> e.getValue().forEach(link -> {
            String name = link.path("ability").asText();
            JsonNode o = overrides.get(name);
            assertNotNull(o, e.getKey() + " -> " + name + " has no text override");
            assertFalse(o.path("chineseName").asText().isBlank(), name);
        }));
    }

    @Test
    void addsMissingLinkOnceAndCreatesAbility() {
        PokemonRepository pokemonRepo = mock(PokemonRepository.class);
        AbilityRepository abilityRepo = mock(AbilityRepository.class);
        PokemonAbilityRepository linkRepo = mock(PokemonAbilityRepository.class);
        Pokemon rillaboom = new Pokemon();
        when(pokemonRepo.findByApiName(anyString())).thenReturn(Optional.empty());
        when(pokemonRepo.findByApiName("rillaboom")).thenReturn(Optional.of(rillaboom));
        Ability overgrow = new Ability("overgrow", "Overgrow");
        List<PokemonAbility> stored = new ArrayList<>(List.of(new PokemonAbility(rillaboom, overgrow, 1, false)));
        when(linkRepo.findByPokemon(rillaboom)).thenAnswer(i -> new ArrayList<>(stored));
        when(linkRepo.save(any())).thenAnswer(i -> { stored.add(i.getArgument(0)); return i.getArgument(0); });
        when(abilityRepo.findByName("grassy-surge")).thenReturn(Optional.empty());
        when(abilityRepo.save(any())).thenAnswer(i -> i.getArgument(0));

        AbilityLinkService service = new AbilityLinkService(pokemonRepo, abilityRepo, linkRepo, mapper);
        assertEquals(1, service.applyAll());
        PokemonAbility added = stored.get(1);
        assertEquals("grassy-surge", added.getAbility().getName());
        assertEquals(3, added.getSlot());
        assertTrue(added.isHidden());

        assertEquals(0, service.applyAll(), "second run must not add duplicates");
    }
}
