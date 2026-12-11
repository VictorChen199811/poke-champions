package com.pokechampions.backend.plakoro;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pokechampions.backend.entity.PlakoroChipEntry;
import com.pokechampions.backend.repository.PlakoroChipEntryRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * PLAKORO 晶片構成（原本是 plakoro-battle/src/data/chips.json，改存資料庫）。
 *
 * <p>對外輸出和原本的 chips.json 同樣的形狀，PLAKORO 站和後台都不用改資料處理：
 * <pre>{ note, products: { 商品: {verified, photo, fixed, double, single | sameAs} },
 *   randomPacks: { 商品: { contents: { 寶可夢: {verified, single, double} } } } }</pre>
 * 寫入只會新增或更新，不會刪除任何一筆。
 */
@Service
public class PlakoroChipService {

    static final String NOTE = "各商品的晶片構成。官方沒有提供這份資料，是從官方商品照片人工抄錄的；verified 為 false 的尚未經人工確認。"
            + "探險盒組是盒內隨機一隻寶可夢，randomPacks 記錄的是抽到每一隻時附的晶片（沒有能量骰，所以沒有固定面）。"
            + "資料存在主站後端的資料庫，由後台「PLAKORO 晶片構成」頁維護。";

    static final Set<String> ENERGY = Set.of("grass", "fire", "water", "electric", "psychic", "fighting", "dark", "steel", "flying");
    static final Set<String> CONVEX = Set.of("grass", "fire", "water", "electric", "steel");
    static final Set<String> CONCAVE = Set.of("dark", "fighting", "psychic", "flying");

    private final PlakoroChipEntryRepository repository;
    private final ObjectMapper objectMapper;

    public PlakoroChipService(PlakoroChipEntryRepository repository, ObjectMapper objectMapper) {
        this.repository = repository;
        this.objectMapper = objectMapper;
    }

    /** 資料庫還沒有資料時回傳 empty（呼叫端改用網站打包的版本） */
    @Transactional(readOnly = true)
    public Optional<ObjectNode> document() {
        List<PlakoroChipEntry> rows = repository.findAllByOrderBySortOrderAscIdAsc();
        if (rows.isEmpty()) return Optional.empty();
        ObjectNode doc = objectMapper.createObjectNode();
        doc.put("note", NOTE);
        ObjectNode products = doc.putObject("products");
        ObjectNode packs = doc.putObject("randomPacks");
        for (PlakoroChipEntry row : rows) {
            ObjectNode entry = objectMapper.createObjectNode();
            entry.put("verified", row.isVerified());
            entry.setAll((ObjectNode) readData(row.getDataJson()));
            if (row.getPokemon().isEmpty()) {
                products.set(row.getProductId(), entry);
            } else {
                ObjectNode pack = packs.has(row.getProductId())
                        ? (ObjectNode) packs.get(row.getProductId())
                        : packs.putObject(row.getProductId());
                ObjectNode contents = pack.has("contents") ? (ObjectNode) pack.get("contents") : pack.putObject("contents");
                contents.set(row.getPokemon(), entry);
            }
        }
        doc.put("updatedAt", lastUpdated().map(Instant::toString).orElse(null));
        return Optional.of(doc);
    }

    /**
     * 給 controller 回傳用：轉成一般的 Map。
     * Spring Boot 4 的 HTTP 轉換器是 Jackson 3，直接回傳 Jackson 2 的 ObjectNode 會被當成一般物件序列化。
     */
    @SuppressWarnings("unchecked")
    @Transactional(readOnly = true)
    public Optional<Map<String, Object>> documentAsMap() {
        return document().map(doc -> objectMapper.convertValue(doc, LinkedHashMap.class));
    }

    /** 給 controller 用：請求本文以 Map 收（理由同上），轉成 Jackson 2 的樹再存 */
    @Transactional
    public SaveResult save(Map<String, Object> doc, Instant expectedUpdatedAt) {
        return save((JsonNode) objectMapper.valueToTree(doc), expectedUpdatedAt);
    }

    @Transactional(readOnly = true)
    public Optional<Instant> lastUpdated() {
        return repository.findAll().stream().map(PlakoroChipEntry::getUpdatedAt).filter(Objects::nonNull).max(Comparator.naturalOrder());
    }

    public record SaveResult(int added, int updated, int unchanged) {}

    public static class ConflictException extends RuntimeException {
        public ConflictException() { super("資料在你開啟後已被其他人修改，請重新整理再改。"); }
    }

    /**
     * 存入整份資料（新增或更新，不刪除）。expectedUpdatedAt 是後台讀取時的 updatedAt；
     * 資料庫已經比它新時拒絕寫入，避免蓋掉別人的修改。
     */
    @Transactional
    public SaveResult save(JsonNode doc, Instant expectedUpdatedAt) {
        List<String> problems = validate(doc);
        if (!problems.isEmpty()) throw new IllegalArgumentException(String.join("；", problems));
        Optional<Instant> current = lastUpdated();
        if (current.isPresent() && expectedUpdatedAt != null && current.get().isAfter(expectedUpdatedAt)) {
            throw new ConflictException();
        }
        if (current.isPresent() && expectedUpdatedAt == null) {
            throw new ConflictException();
        }

        Map<String, PlakoroChipEntry> existing = repository.findAll().stream()
                .collect(Collectors.toMap(r -> key(r.getProductId(), r.getPokemon()), Function.identity()));
        int order = 0, added = 0, updated = 0, unchanged = 0;
        List<PlakoroChipEntry> toSave = new ArrayList<>();
        for (Map.Entry<String, JsonNode> e : fields(doc.get("products"))) {
            int r = upsert(existing, toSave, e.getKey(), "", e.getValue(), order++);
            if (r == 1) added++; else if (r == 2) updated++; else unchanged++;
        }
        for (Map.Entry<String, JsonNode> pack : fields(doc.get("randomPacks"))) {
            for (Map.Entry<String, JsonNode> c : fields(pack.getValue().get("contents"))) {
                int r = upsert(existing, toSave, pack.getKey(), c.getKey(), c.getValue(), order++);
                if (r == 1) added++; else if (r == 2) updated++; else unchanged++;
            }
        }
        repository.saveAll(toSave);
        return new SaveResult(added, updated, unchanged);
    }

    /** 回傳 0 = 沒變、1 = 新增、2 = 更新 */
    private int upsert(Map<String, PlakoroChipEntry> existing, List<PlakoroChipEntry> toSave,
                       String productId, String pokemon, JsonNode entry, int order) {
        ObjectNode data = ((ObjectNode) entry).deepCopy();
        boolean verified = data.path("verified").asBoolean(false);
        data.remove("verified");
        String json = data.toString();
        PlakoroChipEntry row = existing.get(key(productId, pokemon));
        if (row == null) {
            row = new PlakoroChipEntry();
            row.setProductId(productId);
            row.setPokemon(pokemon);
            row.setVerified(verified);
            row.setDataJson(json);
            row.setSortOrder(order);
            toSave.add(row);
            return 1;
        }
        boolean same = row.isVerified() == verified && readData(row.getDataJson()).equals(data) && row.getSortOrder() == order;
        if (same) return 0;
        row.setVerified(verified);
        row.setDataJson(json);
        row.setSortOrder(order);
        toSave.add(row);
        return 2;
    }

    /** 和 plakoro-battle/vite.config.js 的 validChipData 同樣的規則，另外檢查固定面的凸凹面能量 */
    public static List<String> validate(JsonNode doc) {
        List<String> problems = new ArrayList<>();
        if (doc == null || !doc.path("products").isObject()) {
            problems.add("缺少 products");
            return problems;
        }
        JsonNode products = doc.get("products");
        for (Map.Entry<String, JsonNode> e : fields(products)) {
            String id = e.getKey();
            JsonNode p = e.getValue();
            if (!p.isObject() || !p.path("verified").isBoolean()) {
                problems.add(id + "：缺 verified");
                continue;
            }
            if (p.hasNonNull("sameAs")) {
                JsonNode same = p.get("sameAs");
                boolean ok = same.isArray() && same.size() > 0;
                for (JsonNode x : same) ok &= x.isTextual() && products.has(x.asText());
                if (!ok) problems.add(id + "：sameAs 指到不存在的商品");
                continue;
            }
            JsonNode fixed = p.path("fixed");
            if (!typeList(fixed.path("convex"), CONVEX) || !typeList(fixed.path("concave"), CONCAVE)) {
                problems.add(id + "：固定面的能量不符合凸凹面規則");
            }
            if (!chips(p)) problems.add(id + "：晶片格式不正確");
        }
        for (Map.Entry<String, JsonNode> pack : fields(doc.path("randomPacks"))) {
            for (Map.Entry<String, JsonNode> c : fields(pack.getValue().path("contents"))) {
                String key = pack.getKey() + ":" + c.getKey();
                if (!c.getValue().path("verified").isBoolean()) problems.add(key + "：缺 verified");
                else if (!chips(c.getValue())) problems.add(key + "：晶片格式不正確");
            }
        }
        return problems;
    }

    private static boolean chips(JsonNode entry) {
        if (!typeList(entry.path("single"), ENERGY)) return false;
        JsonNode dbl = entry.path("double");
        if (!dbl.isArray()) return false;
        for (JsonNode c : dbl) if (c.size() != 2 || !typeList(c, ENERGY)) return false;
        return true;
    }

    private static boolean typeList(JsonNode list, Set<String> allowed) {
        if (!list.isArray()) return false;
        for (JsonNode t : list) if (!t.isTextual() || !allowed.contains(t.asText())) return false;
        return true;
    }

    private static List<Map.Entry<String, JsonNode>> fields(JsonNode node) {
        List<Map.Entry<String, JsonNode>> out = new ArrayList<>();
        if (node != null && node.isObject()) node.fields().forEachRemaining(out::add);
        return out;
    }

    private static String key(String productId, String pokemon) {
        return productId + ":" + pokemon;
    }

    private JsonNode readData(String json) {
        try {
            return objectMapper.readTree(json);
        } catch (Exception e) {
            throw new IllegalStateException("plakoro_chip_entry 的 data_json 無法解析", e);
        }
    }
}
