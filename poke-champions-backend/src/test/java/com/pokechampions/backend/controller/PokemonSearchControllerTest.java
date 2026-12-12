package com.pokechampions.backend.controller;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.repository.AbilityRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class PokemonSearchControllerTest {
    private final PokemonMoveRepository moves = mock(PokemonMoveRepository.class);
    private final PokemonAbilityRepository pokemonAbilities = mock(PokemonAbilityRepository.class);
    private final AbilityRepository abilities = mock(AbilityRepository.class);
    private final PokemonSearchController controller = new PokemonSearchController(moves, pokemonAbilities, abilities);

    @Test
    void optionsContainOnlyLinkedNames() {
        Move move = mock(Move.class);
        when(move.getName()).thenReturn("earthquake");
        when(move.getJapaneseName()).thenReturn("じしん");
        Ability ability = mock(Ability.class);
        when(ability.getName()).thenReturn("levitate");
        when(ability.getJapaneseName()).thenReturn("ふゆう");
        when(moves.findLearnableMoves()).thenReturn(List.of(move));
        when(pokemonAbilities.findAvailableAbilities()).thenReturn(List.of(ability));

        var result = controller.searchOptions();

        assertEquals("earthquake", result.get("moves").getFirst().name());
        assertEquals("じしん", result.get("moves").getFirst().japaneseName());
        assertEquals("levitate", result.get("abilities").getFirst().name());
        assertEquals("ふゆう", result.get("abilities").getFirst().japaneseName());
    }

    @Test
    void abilityLookupUsesSlugAndReturnsPokemonIdentifiers() {
        Ability ability = mock(Ability.class);
        when(ability.getName()).thenReturn("levitate");
        when(abilities.findByName("levitate")).thenReturn(Optional.of(ability));
        when(pokemonAbilities.findPokemonApiNamesByAbilityName("levitate"))
                .thenReturn(List.of("gengar", "rotom"));

        var result = controller.abilityPokemon("LEVITATE");

        assertEquals(List.of("gengar", "rotom"), result.getBody());
        assertEquals(404, controller.abilityPokemon("missing").getStatusCode().value());
    }
}
