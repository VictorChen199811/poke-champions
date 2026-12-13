package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonType;
import com.pokechampions.backend.entity.PokemonTypeSlot;
import com.pokechampions.backend.entity.TypeEffectiveness;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.PokemonTypeRepository;
import com.pokechampions.backend.repository.TypeEffectivenessRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PokemonDetailsBatchServiceTest {

    private final PokemonRepository pokemonRepository = mock(PokemonRepository.class);
    private final PokemonMoveRepository pokemonMoveRepository = mock(PokemonMoveRepository.class);
    private final PokemonAbilityRepository pokemonAbilityRepository = mock(PokemonAbilityRepository.class);
    private final PokemonTypeRepository typeRepository = mock(PokemonTypeRepository.class);
    private final TypeEffectivenessRepository effectivenessRepository = mock(TypeEffectivenessRepository.class);

    private final TypeMatchupService matchupService =
            new TypeMatchupService(typeRepository, effectivenessRepository, pokemonRepository);
    private final PokemonDetailsBatchService service = new PokemonDetailsBatchService(
            pokemonRepository, pokemonMoveRepository, pokemonAbilityRepository, matchupService);

    private final PokemonType dragon = type(1, "dragon");
    private final PokemonType ground = type(2, "ground");
    private final PokemonType ice = type(3, "ice");
    private final PokemonType electric = type(4, "electric");

    @BeforeEach
    void typeChart() {
        when(typeRepository.findAll()).thenReturn(List.of(dragon, ground, ice, electric));
        // mock 要先建好再交給 thenReturn（不能在 stubbing 進行中再建立別的 mock）
        List<TypeEffectiveness> chart = List.of(
                effect(ice, dragon, 2.0),
                effect(ice, ground, 2.0),
                effect(dragon, dragon, 2.0),
                effect(electric, ground, 0.0),
                effect(electric, dragon, 0.5));
        when(effectivenessRepository.findAll()).thenReturn(chart);
    }

    @Test
    void returnsMatchupMovesAndAbilitiesForEveryPokemon() {
        Pokemon garchomp = pokemon(10L, "garchomp", dragon, ground);
        Pokemon pikachu = pokemon(11L, "pikachu", electric);
        when(pokemonRepository.findAllByOrderByFormId()).thenReturn(List.of(garchomp, pikachu));
        when(pokemonMoveRepository.findAllLearnableMoveRows()).thenReturn(List.of(
                new Object[]{10L, "earthquake", Move.MoveSource.values()[0], true},
                new Object[]{10L, "protect", Move.MoveSource.values()[0], false},
                new Object[]{11L, "protect", Move.MoveSource.values()[0], true}));
        when(pokemonAbilityRepository.findAllPokemonAbilityRows()).thenReturn(List.<Object[]>of(
                new Object[]{10L, "rough-skin", 3, true}));
        Move earthquake = move("earthquake", ground);
        Move protect = move("protect", dragon);
        when(pokemonMoveRepository.findLearnableMoves()).thenReturn(List.of(protect, earthquake));
        Ability roughSkin = mock(Ability.class);
        when(roughSkin.getName()).thenReturn("rough-skin");
        when(roughSkin.getJapaneseName()).thenReturn("さめはだ");
        when(pokemonAbilityRepository.findAvailableAbilities()).thenReturn(List.of(roughSkin));

        PokemonDetailsBatchService.Batch batch = service.loadAll();

        assertEquals(List.of("garchomp", "pikachu"), List.copyOf(batch.pokemon().keySet()));

        PokemonDetailsBatchService.Entry entry = batch.pokemon().get("garchomp");
        assertEquals(List.of("dragon", "ground"), entry.matchup().types());
        assertEquals(List.of("ice"), entry.matchup().quadWeaknesses().stream().map(t -> t.type()).toList());
        assertEquals(List.of("dragon"), entry.matchup().weaknesses().stream().map(t -> t.type()).toList());
        assertEquals(List.of("electric"), entry.matchup().immunities().stream().map(t -> t.type()).toList());
        assertEquals(List.of("earthquake", "protect"), entry.moves().stream().map(m -> m.name()).toList());
        assertTrue(entry.moves().get(0).verified());
        assertEquals(Move.MoveSource.values()[0].name(), entry.moves().get(0).source());
        assertEquals(new PokemonDetailsBatchService.AbilityLink("rough-skin", 3, true), entry.abilities().get(0));

        PokemonDetailsBatchService.Entry other = batch.pokemon().get("pikachu");
        assertEquals(List.of("protect"), other.moves().stream().map(m -> m.name()).toList());
        assertTrue(other.abilities().isEmpty());

        assertEquals(List.of("earthquake", "protect"), List.copyOf(batch.moves().keySet()));
        assertEquals("ground", batch.moves().get("earthquake").get("type"));
        assertEquals("さめはだ", batch.abilities().get("rough-skin").get("japaneseName"));
    }

    @Test
    void readsTheTypeChartOnceHoweverManyPokemon() {
        List<Pokemon> roster = List.of(
                pokemon(1L, "a", dragon), pokemon(2L, "b", ground), pokemon(3L, "c", ice, electric));
        when(pokemonRepository.findAllByOrderByFormId()).thenReturn(roster);

        service.loadAll();

        verify(typeRepository, times(1)).findAll();
        verify(effectivenessRepository, times(1)).findAll();
        verify(effectivenessRepository, never()).findByAttackingTypeAndDefendingType(any(), any());
    }

    @Test
    void batchMatchupEqualsThePerPokemonEndpoint() {
        Pokemon garchomp = pokemon(10L, "garchomp", dragon, ground);
        when(effectivenessRepository.findByAttackingTypeAndDefendingType(any(), any()))
                .thenAnswer(call -> effectivenessRepository.findAll().stream()
                        .filter(te -> te.getAttackingType() == call.getArgument(0)
                                && te.getDefendingType() == call.getArgument(1))
                        .findFirst());

        assertEquals(matchupService.getDefensiveProfile(garchomp),
                matchupService.getDefensiveProfiles(List.of(garchomp)).get(0));
    }

    private static PokemonType type(int id, String name) {
        PokemonType type = mock(PokemonType.class);
        when(type.getId()).thenReturn(id);
        when(type.getName()).thenReturn(name);
        return type;
    }

    private static TypeEffectiveness effect(PokemonType attacking, PokemonType defending, double multiplier) {
        TypeEffectiveness te = mock(TypeEffectiveness.class);
        when(te.getAttackingType()).thenReturn(attacking);
        when(te.getDefendingType()).thenReturn(defending);
        when(te.getMultiplier()).thenReturn(multiplier);
        return te;
    }

    private static Pokemon pokemon(Long id, String apiName, PokemonType... types) {
        Pokemon pokemon = mock(Pokemon.class);
        when(pokemon.getId()).thenReturn(id);
        when(pokemon.getApiName()).thenReturn(apiName);
        List<PokemonTypeSlot> slots = new java.util.ArrayList<>();
        for (int i = 0; i < types.length; i++) {
            PokemonTypeSlot slot = mock(PokemonTypeSlot.class);
            when(slot.getSlot()).thenReturn(i + 1);
            when(slot.getType()).thenReturn(types[i]);
            slots.add(slot);
        }
        when(pokemon.getTypeSlots()).thenReturn(slots);
        return pokemon;
    }

    private static Move move(String name, PokemonType type) {
        Move move = mock(Move.class);
        when(move.getName()).thenReturn(name);
        when(move.getType()).thenReturn(type);
        when(move.getCategory()).thenReturn(Move.MoveCategory.values()[0]);
        return move;
    }
}
