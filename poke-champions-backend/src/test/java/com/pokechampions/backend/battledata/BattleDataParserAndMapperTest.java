package com.pokechampions.backend.battledata;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.Pokemon;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class BattleDataParserAndMapperTest {

    private final ObjectMapper om = new ObjectMapper();

    @Test
    void parsesRankingsAndResolvesCurrentSeasonLabel() throws Exception {
        var root = om.readTree("""
                {"generatedAt":"2026-12-04T03:35:23.553Z","season":"Current","format":"Doubles",
                 "seasons":["Current","M9","M8"],"total":3,
                 "rankings":[
                   {"position":2,"name":"Heatran","slug":"heatran","showdownId":"heatran"},
                   {"position":1,"name":"Rillaboom","slug":"rillaboom","showdownId":"rillaboom"},
                   {"position":3,"name":"Indeedee-F","slug":"indeedee-f","showdownId":"indeedeef"}]}
                """);
        var rankings = BattleDataParser.parseRankings(root);

        assertEquals("M9", rankings.seasonLabel());
        assertEquals("M8", rankings.previousSeason());
        assertEquals(Instant.parse("2026-12-04T03:35:23.553Z"), rankings.generatedAt());
        assertEquals(List.of("rillaboom", "heatran", "indeedee-f"),
                rankings.rows().stream().map(BattleDataParser.RankingRow::slug).toList());
    }

    @Test
    void parsesBattleRowsByCategoryInRankOrder() throws Exception {
        var root = om.readTree("""
                {"pokemon":"Rillaboom","format":"Doubles","season":"Current","rows":[
                  {"category":"move","rank":2,"name":"Fake Out","percentage":"98%","percentage_value":98},
                  {"category":"move","rank":1,"name":"Grassy Glide","percentage":"98.9%","percentage_value":98.9},
                  {"category":"held_item","rank":1,"name":"Assault Vest","percentage_value":78.7},
                  {"category":"ability","rank":1,"name":"Grassy Surge","percentage_value":100},
                  {"category":"teammate","rank":1,"name":"Heatran","percentage":"","percentage_value":null},
                  {"category":"stat_points","rank":1,"name":"","percentage_value":30.1}]}
                """);
        var usage = BattleDataParser.parseBattle(root);

        assertEquals("Grassy Glide", usage.moves().get(0).name());
        assertEquals(0.989, usage.moves().get(0).rate(), 1e-9);
        assertEquals(0.787, usage.items().get(0).rate(), 1e-9);
        assertEquals(1.0, usage.abilities().get(0).rate(), 1e-9);
        assertEquals(List.of("Heatran"), usage.teammateNames());
        assertTrue(usage.hasDistributions());
    }

    @Test
    void mapsShowdownStyleSlugsToApiNames() {
        var mapper = new BattleDataSpeciesMapper();
        mapper.reload(List.of(
                pokemon("indeedee-female"), pokemon("indeedee-male"),
                pokemon("greninja-battle-bond"), pokemon("maushold-family-of-three"),
                pokemon("tauros-paldea-aqua-breed"), pokemon("squawkabilly-yellow-plumage"),
                pokemon("pyroar-male"), pokemon("palafin-zero"), pokemon("palafin-hero"),
                pokemon("ninetales-alola"), pokemon("rillaboom"), pokemon("sirfetchd"),
                pokemon("tatsugiri-curly"), pokemon("tatsugiri-droopy"), pokemon("vivillon"),
                pokemon("squawkabilly-green-plumage")));

        assertEquals("rillaboom", mapper.map("rillaboom"));
        assertEquals("indeedee-female", mapper.map("indeedee-f"));
        assertEquals("indeedee-male", mapper.map("indeedee"));
        assertEquals("greninja-battle-bond", mapper.map("greninja-bond"));
        assertEquals("maushold-family-of-three", mapper.map("maushold-four"));
        assertEquals("tauros-paldea-aqua-breed", mapper.map("tauros-paldea-aqua"));
        assertEquals("squawkabilly-yellow-plumage", mapper.map("squawkabilly-yellow"));
        assertEquals("pyroar-male", mapper.map("pyroar"));
        assertEquals("palafin-hero", mapper.map("palafin"));
        assertEquals("ninetales-alola", mapper.map("ninetales-alola"));
        assertEquals("sirfetchd", mapper.map("sirfetch-d"));
        assertEquals("tatsugiri-curly", mapper.map("tatsugiri"));
        assertEquals("tatsugiri-droopy", mapper.map("tatsugiri-droopy"));
        assertEquals("squawkabilly-green-plumage", mapper.map("squawkabilly"));
        assertEquals("vivillon", mapper.map("vivillon-fancy"));
        assertNull(mapper.map("pikachu"));
    }

    private static Pokemon pokemon(String apiName) {
        return new Pokemon(1, "0001-000", apiName, apiName, false);
    }
}
