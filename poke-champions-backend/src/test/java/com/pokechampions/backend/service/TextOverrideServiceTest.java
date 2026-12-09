package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.Iterator;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class TextOverrideServiceTest {

    private final TextOverrideService service = new TextOverrideService(null, null, new ObjectMapper());

    @Test
    void everyAbilityOverrideHasAllThreeDescriptions() {
        JsonNode abilities = service.load().path("abilities");
        assertTrue(abilities.size() >= 200, "expected the full ability list");
        for (Iterator<Map.Entry<String, JsonNode>> it = abilities.fields(); it.hasNext(); ) {
            Map.Entry<String, JsonNode> e = it.next();
            for (String f : new String[]{"description", "chineseDescription", "japaneseDescription"}) {
                JsonNode n = e.getValue().get(f);
                assertNotNull(n, e.getKey() + " missing " + f);
                assertFalse(n.asText().isBlank(), e.getKey() + " blank " + f);
                assertTrue(n.asText().length() <= 1000, e.getKey() + " too long " + f);
            }
        }
    }

    @Test
    void coversAbilitiesPreviouslyMissedInChampionsRoster() {
        JsonNode abilities = service.load().path("abilities");
        for (String key : new String[]{"grassy-surge", "psychic-surge", "emergency-exit", "grass-pelt",
                "guard-dog", "libero", "liquid-ooze", "punk-rock", "rattled", "run-away", "seed-sower",
                "stakeout", "steely-spirit", "thermal-exchange"}) {
            JsonNode v = abilities.get(key);
            assertNotNull(v, key);
            assertFalse(v.path("chineseName").asText().isBlank(), key + " chineseName");
            assertFalse(v.path("japaneseName").asText().isBlank(), key + " japaneseName");
        }
    }

    @Test
    void moveOverridesFillEnglishDescription() {
        JsonNode moves = service.load().path("moves");
        assertTrue(moves.size() > 0);
        moves.fields().forEachRemaining(e ->
                assertFalse(MoveSyncService.isPlaceholder(e.getValue().path("description").asText()), e.getKey()));
    }

    @Test
    void placeholderDetection() {
        assertTrue(MoveSyncService.isPlaceholder("—"));
        assertTrue(MoveSyncService.isPlaceholder(" - "));
        assertTrue(MoveSyncService.isPlaceholder("無"));
        assertFalse(MoveSyncService.isPlaceholder("No additional effect."));
    }
}
