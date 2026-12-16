package com.pokechampions.backend.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class MetaRollSyncServiceTest {

    @Test
    void megaFormsFallBackToBaseSpecies() {
        assertEquals(List.of("heatran"), MetaRollSyncService.lookupCandidates("heatran"));
        assertEquals(List.of("heatran-mega", "heatran"), MetaRollSyncService.lookupCandidates("heatran-mega"));
        assertEquals(List.of("charizard-mega-x", "charizard"), MetaRollSyncService.lookupCandidates("charizard-mega-x"));
        assertEquals(List.of("garchomp-mega-z", "garchomp"), MetaRollSyncService.lookupCandidates("garchomp-mega-z"));
    }

    @Test
    void schedulerStatusFromResult() {
        assertEquals(ScheduleRunHistoryService.STATUS_SKIPPED,
                MetaRollSyncScheduler.statusOf(Map.of("ok", true, "skipped", true)));
        assertEquals(ScheduleRunHistoryService.STATUS_SUCCESS,
                MetaRollSyncScheduler.statusOf(Map.of("ok", true, "skipped", false)));
        assertEquals(ScheduleRunHistoryService.STATUS_FAILED,
                MetaRollSyncScheduler.statusOf(Map.of("ok", false, "skipped", false)));
    }
}
