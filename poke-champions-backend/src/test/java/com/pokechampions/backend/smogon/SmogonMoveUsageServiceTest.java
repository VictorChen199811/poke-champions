package com.pokechampions.backend.smogon;

import com.pokechampions.backend.battledata.BattleDataSpeciesMapper;
import com.pokechampions.backend.entity.Pokemon;
import org.junit.jupiter.api.Test;
import java.util.List;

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
                "double", "2026-11", "gen9championsvgc2026regmc", 1630, "u", new BattleDataSpeciesMapper());
        assertEquals(1234, snap.battles());
        assertEquals(100.0, snap.totalPokemonWeight(), 1e-9);
        assertEquals("fakeout", snap.moves().get(0).moveId());
        assertEquals(0.77, snap.moves().get(0).rate(), 1e-9);
        assertEquals(0.70, snap.moves().get(1).rate(), 1e-9);
        assertEquals(3, snap.moves().size());
    }

    @Test
    void combinesNaturesAndRanksByWeightWithinEachSinglesSpecies() throws Exception {
        String json = """
                {"data":{
                  "Garchomp":{"Spreads":{
                    "Jolly:2/32/0/0/0/32":25, "Adamant:2/32/0/0/0/32":20,
                    "Impish:32/0/32/0/2/0":35, "Jolly:0/32/0/0/0/32":10,
                    "Jolly:0/0/0/0/0/0":8, "Jolly:1/32/0/0/0/32":2,
                    "Bad:33/0/0/0/0/0":90, "Bad:32/32/0/0/0/3":80, "Bad:2/32":99,
                    "invalid":{}, "Bad:0/2/0/0/0/0":-1},
                    "Moves":{"earthquake":100},"Abilities":{"roughskin":100}},
                  "Indeedee-F":{"Spreads":{"Calm:32/0/0/2/32/0":3}},
                  "Charizard-Mega-X":{"Spreads":{"Jolly:2/32/0/0/0/32":1}}
                }}
                """;
        var mapper = new BattleDataSpeciesMapper();
        mapper.reload(List.of(new Pokemon(1, "0001-000", "Indeedee", "indeedee-female", false)));
        var snapshot = SmogonMoveUsageService.parseChaos(
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)),
                "single", "2026-11", "gen9championsbssregmc", 1630, "u", mapper);
        var summary = snapshot.singlesSpreads().get("garchomp");
        assertEquals(List.of(new SmogonSpreads.Nature("jolly", 45.0),
                new SmogonSpreads.Nature("impish", 35.0),
                new SmogonSpreads.Nature("adamant", 20.0)), summary.natures());
        var rows = summary.spreads();
        assertEquals(List.of(45.0, 35.0, 10.0), rows.stream().map(SmogonSpreads.Spread::percent).toList());
        assertEquals(32, rows.getFirst().statPoints().get("atk"));
        assertEquals(2, rows.get(1).statPoints().get("spd"));
        assertEquals(100.0, snapshot.singlesSpreads().get("indeedee-female").spreads().getFirst().percent());
        assertTrue(snapshot.singlesSpreads().containsKey("charizard-mega-x"));
        assertEquals(1.0, snapshot.moves().getFirst().rate());
    }

    @Test
    void natureUsageIncludesAllSpreadsEvenWhenNoPointsAreAllocated() throws Exception {
        String json = """
                {"data":{
                  "Pikachu":{"Spreads":{"Timid:0/0/0/0/0/0":2, "Timid:0/0/0/32/2/32":1,
                      "Modest:2/0/0/32/0/32":1}},
                  "Eevee":{"Spreads":{"Bold:0/0/0/0/0/0":1}},
                  "Ditto":{"Spreads":{"Hardy:0/0/0/0/0/0":0}}
                }}
                """;
        var bySpecies = SmogonMoveUsageService.parseChaos(
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)),
                "single", "2026-11", "gen9championsbssregmc", 1630, "u", new BattleDataSpeciesMapper())
                .singlesSpreads();
        assertEquals(List.of(new SmogonSpreads.Nature("timid", 75.0), new SmogonSpreads.Nature("modest", 25.0)),
                bySpecies.get("pikachu").natures());
        assertTrue(bySpecies.get("eevee").spreads().isEmpty());
        assertEquals(List.of(new SmogonSpreads.Nature("bold", 100.0)), bySpecies.get("eevee").natures());
        assertEquals(SmogonSpreads.Summary.EMPTY, bySpecies.get("ditto"));
    }
}
