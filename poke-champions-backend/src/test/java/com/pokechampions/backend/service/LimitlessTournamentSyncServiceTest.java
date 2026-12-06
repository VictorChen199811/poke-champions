package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.LimitlessTournament;
import com.pokechampions.backend.limitless.LimitlessClient;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LimitlessTournamentSyncServiceTest {

    private final LimitlessClient client = mock(LimitlessClient.class);
    private final LimitlessTournamentRepository tournaments = mock(LimitlessTournamentRepository.class);
    private final LimitlessStandingRepository standings = mock(LimitlessStandingRepository.class);

    private LimitlessTournamentSyncService service(String fallbackSources) {
        when(tournaments.findByTournamentId(anyString())).thenReturn(Optional.empty());
        when(tournaments.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(client.getTournamentDetails(anyString())).thenAnswer(inv -> Map.of("format", "M-C", "decklists", false));
        when(client.listTournaments(eq("VGC"), anyString(), anyInt(), anyInt())).thenReturn(List.of());
        return new LimitlessTournamentSyncService(client, tournaments, standings,
                mock(DecklistCanonicalizationService.class), mock(TournamentTeamImportService.class), 0, 50, 5, "M-D", fallbackSources, "2026-12-02");
    }

    private static Map<String, Object> row(String id, String name, String date) {
        return Map.of("id", id, "name", name, "date", date, "players", 16);
    }

    @Test
    void activeFormatPullsMatchingEventsFromFallbackListingsAndStoresThemAsTarget() {
        LimitlessTournamentSyncService svc = service("M-C,CUSTOM");
        when(client.listTournaments("VGC", "M-C", 50, 1)).thenReturn(List.of(
                row("a", "METAVGC ARENA #6 | REG M-D", "2026-12-05T16:00:00.000Z"),
                row("b", "VGC UU Regulation M-C Bi-Weekly #3", "2026-12-05T21:00:00.000Z"),
                row("c", "ValkrixVGC Rising Champions League #14", "2026-12-05T13:00:00.000Z"),
                row("d", "Some Old Cup", "2026-11-20T13:00:00.000Z")));
        when(client.listTournaments("VGC", "CUSTOM", 50, 1)).thenReturn(List.of(
                row("e", "Friday Fight Night 84! M-D", "2026-12-04T23:00:00.000Z"),
                row("f", "Synchronized Worlds #3", "2026-12-05T05:00:00.000Z")));

        LimitlessTournamentSyncService.SyncReport report = svc.syncActiveFormat();

        ArgumentCaptor<LimitlessTournament> saved = ArgumentCaptor.forClass(LimitlessTournament.class);
        verify(tournaments, atLeastOnce()).save(saved.capture());
        Set<String> ids = saved.getAllValues().stream().map(LimitlessTournament::getTournamentId).collect(Collectors.toSet());
        assertEquals(Set.of("a", "c", "e"), ids);
        saved.getAllValues().forEach(t -> assertEquals("M-D", t.getFormat(), "details format must not overwrite"));
        assertEquals(3, report.tournamentsTouched());
        // 第一頁已出現早於 since 的賽事 → 不再翻 M-C 第二頁
        verify(client, never()).listTournaments("VGC", "M-C", 50, 2);
    }

    @Test
    void previouslySyncedEventUnderOldLabelIsRelabeled() {
        LimitlessTournamentSyncService svc = service("M-C");
        LimitlessTournament old = new LimitlessTournament();
        old.setTournamentId("a");
        old.setFormat("M-C");
        old.setSyncedStandingsAt(Instant.parse("2026-12-05T20:00:00Z"));
        when(tournaments.findByTournamentId("a")).thenReturn(Optional.of(old));
        when(client.listTournaments("VGC", "M-C", 50, 1)).thenReturn(List.of(
                row("a", "Alpensee Tour (Reg M-D) #86", "2026-12-02T18:00:00.000Z")));

        LimitlessTournamentSyncService.SyncReport report = svc.syncActiveFormat();

        assertEquals("M-D", old.getFormat());
        assertEquals(1, report.skipped());
        verify(client, never()).getTournamentDetails("a");
    }

    @Test
    void nonActiveFormatDoesNotUseFallback() {
        LimitlessTournamentSyncService svc = service("M-C,CUSTOM");
        svc.syncFormat("VGC", "M-B");
        verify(client, never()).listTournaments(eq("VGC"), eq("CUSTOM"), anyInt(), anyInt());
        verify(client, never()).listTournaments(eq("VGC"), eq("M-C"), anyInt(), anyInt());
    }

    @Test
    void emptyFallbackConfigOnlyQueriesTargetFormat() {
        LimitlessTournamentSyncService svc = service("");
        svc.syncActiveFormat();
        verify(client).listTournaments("VGC", "M-D", 50, 1);
        verify(client, never()).listTournaments(eq("VGC"), eq("M-C"), anyInt(), anyInt());
    }
}
