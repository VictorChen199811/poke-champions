package com.pokechampions.backend.opgg;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class OpggSsrFlightParserTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final OpggSsrFlightParser parser = new OpggSsrFlightParser(mapper);

    @Test
    void parseTier_singleMode_readsRankAndRankChange() throws Exception {
        String payload = """
                prefix"seasons":[{"id":"m-6","label":"M-6","comparisonLabel":"M-5","formats":[{"id":"single","title":"Single Battle","createdAt":"2026-09-20 12:30","rankings":[
                {"rank":1,"key":"salamence","name":"Salamence","pokemon":{"id":373,"key":"salamence","name":"Salamence","isNew":true,"base_key":"$undefined"}},
                {"rank":2,"key":"garchomp","name":"Garchomp","rankChange":-1,"pokemon":{"id":445,"key":"garchomp","isNew":"$undefined"}}
                ]}]}]suffix
                """;
        OpggTierPage page = parser.parseTier(flightHtml(payload), OpggBattleMode.SINGLE);
        assertEquals(OpggBattleMode.SINGLE, page.battleMode());
        assertEquals("m-6", page.season());
        assertEquals("M-5", page.comparisonSeason());
        assertEquals(2, page.rankedCount());
        OpggRankingRow first = page.rankings().get(0);
        assertEquals(1, first.rank());
        assertEquals("salamence", first.sourceKey());
        assertTrue(first.isNew());
        assertEquals(1.0, first.rankScore(), 1e-9);
        OpggRankingRow second = page.rankings().get(1);
        assertEquals(-1, second.rankChange());
        assertEquals(0.5, second.rankScore(), 1e-9);
    }

    @Test
    void parseTier_wrongMode_failsClosed() throws Exception {
        String payload = """
                "seasons":[{"id":"m-6","formats":[{"id":"single","createdAt":"2026-09-20 12:30","rankings":[
                {"rank":1,"key":"salamence","name":"Salamence","pokemon":{"key":"salamence"}}
                ]}]}]
                """;
        assertThrows(IllegalArgumentException.class,
                () -> parser.parseTier(flightHtml(payload), OpggBattleMode.DOUBLE));
    }

    @Test
    void parsePokedex_containsBothModesAndLookupIds() throws Exception {
        String payload = """
                "lookupData":{"moves":[{"id":492,"key":"foul-play","name":"Foul Play"}],"items":[{"id":234,"key":"leftovers","name":"Leftovers"}],"abilities":[{"id":39,"key":"inner-focus","name":"Inner Focus"}]},
                "singleDetail":{"pokemon":{"id":197,"form":0,"key":"umbreon"},"team":{"ttog":[{"id":445,"key":"garchomp"}]},"moves":[{"id":492,"usagePercent":95.5}],"items":[{"id":234,"usagePercent":86.6}],"abilities":[{"id":39,"usagePercent":66.8}],"mega":null},
                "doubleDetail":{"pokemon":{"id":197,"form":0,"key":"umbreon"},"team":{"ttog":[{"id":812,"key":"rillaboom"}]},"moves":[{"id":492,"usagePercent":80.0}],"items":[{"id":234,"usagePercent":58.5}],"abilities":[{"id":39,"usagePercent":86.2}]}
                """;
        OpggPokedexPage page = parser.parsePokedex(flightHtml(payload), "umbreon");
        assertEquals("umbreon", page.sourceKey());
        OpggSpeciesDetail single = page.detailsByMode().get(OpggBattleMode.SINGLE);
        assertEquals("foul-play", single.moves().get(0).name());
        assertEquals(0.955, single.moves().get(0).rate(), 1e-9);
        assertEquals("leftovers", single.items().get(0).name());
        assertEquals("inner-focus", single.abilities().get(0).name());
        assertEquals("garchomp", single.teammates().get(0).name());
        assertNull(single.teammates().get(0).rate());
        OpggSpeciesDetail dbl = page.detailsByMode().get(OpggBattleMode.DOUBLE);
        assertEquals(0.80, dbl.moves().get(0).rate(), 1e-9);
        assertEquals("rillaboom", dbl.teammates().get(0).name());
    }

    @Test
    void extractBalanced_handlesEscapedQuotes() {
        String json = "{\"name\":\"Aegislash (Shield Forme)\",\"note\":\"say \\\"hi\\\"\"}";
        String extracted = OpggSsrFlightParser.extractBalanced("xx" + json + "yy", 2);
        assertEquals(json, extracted);
    }

    @Test
    void missingFlightPayload_failsClosed() {
        assertThrows(IllegalArgumentException.class,
                () -> parser.parseTier("<html>no payload</html>", OpggBattleMode.SINGLE));
    }

    private String flightHtml(String payload) throws Exception {
        String escaped = mapper.writeValueAsString(payload);
        return "<html><script>self.__next_f.push([1," + escaped + "])</script></html>";
    }
}
