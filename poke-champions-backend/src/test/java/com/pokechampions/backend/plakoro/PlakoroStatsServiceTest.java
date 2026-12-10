package com.pokechampions.backend.plakoro;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

class PlakoroStatsServiceTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    /** 台灣時間已經是 2027-01-01，UTC 還在 2026-12 */
    private static final Instant NOW = Instant.parse("2026-12-31T17:00:00Z");
    private final PlakoroStatsService service = new PlakoroStatsService(null, MAPPER);

    @SuppressWarnings("unchecked")
    private static Map<String, Object> part(Map<String, Object> stats, String key) {
        return (Map<String, Object>) stats.get(key);
    }

    private static JsonNode json(String s) throws Exception {
        return MAPPER.readTree(s.replace('\'', '"').replace("`", "\\\""));
    }

    @Test
    void countsPlayersAndCurrentSeasonLadder() throws Exception {
        JsonNode users = json("""
                {
                 'secret-a': {'dice': '[`d1`]', 'builds': '[]', 'rank': '{`season`:`2027-01`,`tier`:`poke`,`sub`:2,`wins`:4,`losses`:1}'},
                 'secret-b': {'record': '[{`id`:`x`}]', 'rank': '{`season`:`2026-12`,`tier`:`great`,`sub`:3,`wins`:9,`losses`:9}'},
                 'secret-c': {'rank': '{`season`:`2027-01`,`tier`:`poke`,`sub`:3,`wins`:0,`losses`:0,`pending`:`t1`}'},
                 'secret-d': {'builds': 'broken{', 'rank': 'broken{'}
                }""");
        Map<String, Object> stats = service.summarize(users, json("null"), NOW);

        assertEquals(Map.of("total", 4, "withDice", 1, "withBuilds", 0, "withRecords", 1), part(stats, "players"));
        Map<String, Object> ladder = part(stats, "ladder");
        assertEquals("2027-01", ladder.get("season"));
        assertEquals(3, ladder.get("everStarted"));
        assertEquals(1, ladder.get("seasonPlayers"));
        assertEquals(5, ladder.get("seasonMatches"));
        assertEquals(4, ladder.get("seasonWins"));
        assertEquals(Map.of("poke", 1, "great", 0, "ultra", 0, "master", 0, "champion", 0), ladder.get("tiers"));
        assertFalse(MAPPER.writeValueAsString(stats).contains("secret"));
    }

    @Test
    void ignoresExpiredRooms() throws Exception {
        long now = NOW.toEpochMilli();
        JsonNode rooms = json("{'AAAAAA': {'updatedAt': " + (now - 1000) + ", 'pub': '{`status`:`playing`}'},"
                + "'BBBBBB': {'updatedAt': " + (now - PlakoroStatsService.ROOM_TTL_MS) + ", 'pub': '{`status`:`waiting`}'}}");
        Map<String, Object> stats = service.summarize(json("null"), rooms, NOW);

        assertEquals(0, part(stats, "players").get("total"));
        assertEquals(Map.of("active", 1, "byStatus", Map.of("playing", 1)), part(stats, "rooms"));
    }
}
