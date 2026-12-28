package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.LimitlessTournament;
import com.pokechampions.backend.limitless.LimitlessClient;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TournamentTeamRefreshServiceTest {

    private final LimitlessClient client = mock(LimitlessClient.class);
    private final LimitlessTournamentRepository tournaments = mock(LimitlessTournamentRepository.class);
    private final DecklistCanonicalizationService canonicalization = mock(DecklistCanonicalizationService.class);
    private final TournamentTeamImportService importer = mock(TournamentTeamImportService.class);
    private final TournamentTeamRefreshService service =
            new TournamentTeamRefreshService(client, tournaments, canonicalization, importer, 0);

    private static LimitlessTournament tournament(String id, boolean decklists) {
        LimitlessTournament t = new LimitlessTournament();
        t.setTournamentId(id);
        t.setName(id);
        t.setDecklists(decklists);
        return t;
    }

    @Test
    void refetchesStandingsAndContinuesAfterAFailedTournament() {
        when(tournaments.findByFormatIgnoreCaseOrderByTournamentDateDesc(eq("M-D"), any())).thenReturn(
                new PageImpl<>(List.of(tournament("broken", true), tournament("nolists", false), tournament("ok", true))));
        when(canonicalization.normalizeDecklist(any())).thenAnswer(inv -> inv.getArgument(0));
        when(client.getStandings("broken")).thenThrow(new RuntimeException("503"));
        when(client.getStandings("ok")).thenReturn(List.of(
                Map.of("player", "alice", "decklist", List.of(Map.of("id", "incineroar"))),
                Map.of("player", "no-list")));
        TournamentTeamImportService.RefreshCounts counts = new TournamentTeamImportService.RefreshCounts();
        counts.teamsChecked = 4;
        counts.teamsUpdated = 3;
        when(importer.refreshImportedTeams(any(), any(), anyBoolean())).thenReturn(counts);

        TournamentTeamRefreshService.RefreshReport report = service.refresh("M-D", 0, 30, true);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<TournamentTeamImportService.Entry>> entries = ArgumentCaptor.forClass(List.class);
        verify(importer).refreshImportedTeams(any(), entries.capture(), eq(true));
        assertEquals(1, entries.getValue().size());
        assertEquals("alice", entries.getValue().get(0).playerName());
        assertEquals("[{\"id\":\"incineroar\"}]", entries.getValue().get(0).decklistJson());
        verify(client, never()).getStandings("nolists");
        verify(canonicalization).reloadAliasMaps();
        assertEquals(2, report.tournamentsScanned());
        assertEquals(1, report.errors());
        assertEquals(4, report.teamsChecked());
        assertEquals(3, report.teamsUpdated());
    }
}
