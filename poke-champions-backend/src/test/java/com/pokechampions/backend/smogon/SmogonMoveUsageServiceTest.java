package com.pokechampions.backend.smogon;

import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;

class SmogonMoveUsageServiceTest {

    private static final String CHAOS_INDEX = """
            <a href="gen9championsbssregmb-1630.json">x</a>
            <a href="gen9championsbssregmc-0.json">x</a>
            <a href="gen9championsbssregmc-1630.json">x</a>
            <a href="gen9championsvgc2026regmb-1630.json">x</a>
            <a href="gen9championsvgc2026regmc-1630.json">x</a>
            <a href="gen9championsvgc2026regmc-1760.json">x</a>
            <a href="gen9championsvgc2026regmcbo3-1630.json">x</a>
            <a href="gen9championsou-1630.json">x</a>
            """;

    @Test
    void picksNewestRegulationAtRatingAndSkipsBo3() {
        assertEquals("gen9championsvgc2026regmc-1630.json",
                SmogonMoveUsageService.pickFile(CHAOS_INDEX, "double", 1630));
        assertEquals("gen9championsbssregmc-1630.json",
                SmogonMoveUsageService.pickFile(CHAOS_INDEX, "single", 1630));
        assertEquals("gen9championsvgc2026regmc-1760.json",
                SmogonMoveUsageService.pickFile(CHAOS_INDEX, "double", 1760));
        assertNull(SmogonMoveUsageService.pickFile(CHAOS_INDEX, "double", 1500));
    }

    @Test
    void aggregatesMovesAcrossSpecies() throws Exception {
        String json = """
                {"info": {"metagame": "gen9championsvgc2026regmc", "cutoff": 1630, "number of battles": 1234},
                 "data": {
                   "Incineroar": {"Raw count": 10, "Abilities": {"intimidate": 60.0},
                      "Items": {"sitrusberry": 60.0},
                      "Moves": {"fakeout": 57.0, "protect": 30.0, "": 3.0},
                      "Teammates": {"Rillaboom": 1.0}, "Viability Ceiling": [1, 2, 3, 4]},
                   "Rillaboom": {"Abilities": {"grassysurge": 30.0, "overgrow": 10.0},
                      "Moves": {"fakeout": 20.0, "protect": 40.0, "grassyglide": 39.0}}
                 }}
                """;
        var snap = SmogonMoveUsageService.parseChaos(
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)),
                "double", "2026-11", "gen9championsvgc2026regmc", 1630, "u");
        assertEquals(1234, snap.battles());
        assertEquals(100.0, snap.totalPokemonWeight(), 1e-9);
        assertEquals("fakeout", snap.moves().get(0).moveId());
        assertEquals(0.77, snap.moves().get(0).rate(), 1e-9);
        assertEquals(0.70, snap.moves().get(1).rate(), 1e-9);
        assertEquals(3, snap.moves().size());
    }
}
