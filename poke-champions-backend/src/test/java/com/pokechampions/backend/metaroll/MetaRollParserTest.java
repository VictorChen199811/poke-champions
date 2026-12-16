package com.pokechampions.backend.metaroll;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MetaRollParserTest {

    private final ObjectMapper om = new ObjectMapper();

    @Test
    void parsesAllJsonEntriesWithMatchupsNaturesAndSpreads() throws Exception {
        var root = om.readTree("""
                {"version":1,"format":"doubles","season":"M-9","capturedAt":"2026-12-16T11:46:12.000Z","count":2,
                 "entries":[
                  {"id":"incineroar","name":"Incineroar","rank":10,"previousRank":9,
                   "natures":[{"name":"Careful","percent":36},{"name":"Adamant","percent":22.3}],
                   "spreads":[
                     {"statPoints":{"hp":32,"atk":0,"def":14,"spa":0,"spd":20,"spe":0},"percent":11.5},
                     {"statPoints":{"hp":30,"atk":0,"def":20,"spa":0,"spd":14,"spe":2},"percent":2.3},
                     {"statPoints":{"hp":2,"atk":32,"def":0,"spa":0,"spd":0,"spe":32},"percent":1.0}],
                   "teammates":[{"name":"Rillaboom","percent":null}],
                   "matchups":{"beats":["Rillaboom","Indeedee-F"],"beatsGames":[26728,10712],
                     "beatsWith":[{"name":"Flare Blitz","percent":62.4}],
                     "losesTo":["Sneasler","Mr. Rime"],"losesToGames":[28218,null],
                     "beatenBy":[{"name":"Close Combat","percent":13.6}]}},
                  {"id":"new-one","name":"New-One","rank":288,"previousRank":null,
                   "natures":[],"spreads":[],"matchups":{}}
                 ]}
                """);

        var snap = MetaRollParser.parseAll(root, 2);

        assertEquals("M-9", snap.season());
        assertEquals("doubles", snap.format());
        assertEquals(Instant.parse("2026-12-16T11:46:12Z"), snap.capturedAt());
        assertEquals(2, snap.entries().size());

        var inc = snap.entries().get(0);
        assertEquals(10, inc.rank());
        assertEquals(9, inc.previousRank());
        assertEquals("Careful", inc.natures().get(0).name());
        assertEquals(2, inc.spreads().size(), "spreads 依 maxSpreads 截斷");
        assertEquals(32, inc.spreads().get(0).statPoints().get("hp"));
        assertEquals(List.of("hp", "atk", "def", "spa", "spd", "spe"),
                List.copyOf(inc.spreads().get(0).statPoints().keySet()));
        assertEquals(new MetaRollParser.Opponent("Indeedee-F", 10712), inc.matchups().beats().get(1));
        assertEquals(new MetaRollParser.Opponent("Mr. Rime", null), inc.matchups().losesTo().get(1));
        assertEquals(62.4, inc.matchups().beatsWith().get(0).percent());
        assertEquals("Close Combat", inc.matchups().beatenBy().get(0).name());

        var fresh = snap.entries().get(1);
        assertNull(fresh.previousRank());
        assertTrue(fresh.matchups().isEmpty());
    }

    @Test
    void idFromNameFollowsMetaRollRule() {
        assertEquals("kingambit", MetaRollParser.idFromName("Kingambit"));
        assertEquals("tauros-paldea-aqua", MetaRollParser.idFromName("Tauros-Paldea-Aqua"));
        assertEquals("mr-rime", MetaRollParser.idFromName("Mr. Rime"));
        assertEquals("indeedee-f", MetaRollParser.idFromName("Indeedee-F"));
        assertEquals("sirfetchd", MetaRollParser.idFromName("Sirfetch’d"));
    }
}
