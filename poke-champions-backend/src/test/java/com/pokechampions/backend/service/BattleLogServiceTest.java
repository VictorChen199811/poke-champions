package com.pokechampions.backend.service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class BattleLogServiceTest {
    @Autowired BattleLogService service;
    private final String owner = UUID.randomUUID().toString();

    private Map<String, Object> battle(String id, long revision) {
        var b = new HashMap<String, Object>();
        b.put("id", id);
        b.put("revision", revision);
        b.put("format", "singles");
        b.put("playedAt", 1770000000000L);
        b.put("plan", "safe");
        b.put("title", "隊伍");
        b.put("season", "S1");
        b.put("result", "pending");
        b.put("note", "note");
        var team = new ArrayList<Map<String, Object>>();
        for (int i = 1; i <= 3; i++) {
            team.add(Map.of("pokemon", Map.of("apiName", "mon-" + i, "nationalDexNumber", i),
                    "moves", List.of(), "nature", "jolly", "points", List.of(1, 2, 3, 4, 5, 6)));
        }
        b.put("team", team);
        b.put("opponents", List.of(Map.of("apiName", "rival", "nationalDexNumber", 4)));
        b.put("recommendation", List.of(0, 1, 2));
        b.put("picks", List.of(0, 2, 1));
        b.put("seen", List.of());
        return b;
    }

    @Test
    void sameRecordIdIsPrivateToEachAccountAndStaleRevisionsConflict() {
        String other = owner + "-other";
        var first = service.save(owner, battle("a", 0));
        assertTrue(service.changes(other, 0).changes().isEmpty());
        var second = service.save(other, battle("a", 0));
        first.put("result", "win");
        var updated = service.save(owner, first);
        assertEquals("pending", service.changes(other, 0).changes().getFirst().get("result"));
        assertEquals("win", service.changes(owner, 1).changes().getFirst().get("result"));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.save(owner, first))
                .getStatusCode().value());
        assertThrows(ResponseStatusException.class, () -> service.delete(owner, "a", (long) second.get("revision")));
        assertTrue(service.changes(owner, (long) updated.get("revision")).changes().isEmpty());
    }

    @Test
    void deviceImportIsIdempotentAndCannotResurrectDeletesOrUndoEdits() {
        var imported = battle("b", 18);
        assertEquals(1, service.merge(owner, List.of(imported, imported), false));
        var loaded = service.changes(owner, 0).changes().getFirst();
        loaded.put("note", "newer");
        var saved = service.save(owner, loaded);
        assertEquals(0, service.merge(owner, List.of(imported), true));
        assertEquals("newer", service.changes(owner, 0).changes().getFirst().get("note"));
        long revision = (long) saved.get("revision");
        service.delete(owner, "b", revision);
        var tombstone = service.changes(owner, revision).changes().getFirst();
        assertEquals(true, tombstone.get("deleted"));
        assertFalse(tombstone.containsKey("note"));
        assertEquals(0, service.merge(owner, List.of(imported), false));
        assertEquals(1, service.merge(owner, List.of(imported), true));
        assertThrows(ResponseStatusException.class, () -> service.save(owner, saved));
    }

    @Test
    void validatesWholeBatchBeforeWriting() {
        var invalid = battle("b", 2);
        invalid.put("seen", List.of(1));
        assertEquals(400, assertThrows(ResponseStatusException.class,
                () -> service.merge(owner, List.of(battle("a", 7), invalid), false)).getStatusCode().value());
        assertTrue(service.changes(owner, 0).changes().isEmpty());
        assertThrows(ResponseStatusException.class, () -> service.merge(owner, Collections.nCopies(51, battle("x", 1)), false));
        var duplicate = battle("c", 0);
        duplicate.put("picks", List.of(0, 0, 1));
        assertThrows(ResponseStatusException.class, () -> service.save(owner, duplicate));
    }

    @Test
    void paginatesByServerRevisionAcrossImportBatches() {
        for (int offset : List.of(0, 50, 100)) {
            var batch = new ArrayList<Map<String, Object>>();
            for (int i = 0; i < 50; i++) batch.add(battle("a" + (offset + i), 4));
            assertEquals(50, service.merge(owner, batch, false));
        }
        var first = service.changes(owner, 0);
        assertTrue(first.more());
        assertEquals(100, first.changes().size());
        var next = service.changes(owner, (long) first.changes().getLast().get("revision"));
        assertEquals(50, next.changes().size());
        assertFalse(next.more());
    }
}
