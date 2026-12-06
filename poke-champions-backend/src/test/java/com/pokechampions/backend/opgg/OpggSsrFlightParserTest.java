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
    void parseLeaderboardCutoffs_readsCutoffsTopScoreAndTime() throws Exception {
        String payload = """
                "i18n":{"season":"賽季"},"seasonRankings":{"m-8":{"createdAt":"2026-12-02T07:07:00.000Z","currentPage":1,"pageSize":100,"totalCount":1000,"trainers":[
                {"position":1,"rank":null,"score":2365008,"languageCode":"ENG","nickname":"Paul","wins":"$undefined","team":"$undefined"},
                {"position":2,"rank":null,"score":2300000,"nickname":"B"}]}},
                "cutoffScores":{"m-8":{"top300":2174117,"top1000":2013189}},"unavailableSeason":"m-9",
                "query":{"format":"double","page":1,"trainerName":"$undefined"}
                """;
        OpggLeaderboardCutoffs c = parser.parseLeaderboardCutoffs(flightHtml(payload), OpggBattleMode.DOUBLE);
        assertEquals(OpggBattleMode.DOUBLE, c.battleMode());
        assertEquals("m-8", c.season());
        assertEquals(2365008L, c.topScore());
        assertEquals(2174117L, c.top300Score());
        assertEquals(2013189L, c.top1000Score());
        assertEquals(1000, c.rankedCount());
        assertEquals(java.time.Instant.parse("2026-12-02T07:07:00Z"), c.sourceUpdatedAt());
    }

    @Test
    void parseLeaderboardCutoffs_wrongModeOrMissingCutoffs_failsClosed() throws Exception {
        String wrongMode = """
                "cutoffScores":{"m-8":{"top300":1,"top1000":1}},"query":{"format":"single"}
                """;
        assertThrows(IllegalArgumentException.class,
                () -> parser.parseLeaderboardCutoffs(flightHtml(wrongMode), OpggBattleMode.DOUBLE));
        String noCutoffs = """
                "seasonRankings":{"m-9":{"trainers":[]}},"query":{"format":"double"}
                """;
        assertThrows(IllegalArgumentException.class,
                () -> parser.parseLeaderboardCutoffs(flightHtml(noCutoffs), OpggBattleMode.DOUBLE));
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
