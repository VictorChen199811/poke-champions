package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.entity.OpggRankedSpecies;
import com.pokechampions.backend.opgg.OpggUsageEntry;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.OpggRankedSnapshotRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;

class RankedWeeklyChangesServiceTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final RankedWeeklyChangesService service = new RankedWeeklyChangesService(
            mock(OpggRankedSnapshotRepository.class), mock(PokemonRepository.class),
            mock(MoveRepository.class), mock(HeldItemRepository.class), mapper);

    @Test
    @SuppressWarnings("unchecked")
    void diffListsMoveAndItemChangesAboveThreshold() throws Exception {
        OpggRankedSnapshot base = snap("2026-12-07T05:40:00Z");
        add(base, "kingambit", 14,
                List.of(e("Sucker Punch", 0.52), e("Protect", 0.80), e("Swords Dance", 0.30)),
                List.of(e("Black Glasses", 0.276), e("Life Orb", 0.20)));
        OpggRankedSnapshot now = snap("2026-12-14T05:40:00Z");
        add(now, "kingambit", 16,
                List.of(e("Sucker Punch", 0.455), e("Protect", 0.82), e("Low Kick", 0.07)),
                List.of(e("Black Glasses", 0.25), e("Life Orb", 0.296)));

        Move sucker = new Move();
        sucker.setName("sucker-punch");
        sucker.setDisplayName("Sucker Punch");
        sucker.setChineseName("突襲");
        sucker.setJapaneseName("ふいうち");
        HeldItem orb = new HeldItem();
        orb.setName("life-orb");
        orb.setDisplayName("Life Orb");
        orb.setChineseName("生命寶珠");
        orb.setJapaneseName("いのちのたま");

        Map<String, Object> body = service.diff(now, base,
                RankedWeeklyChangesService.Options.sanitize(7, 30, 5d, 6),
                new RankedWeeklyChangesService.Names(List.of(), List.of(sucker), List.of(orb)));

        Map<String, Object> moves = (Map<String, Object>) body.get("moves");
        List<Map<String, Object>> up = (List<Map<String, Object>>) moves.get("up");
        List<Map<String, Object>> down = (List<Map<String, Object>>) moves.get("down");
        // Low Kick 新出現（基準不在榜上），Swords Dance 掉出榜外，Protect 只 +2 不列
        assertEquals(List.of("Low Kick"), up.stream().map(c -> ((Map<?, ?>) c.get("move")).get("en")).toList());
        assertNull(up.get(0).get("before"));
        assertEquals(List.of("Swords Dance", "Sucker Punch"),
                down.stream().map(c -> ((Map<?, ?>) c.get("move")).get("en")).toList());
        assertEquals(-6.5, down.get(1).get("delta"));
        assertEquals("ふいうち", ((Map<?, ?>) down.get(1).get("move")).get("ja"));

        List<Map<String, Object>> top = (List<Map<String, Object>>) body.get("topItemChanges");
        assertEquals(1, top.size());
        assertEquals("生命寶珠", ((Map<?, ?>) top.get(0).get("after")).get("zh"));
        assertEquals(29.6, top.get(0).get("afterRate"));
        assertEquals(14, ((Map<?, ?>) top.get(0).get("species")).get("baseRank"));
    }

    private static OpggRankedSnapshot snap(String at) {
        OpggRankedSnapshot s = new OpggRankedSnapshot();
        s.setBattleMode("double");
        s.setSource(BattleDataSyncService.SOURCE);
        s.setSeason("M9");
        s.setComputedAt(Instant.parse(at));
        return s;
    }

    private void add(OpggRankedSnapshot s, String id, int rank, List<OpggUsageEntry> moves,
                     List<OpggUsageEntry> items) throws Exception {
        OpggRankedSpecies row = new OpggRankedSpecies();
        row.setSnapshot(s);
        row.setSpeciesId(id);
        row.setSourceKey(id);
        row.setRank(rank);
        row.setMovesJson(mapper.writeValueAsString(moves));
        row.setItemsJson(mapper.writeValueAsString(items));
        s.getSpecies().add(row);
    }

    private static OpggUsageEntry e(String name, double rate) {
        return new OpggUsageEntry(name, rate);
    }
}
