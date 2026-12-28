package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.Ability;
import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonAbility;
import com.pokechampions.backend.entity.PokemonMove;
import com.pokechampions.backend.entity.PokemonType;
import com.pokechampions.backend.entity.PokemonTypeSlot;
import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.repository.AppUserRepository;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.SharedTeamRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TournamentTeamImportServiceTest {

    private final SharedTeamRepository sharedTeams = mock(SharedTeamRepository.class);
    private final AppUserRepository users = mock(AppUserRepository.class);
    private final PokemonRepository pokemonRepo = mock(PokemonRepository.class);
    private final PokemonMoveRepository pokemonMoves = mock(PokemonMoveRepository.class);
    private final PokemonAbilityRepository pokemonAbilities = mock(PokemonAbilityRepository.class);
    private final HeldItemRepository items = mock(HeldItemRepository.class);
    private final TeamShareService teamShareService = mock(TeamShareService.class);
    private final ObjectMapper mapper = new ObjectMapper();

    private TournamentTeamImportService service;
    private Pokemon charizard;
    private Pokemon charizardMegaY;
    private Pokemon incineroar;

    private static final TournamentTeamImportService.TournamentInfo TOURNAMENT =
            new TournamentTeamImportService.TournamentInfo("t1", "Weekly Cup #5",
                    Instant.parse("2026-12-05T16:00:00Z"), 64);

    @BeforeEach
    void setUp() {
        PokemonType fire = new PokemonType("fire", "火");
        PokemonType flying = new PokemonType("flying", "飛行");
        PokemonType dark = new PokemonType("dark", "惡");

        charizard = pokemon(6, "0006-000", "Charizard", "charizard", false, fire, flying);
        charizardMegaY = pokemon(6, "0006-003", "Mega Charizard Y", "charizard", true, fire, flying);
        incineroar = pokemon(727, "0727-000", "Incineroar", "incineroar", false, fire, dark);
        when(pokemonRepo.findAll()).thenReturn(List.of(charizardMegaY, charizard, incineroar));

        Move heatWave = new Move("heat-wave", "Heat Wave", fire, Move.MoveCategory.SPECIAL, 95, 10, "", Move.MoveSource.MANUAL);
        Move protect = new Move("protect", "Protect", new PokemonType("normal", "一般"), Move.MoveCategory.STATUS, null, 10, "", Move.MoveSource.MANUAL);
        when(pokemonMoves.findByPokemon(any())).thenAnswer(inv -> List.of(
                new PokemonMove(inv.getArgument(0), heatWave, Move.MoveSource.CHAMPIONS_GAME8, true),
                new PokemonMove(inv.getArgument(0), protect, Move.MoveSource.CHAMPIONS_GAME8, true)));
        when(pokemonAbilities.findByPokemonOrderBySlot(any())).thenAnswer(inv -> List.of(
                new PokemonAbility(inv.getArgument(0), new Ability("blaze", "Blaze"), 1, false),
                new PokemonAbility(inv.getArgument(0), new Ability("solar-power", "Solar Power"), 3, true)));
        when(items.findByName("charizardite-y")).thenReturn(Optional.of(
                new HeldItem("charizardite-y", "Charizardite Y", HeldItem.ItemCategory.MEGA_STONE, null, null, null)));

        when(users.findByFirebaseUid(anyString())).thenReturn(Optional.of(new AppUser()));
        when(teamShareService.create(any(), any())).thenAnswer(inv -> inv.getArgument(0));

        service = new TournamentTeamImportService(sharedTeams, users, pokemonRepo, pokemonMoves, pokemonAbilities,
                items, mock(LimitlessTournamentRepository.class), mock(LimitlessStandingRepository.class),
                teamShareService, mapper, 4, null);
    }

    private static Pokemon pokemon(int dex, String formId, String name, String apiName, boolean mega,
                                   PokemonType... types) {
        Pokemon p = new Pokemon(dex, formId, name, apiName, mega);
        for (int i = 0; i < types.length; i++) {
            p.getTypeSlots().add(new PokemonTypeSlot(p, types[i], i + 1));
        }
        return p;
    }

    private static TournamentTeamImportService.Entry entry(String player, Integer placing, String deck) {
        return new TournamentTeamImportService.Entry(player, placing, 7, 1, 0, deck);
    }

    private static final String DECK = """
            [{"id":"charizard-mega-y","ability":"Solar Power","item":"charizardite-y","nature":"Timid","attacks":["heat-wave","protect","not-learnable"]},
             {"id":"incineroar","ability":"Intimidate","item":"NONE","attacks":["protect"]},
             {"id":"unknownmon","attacks":[]}]
            """;

    @Test
    void importsOnlyTopFourWithDecklists() {
        int created = service.importTopTeams(TOURNAMENT, List.of(
                entry("alice", 1, DECK),
                entry("bob", 4, DECK),
                entry("carol", 5, DECK),
                entry("dave", 2, null),
                entry("erin", null, DECK)));

        assertEquals(2, created);
        verify(teamShareService, times(2)).create(any(), any());
    }

    @Test
    void skipsTeamsAlreadyImported() {
        when(sharedTeams.existsBySourceKey("limitless:t1:alice")).thenReturn(true);

        int created = service.importTopTeams(TOURNAMENT, List.of(entry("alice", 1, DECK)));

        assertEquals(0, created);
        verify(teamShareService, never()).create(any(), any());
    }

    @Test
    void buildsSnapshotInTeamBuilderShape() throws Exception {
        service.importTopTeams(TOURNAMENT, List.of(entry("alice", 1, DECK)));

        ArgumentCaptor<SharedTeam> captor = ArgumentCaptor.forClass(SharedTeam.class);
        verify(teamShareService).create(captor.capture(), any());
        SharedTeam team = captor.getValue();

        assertEquals("#1 alice · Weekly Cup #5", team.getTitle());
        assertEquals("Limitless VGC · 2026-12-05 · 7-1-0 · 64 players", team.getDescription());
        assertEquals("doubles", team.getBattleFormat());
        assertEquals("limitless:t1:alice", team.getSourceKey());
        assertTrue(team.isPublic());
        assertEquals(LocalDateTime.of(2026, 12, 5, 16, 0), team.getCreatedAt());

        List<Map<String, Object>> snap = mapper.readValue(team.getTeamSnapshot(), new TypeReference<>() {});
        assertEquals(6, snap.size(), "always six slots, like the team builder");

        Map<String, Object> zard = snap.get(0);
        @SuppressWarnings("unchecked")
        Map<String, Object> zardMon = (Map<String, Object>) zard.get("pokemon");
        assertFalse((Boolean) zardMon.get("mega"), "mega id maps back to the base form; the stone drives mega");
        assertEquals("0006-000", zardMon.get("formId"));
        assertEquals(List.of("fire", "flying"), zard.get("types"));
        assertEquals("solar-power", ((Map<?, ?>) zard.get("ability")).get("name"));
        assertEquals("charizardite-y", ((Map<?, ?>) zard.get("heldItem")).get("name"));
        List<?> moves = (List<?>) zard.get("moves");
        assertEquals(4, moves.size());
        assertEquals("heat-wave", ((Map<?, ?>) moves.get(0)).get("name"));
        assertEquals("protect", ((Map<?, ?>) moves.get(1)).get("name"));
        assertNull(moves.get(2), "moves the species can't learn are dropped");
        assertEquals("timid", zard.get("nature"));

        Map<String, Object> incin = snap.get(1);
        assertNull(incin.get("heldItem"));
        assertEquals("serious", incin.get("nature"), "no nature listed");
        assertNull(incin.get("ability"), "unknown ability with several options stays empty");

        assertNull(snap.get(2).get("pokemon"), "unmapped species is skipped, remaining slots empty");

        List<Map<String, Object>> previews = mapper.readValue(team.getPreviewPokemonIds(), new TypeReference<>() {});
        assertEquals(2, previews.size());
        assertEquals("incineroar", previews.get(1).get("apiName"));
    }

    @Test
    void teamWithNoMappableSpeciesIsNotCreated() {
        int created = service.importTopTeams(TOURNAMENT, List.of(entry("alice", 1, "[{\"id\":\"unknownmon\"}]")));

        assertEquals(0, created);
        verify(teamShareService, never()).create(any(), any());
    }

    // ── 特性與道具對應 ───────────────────────────────────

    private List<Map<String, Object>> importedSnapshot(String deck) throws Exception {
        service.importTopTeams(TOURNAMENT, List.of(entry("alice", 1, deck)));
        ArgumentCaptor<SharedTeam> captor = ArgumentCaptor.forClass(SharedTeam.class);
        verify(teamShareService).create(captor.capture(), any());
        return mapper.readValue(captor.getValue().getTeamSnapshot(), new TypeReference<>() {});
    }

    private void megaCharizardHasDrought() {
        when(pokemonAbilities.findByPokemonOrderBySlot(charizardMegaY)).thenReturn(List.of(
                new PokemonAbility(charizardMegaY, new Ability("drought", "Drought"), 1, false)));
    }

    @Test
    void megaAbilityIsKeptWhenHoldingTheStone() throws Exception {
        megaCharizardHasDrought();

        Map<String, Object> zard = importedSnapshot(
                "[{\"id\":\"charizard\",\"ability\":\"Drought\",\"item\":\"charizardite-y\"}]").get(0);

        assertEquals("drought", ((Map<?, ?>) zard.get("ability")).get("name"));
        assertNull(zard.get("baseAbility"), "the base form's ability was not listed");
    }

    @Test
    void megaAbilityIsNotUsedWithoutTheStone() throws Exception {
        megaCharizardHasDrought();

        Map<String, Object> zard = importedSnapshot(
                "[{\"id\":\"charizard\",\"ability\":\"Drought\",\"item\":\"NONE\"}]").get(0);

        assertNull(zard.get("ability"));
    }

    @Test
    void onlyKnownAbilityIsNotSubstitutedForADifferentListedOne() throws Exception {
        when(pokemonAbilities.findByPokemonOrderBySlot(incineroar)).thenReturn(List.of(
                new PokemonAbility(incineroar, new Ability("blaze", "Blaze"), 1, false)));

        List<Map<String, Object>> snap = importedSnapshot(
                "[{\"id\":\"incineroar\",\"ability\":\"Intimidate\"},{\"id\":\"incineroar\"}]");

        assertNull(snap.get(0).get("ability"), "a listed ability we don't know must not become another one");
        assertEquals("blaze", ((Map<?, ?>) snap.get(1).get("ability")).get("name"), "nothing listed: only option");
    }

    @Test
    void itemKeptAsUnknownIsResolvedOnceTheTableHasIt() throws Exception {
        Map<String, Object> zard = importedSnapshot(
                "[{\"id\":\"charizard\",\"item\":\"NONE\",\"unknownItem\":\"Charizardite Y\"}]").get(0);

        assertEquals("charizardite-y", ((Map<?, ?>) zard.get("heldItem")).get("name"));
    }

    // ── 修正已匯入的隊伍 ─────────────────────────────────

    private SharedTeam existingTeam(String snapshot) {
        SharedTeam team = new SharedTeam();
        team.setSourceKey("limitless:t1:alice");
        team.setTeamSnapshot(snapshot);
        when(sharedTeams.findBySourceKeyIn(any())).thenReturn(List.of(team));
        return team;
    }

    private static final String OLD_SNAPSHOT = """
            [{"pokemon":{"apiName":"charizard"},"heldItem":null,"nature":"serious"},
             {"pokemon":null,"heldItem":null}]
            """;

    @Test
    void refreshUpdatesExistingTeamInPlace() throws Exception {
        existingTeam(OLD_SNAPSHOT);

        TournamentTeamImportService.RefreshCounts counts =
                service.refreshImportedTeams(TOURNAMENT, List.of(entry("alice", null, DECK)), false);

        ArgumentCaptor<String> snapshot = ArgumentCaptor.forClass(String.class);
        verify(sharedTeams).updateImportedContent(eq("limitless:t1:alice"), snapshot.capture(), anyString());
        List<Map<String, Object>> snap = mapper.readValue(snapshot.getValue(), new TypeReference<>() {});
        assertEquals("timid", snap.get(0).get("nature"));
        assertEquals("charizardite-y", ((Map<?, ?>) snap.get(0).get("heldItem")).get("name"));
        assertEquals(1, counts.teamsUpdated);
        assertEquals(1, counts.teamsWithItemsAdded);
        assertEquals(1, counts.teamsWithMembersAdded);
        verify(teamShareService, never()).create(any(), any());
        verify(sharedTeams, never()).save(any());
    }

    @Test
    void dryRunCountsWithoutWriting() {
        existingTeam(OLD_SNAPSHOT);

        TournamentTeamImportService.RefreshCounts counts =
                service.refreshImportedTeams(TOURNAMENT, List.of(entry("alice", null, DECK)), true);

        assertEquals(1, counts.teamsUpdated);
        verify(sharedTeams, never()).updateImportedContent(anyString(), anyString(), anyString());
    }

    @Test
    void refreshIsANoOpWhenNothingChanged() throws Exception {
        existingTeam(mapper.writeValueAsString(importedSnapshot(DECK)));

        TournamentTeamImportService.RefreshCounts counts =
                service.refreshImportedTeams(TOURNAMENT, List.of(entry("alice", null, DECK)), false);

        assertEquals(1, counts.teamsChecked);
        assertEquals(0, counts.teamsUpdated);
        verify(sharedTeams, never()).updateImportedContent(anyString(), anyString(), anyString());
    }

    @Test
    void refreshNeverReplacesATeamWithLessData() {
        existingTeam("""
                [{"pokemon":{"apiName":"charizard"},"heldItem":{"name":"a"}},
                 {"pokemon":{"apiName":"incineroar"},"heldItem":{"name":"b"}}]
                """);

        TournamentTeamImportService.RefreshCounts counts =
                service.refreshImportedTeams(TOURNAMENT, List.of(entry("alice", null, DECK)), false);

        assertEquals(1, counts.teamsKept);
        assertEquals(0, counts.teamsUpdated);
        verify(sharedTeams, never()).updateImportedContent(anyString(), anyString(), anyString());
    }
}
