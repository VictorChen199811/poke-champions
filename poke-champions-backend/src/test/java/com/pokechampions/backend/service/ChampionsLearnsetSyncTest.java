package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonMove;
import com.pokechampions.backend.repository.*;
import com.sun.net.httpserver.HttpServer;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ChampionsLearnsetSyncTest {

    private static final String LEARNSETS = """
            export const Learnsets = {
            \theatran: {
            \t\tlearnset: {
            \t\t\tearthpower: ["9M"],
            \t\t\tmagmastorm: ["9M"],
            \t\t},
            \t},
            \tpikachu: {
            \t\tlearnset: {
            \t\t\tthunderbolt: ["9M"],
            \t\t},
            \t},
            };
            """;

    private HttpServer server;
    private PokemonRepository pokemonRepository;
    private PokemonMoveRepository pokemonMoveRepository;
    private MoveRepository moveRepository;
    private ChampionsDataSyncService service;

    private final Pokemon heatran = new Pokemon(485, "0485-000", "Heatran", "heatran", false);
    private final Pokemon pikachu = new Pokemon(25, "0025-000", "Pikachu", "pikachu", false);
    private final Move earthPower = move("earth-power");
    private final Move magmaStorm = move("magma-storm");
    private final Move charm = move("charm");
    private final Move thunderbolt = move("thunderbolt");

    private static Move move(String name) {
        Move m = new Move();
        m.setName(name);
        return m;
    }

    @BeforeEach
    void setUp() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/learnsets.ts", ex -> {
            byte[] body = LEARNSETS.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        server.start();

        pokemonRepository = mock(PokemonRepository.class);
        pokemonMoveRepository = mock(PokemonMoveRepository.class);
        moveRepository = mock(MoveRepository.class);
        service = new ChampionsDataSyncService(moveRepository, mock(HeldItemRepository.class), pokemonRepository,
                pokemonMoveRepository, mock(PokemonTypeRepository.class), mock(EntityManager.class));
        ReflectionTestUtils.setField(service, "showdownBaseUrl",
                "http://127.0.0.1:" + server.getAddress().getPort() + "/");

        when(moveRepository.findAll()).thenReturn(List.of(earthPower, magmaStorm, charm, thunderbolt));
        when(pokemonRepository.findAll()).thenReturn(List.of(heatran, pikachu));
        when(pokemonRepository.findByApiName("heatran")).thenReturn(Optional.of(heatran));
        when(pokemonMoveRepository.findByPokemon(heatran)).thenReturn(List.of(
                new PokemonMove(heatran, earthPower, Move.MoveSource.CHAMPIONS_GAME8, true),
                new PokemonMove(heatran, charm, Move.MoveSource.CHAMPIONS_GAME8, true)));
        when(pokemonMoveRepository.findByPokemon(pikachu)).thenReturn(List.of());
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    @Test
    void syncsOnlyTheRequestedPokemon() {
        var report = service.syncLearnsets(false, true, "Heatran");

        assertEquals(1, report.speciesDiffs().size());
        assertEquals("heatran", report.speciesDiffs().get(0).apiName());
        verify(pokemonMoveRepository, never()).findByPokemon(pikachu);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<PokemonMove>> added = ArgumentCaptor.forClass(List.class);
        verify(pokemonMoveRepository).saveAll(added.capture());
        assertEquals(List.of("magma-storm"),
                added.getValue().stream().map(l -> l.getMove().getName()).toList());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<PokemonMove>> removed = ArgumentCaptor.forClass(List.class);
        verify(pokemonMoveRepository).deleteAll(removed.capture());
        assertEquals(List.of("charm"),
                removed.getValue().stream().map(l -> l.getMove().getName()).toList());
    }

    @Test
    void syncsEveryPokemonWithoutApiName() {
        var report = service.syncLearnsets(true, false);

        assertEquals(2, report.speciesDiffs().size());
        verify(pokemonMoveRepository).findByPokemon(pikachu);
        verify(pokemonMoveRepository, never()).saveAll(any());
    }

    @Test
    void rejectsUnknownApiName() {
        when(pokemonRepository.findByApiName("missingno")).thenReturn(Optional.empty());
        assertThrows(IllegalArgumentException.class, () -> service.syncLearnsets(true, false, "missingno"));
        verify(pokemonMoveRepository, never()).findByPokemon(any());
    }
}
