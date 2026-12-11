package com.pokechampions.backend.plakoro;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pokechampions.backend.entity.PlakoroChipEntry;
import com.pokechampions.backend.repository.PlakoroChipEntryRepository;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.lang.reflect.Field;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;

class PlakoroChipServiceTest {

    private final ObjectMapper mapper = new ObjectMapper();

    /** 目前 PLAKORO 站打包的資料：第一次存進資料庫的就是這份 */
    private JsonNode bundled() throws Exception {
        return mapper.readTree(new File("../plakoro-battle/src/data/chips.json"));
    }

    /** 用 List 假裝資料庫，存入時補上 id 與 updatedAt */
    private PlakoroChipService serviceWithMemoryRepo(List<PlakoroChipEntry> rows) {
        PlakoroChipEntryRepository repo = mock(PlakoroChipEntryRepository.class);
        when(repo.findAll()).thenAnswer(i -> new ArrayList<>(rows));
        when(repo.findAllByOrderBySortOrderAscIdAsc()).thenAnswer(i -> rows.stream()
                .sorted(Comparator.comparingInt(PlakoroChipEntry::getSortOrder)).toList());
        when(repo.saveAll(anyList())).thenAnswer(i -> {
            List<PlakoroChipEntry> saved = i.getArgument(0);
            for (PlakoroChipEntry r : saved) {
                set(r, "updatedAt", Instant.now());
                if (!rows.contains(r)) rows.add(r);
            }
            return saved;
        });
        return new PlakoroChipService(repo, mapper);
    }

    private static void set(Object target, String name, Object value) throws Exception {
        Field f = target.getClass().getDeclaredField(name);
        f.setAccessible(true);
        f.set(target, value);
    }

    @Test
    void bundledDataIsValid() throws Exception {
        assertEquals(List.of(), PlakoroChipService.validate(bundled()));
    }

    @Test
    void savedDataComesBackInTheSameShape() throws Exception {
        List<PlakoroChipEntry> rows = new ArrayList<>();
        PlakoroChipService service = serviceWithMemoryRepo(rows);
        assertTrue(service.document().isEmpty());

        JsonNode original = bundled();
        PlakoroChipService.SaveResult r = service.save(original, null);
        assertEquals(rows.size(), r.added());

        ObjectNode doc = service.document().orElseThrow();
        assertEquals(original.get("products"), doc.get("products"));
        assertEquals(original.get("randomPacks"), doc.get("randomPacks"));
        // 商品順序也和原本一樣
        assertEquals(mapper.writeValueAsString(original.get("products")), mapper.writeValueAsString(doc.get("products")));
    }

    @Test
    void secondSaveOnlyUpdatesChangedEntriesAndChecksForConflicts() throws Exception {
        List<PlakoroChipEntry> rows = new ArrayList<>();
        PlakoroChipService service = serviceWithMemoryRepo(rows);
        service.save(bundled(), null);
        Instant seen = service.lastUpdated().orElseThrow();

        ObjectNode edited = service.document().orElseThrow();
        ((ObjectNode) edited.get("products").get("st01")).put("verified", false);
        ObjectNode pokemon = ((ObjectNode) edited.get("randomPacks")).putObject("eb02").putObject("contents").putObject("rayquaza");
        pokemon.put("verified", false);
        pokemon.putArray("single").add("dark").add("flying");
        ArrayNode dbl = pokemon.putArray("double");
        dbl.addArray().add("dark").add("dark");
        dbl.addArray().add("flying").add("flying");

        // 沒帶讀取時間：可能會蓋掉別人的修改
        assertThrows(PlakoroChipService.ConflictException.class, () -> service.save(edited, null));
        // 讀取之後資料庫又被改過
        assertThrows(PlakoroChipService.ConflictException.class, () -> service.save(edited, seen.minusSeconds(60)));

        PlakoroChipService.SaveResult r = service.save(edited, seen);
        assertEquals(1, r.added());
        assertEquals(1, r.updated());
        assertFalse(service.document().orElseThrow().get("products").get("st01").get("verified").asBoolean());
        assertEquals("dark", service.document().orElseThrow().at("/randomPacks/eb02/contents/rayquaza/single/0").asText());
    }

    @Test
    void rejectsBadEnergyAndUnfilledCells() throws Exception {
        ObjectNode doc = (ObjectNode) bundled();
        ((ArrayNode) doc.get("products").get("st01").get("fixed").get("convex")).set(0, mapper.getNodeFactory().textNode("dark"));
        ((ArrayNode) doc.get("products").get("st02").get("single")).set(0, mapper.getNodeFactory().nullNode());
        List<String> problems = PlakoroChipService.validate(doc);
        assertEquals(2, problems.size(), problems.toString());
        assertTrue(problems.get(0).startsWith("st01"));
        assertTrue(problems.get(1).startsWith("st02"));
    }
}
