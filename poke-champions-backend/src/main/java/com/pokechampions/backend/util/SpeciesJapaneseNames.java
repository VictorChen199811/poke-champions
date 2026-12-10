package com.pokechampions.backend.util;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * 全國圖鑑編號 → 日文寶可夢名（{@code data/species-ja-names.json}，來源 PokeAPI 語言 11）。
 *
 * <p>官方名冊爬蟲只帶英文／中文名，新加入的寶可夢原本要等人手動跑
 * {@code /sync-pokemon-japanese-names} 才有日文名，漏跑時日文頁就退回顯示中文。
 * 改用這份隨程式部署的對照表補上，不必連外。
 */
public final class SpeciesJapaneseNames {

    static final String RESOURCE = "data/species-ja-names.json";
    private static volatile Map<Integer, String> cache;

    private SpeciesJapaneseNames() {}

    /** 依圖鑑編號查日文名；查無時回傳 null。 */
    public static String forDex(int dex) {
        return all().get(dex);
    }

    public static Map<Integer, String> all() {
        Map<Integer, String> m = cache;
        if (m == null) {
            m = load();
            cache = m;
        }
        return m;
    }

    private static Map<Integer, String> load() {
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            JsonNode species = new ObjectMapper().readTree(in).path("species");
            Map<Integer, String> m = new HashMap<>();
            species.fields().forEachRemaining(e -> m.put(Integer.parseInt(e.getKey()), e.getValue().asText()));
            return Collections.unmodifiableMap(m);
        } catch (IOException e) {
            throw new UncheckedIOException("無法讀取 " + RESOURCE, e);
        }
    }
}
