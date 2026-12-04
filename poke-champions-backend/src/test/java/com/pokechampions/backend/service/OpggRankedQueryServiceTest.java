package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.entity.OpggRankedSpecies;
import com.pokechampions.backend.opgg.OpggBattleMode;
import com.pokechampions.backend.opgg.OpggUsageEntry;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;

class OpggRankedQueryServiceTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void snapshotBodyUsesRankNotBringRate() throws Exception {
        OpggRankedQueryService service = new OpggRankedQueryService(
                mock(com.pokechampions.backend.repository.OpggRankedSnapshotRepository.class),
                mock(OpggRankedSyncService.class),
                mapper
        );
        OpggRankedSnapshot snap = new OpggRankedSnapshot();
        snap.setBattleMode("double");
        snap.setSeason("m-6");
        snap.setComparisonSeason("M-5");
        snap.setSourceUpdatedAt(Instant.parse("2026-09-20T12:30:00Z"));
        snap.setComputedAt(Instant.parse("2026-09-20T12:40:00Z"));
        snap.setRankedCount(2);
        OpggRankedSpecies row = new OpggRankedSpecies();
        row.setSnapshot(snap);
        row.setSpeciesId("umbreon");
        row.setSourceKey("umbreon");
        row.setRank(1);
        row.setRankChange(2);
        row.setRankScore(1.0);
        row.setMovesJson(mapper.writeValueAsString(List.of(new OpggUsageEntry("foul-play", 0.8))));
        row.setItemsJson(mapper.writeValueAsString(List.of(new OpggUsageEntry("leftovers", 0.585))));
        row.setAbilitiesJson("[]");
        row.setTeammatesJson("[]");
        snap.setSpecies(new LinkedHashSet<>(List.of(row)));

        Map<String, Object> body = service.toSnapshotBody(snap, "umbreon", true);
        assertEquals("op.gg", body.get("source"));
        assertEquals("double", body.get("battleMode"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rankings = (List<Map<String, Object>>) body.get("speciesRankings");
        assertEquals(1, rankings.get(0).get("rank"));
        assertEquals(2, rankings.get(0).get("rankChange"));
        assertNull(rankings.get(0).get("bringRate"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> moves = (List<Map<String, Object>>) body.get("speciesMoves");
        assertEquals("foul-play", moves.get(0).get("moveName"));
        assertEquals(0.8, (Double) moves.get(0).get("presenceRate"), 1e-9);
    }
}
