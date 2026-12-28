package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.util.LimitlessSpeciesSlug;
import com.pokechampions.backend.util.RosterSlugUtils;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 將 Limitless 隊伍 JSON 中的招式／道具／物種 id 正規化為與本站資料庫一致的 slug，寫入 {@code decklist_json} 前呼叫。
 */
@Service
public class DecklistCanonicalizationService {

    private static final Logger log = LoggerFactory.getLogger(DecklistCanonicalizationService.class);

    /**
     * Limitless 使用的簡化 ID → 本站資料庫 canonical slug 的靜態對應表。
     * 涵蓋「Limitless 省略形態後綴」的情況（如 aegislash → aegislash-shield）。
     */
    private static final Map<String, String> LIMITLESS_STATIC_ALIASES = Map.ofEntries(
        // 形態預設為 Shield，Limitless 只用基礎名稱
        Map.entry("aegislash",              "aegislash-shield"),
        // Maushold：Limitless 不區分家族大小
        Map.entry("maushold",               "maushold-family-of-four"),
        // Mimikyu：Limitless 不標注 Disguised
        Map.entry("mimikyu",                "mimikyu-disguised"),
        // Morpeko：Limitless 不標注 Full Belly
        Map.entry("morpeko",                "morpeko-full-belly"),
        // Palafin：Limitless 不標注 Zero form
        Map.entry("palafin",                "palafin-zero"),
        // Paldean Tauros：Limitless 省略 -breed 後綴
        Map.entry("tauros-paldea-aqua",     "tauros-paldea-aqua-breed"),
        Map.entry("tauros-paldea-blaze",    "tauros-paldea-blaze-breed"),
        Map.entry("tauros-paldea-combat",   "tauros-paldea-combat-breed"),
        // Indeedee：Limitless 可能省略性別後綴
        Map.entry("indeedee",               "indeedee-male"),
        // Meowstic：Limitless 可能省略性別後綴
        Map.entry("meowstic",               "meowstic-male")
    );

    private final MoveRepository moveRepository;
    private final HeldItemRepository heldItemRepository;
    private final PokemonRepository pokemonRepository;

    /** decklist 成員中，保存 held_items 查不到的道具原名的欄位 */
    static final String UNKNOWN_ITEM_KEY = "unknownItem";

    private Map<String, String> moveAliasToCanonical = Map.of();
    private Map<String, String> itemAliasToCanonical = Map.of();
    private Map<String, String> speciesAliasToCanonical = Map.of();

    /** 圖鑑內合法 slug；無法對應者寫入 decklist 前捨棄 */
    private Set<String> knownMoveNames = Set.of();
    private Set<String> knownItemNames = Set.of();
    private Set<String> knownSpeciesIds = Set.of();

    /** 已記錄過的未知道具，避免同一次同步對同一個道具重複寫 log；重建別名表時清空 */
    private final Set<String> reportedUnknownItems = ConcurrentHashMap.newKeySet();

    public DecklistCanonicalizationService(
            MoveRepository moveRepository,
            HeldItemRepository heldItemRepository,
            PokemonRepository pokemonRepository) {
        this.moveRepository = moveRepository;
        this.heldItemRepository = heldItemRepository;
        this.pokemonRepository = pokemonRepository;
    }

    @PostConstruct
    void init() {
        reloadAliasMaps();
    }

    /**
     * 從資料庫重建招式／道具／物種別名表。啟動時與每次 Limitless 賽事同步開始前呼叫，確保與最新圖鑑一致。
     */
    public void reloadAliasMaps() {
        reportedUnknownItems.clear();
        rebuildMoveAliases();
        rebuildItemAliases();
        rebuildSpeciesAliases();
        log.info(
                "Decklist 別名表: moveAliases={} itemAliases={} speciesAliases={} knownMoves={} knownItems={} knownSpecies={}",
                moveAliasToCanonical.size(),
                itemAliasToCanonical.size(),
                speciesAliasToCanonical.size(),
                knownMoveNames.size(),
                knownItemNames.size(),
                knownSpeciesIds.size());
    }

    private void rebuildMoveAliases() {
        Map<String, String> m = new HashMap<>();
        Set<String> names = new HashSet<>();
        for (Move mv : moveRepository.findAll()) {
            String canon = mv.getName();
            names.add(canon);
            putAlias(m, canon, canon);
            putAlias(m, mv.getDisplayName(), canon);
        }
        knownMoveNames = Set.copyOf(names);
        moveAliasToCanonical = Map.copyOf(m);
    }

    private void rebuildItemAliases() {
        Map<String, String> m = new HashMap<>();
        Set<String> names = new HashSet<>();
        for (HeldItem it : heldItemRepository.findAll()) {
            String canon = it.getName();
            names.add(canon);
            putAlias(m, canon, canon);
            putAlias(m, it.getDisplayName(), canon);
        }
        knownItemNames = Set.copyOf(names);
        itemAliasToCanonical = Map.copyOf(m);
    }

    private void rebuildSpeciesAliases() {
        Map<String, String> m = new HashMap<>();
        Set<String> ids = new HashSet<>();
        for (Pokemon p : pokemonRepository.findAll()) {
            String canon = LimitlessSpeciesSlug.fromPokemon(p);
            if (canon == null || canon.isBlank()) {
                continue;
            }
            ids.add(canon);
            putAlias(m, canon, canon);
            putAlias(m, p.getApiName().toLowerCase().replace("_", "-"), canon);

            // 性別變體：Limitless 可能省略 -male/-female，優先將無後綴的 slug 對應到雄性型態
            // 例如 basculegion → basculegion-male、indeedee → indeedee-male
            if (canon.endsWith("-male")) {
                String genderlessSlug = canon.substring(0, canon.length() - 5); // 去掉 "-male"
                putAlias(m, genderlessSlug, canon);
                putAlias(m, genderlessSlug + "-m", canon);
            }
            // Limitless 雌性形態用 -f（indeedee-f → indeedee-female）
            if (canon.endsWith("-female")) {
                putAlias(m, canon.substring(0, canon.length() - 7) + "-f", canon);
            }
        }
        // 套用靜態別名表（僅對應到資料庫中實際存在的 slug）
        for (Map.Entry<String, String> e : LIMITLESS_STATIC_ALIASES.entrySet()) {
            if (ids.contains(e.getValue())) {
                putAlias(m, e.getKey(), e.getValue());
            } else {
                log.warn("靜態別名 {} → {} 目標不存在於資料庫，略過", e.getKey(), e.getValue());
            }
        }

        knownSpeciesIds = Set.copyOf(ids);
        speciesAliasToCanonical = Map.copyOf(m);
    }

    private static void putAlias(Map<String, String> map, String rawKey, String canonical) {
        if (rawKey == null || rawKey.isBlank() || canonical == null) {
            return;
        }
        String t = rawKey.trim();
        map.putIfAbsent(t.toLowerCase(), canonical);
        String slug = RosterSlugUtils.toSlug(t);
        if (slug != null && !slug.isBlank()) {
            map.putIfAbsent(slug, canonical);
        }
    }

    /**
     * 遞迴正規化隊伍：每隻怪的 id、attacks、item。
     */
    public Object normalizeDecklist(Object deck) {
        if (deck == null) {
            return null;
        }
        if (deck instanceof List<?> list) {
            List<Object> out = new ArrayList<>();
            for (Object o : list) {
                Object n = normalizePokemonNode(o);
                if (n != null) {
                    out.add(n);
                }
            }
            return out;
        }
        return deck;
    }

    private Object normalizePokemonNode(Object node) {
        if (!(node instanceof Map<?, ?> rawMap)) {
            return node;
        }
        Map<String, Object> m = new LinkedHashMap<>();
        for (Map.Entry<?, ?> e : rawMap.entrySet()) {
            String k = String.valueOf(e.getKey());
            m.put(k, e.getValue());
        }
        if (!m.containsKey("id") || m.get("id") == null) {
            return null;
        }
        Object idObj = m.get("id");
        String id = String.valueOf(idObj).trim();
        if (id.isEmpty()) {
            return null;
        }
        String speciesCanon = normalizeSpeciesId(id);
        // 無法對應資料庫物種時保留原始 id（而非丟棄），確保隊伍完整性
        m.put("id", (speciesCanon != null && !speciesCanon.isBlank()) ? speciesCanon : id);
        if (m.containsKey("attacks")) {
            Object atk = m.get("attacks");
            if (atk instanceof List<?> al) {
                List<String> norm = new ArrayList<>();
                for (Object o : al) {
                    if (o == null) {
                        continue;
                    }
                    String mv = normalizeMoveName(String.valueOf(o));
                    if (mv != null && !mv.isBlank()) {
                        norm.add(mv);
                    }
                }
                m.put("attacks", norm);
            }
        }
        if (m.containsKey("item")) {
            Object it = m.get("item");
            if (it == null || String.valueOf(it).isBlank()) {
                m.put("item", null);
            } else {
                String raw = String.valueOf(it).trim();
                String item = normalizeItemLabel(raw);
                m.put("item", item);
                if ("NONE".equals(item) && !"NONE".equalsIgnoreCase(raw)) {
                    // held_items 還沒有這個道具：保留原名，之後補齊道具表就能對應回來
                    m.put(UNKNOWN_ITEM_KEY, raw);
                    if (reportedUnknownItems.add(raw)) {
                        log.warn("held_items 沒有道具「{}」，decklist 先記為無道具；請執行 sync-items 補齊", raw);
                    }
                }
            }
        }
        return m;
    }

    /**
     * 僅回傳圖鑑可對應的物種 id；否則無法寫入並捨棄整隻隊伍成員。
     */
    public String normalizeSpeciesId(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String s = raw.toLowerCase().trim().replace('_', '-');
        String canon = speciesAliasToCanonical.getOrDefault(s, s);
        if (!knownSpeciesIds.contains(canon)) {
            return null;
        }
        return canon;
    }

    /**
     * 僅回傳 moves 表存在的 slug；無法對應者捨棄（不寫入 attacks）。
     */
    public String normalizeMoveName(String raw) {
        if (raw == null) {
            return null;
        }
        String t = raw.trim();
        if (t.isEmpty()) {
            return null;
        }
        String slug = RosterSlugUtils.toSlug(t);
        String canon = moveAliasToCanonical.get(slug);
        if (canon != null && knownMoveNames.contains(canon)) {
            return canon;
        }
        canon = moveAliasToCanonical.get(t.toLowerCase());
        if (canon != null && knownMoveNames.contains(canon)) {
            return canon;
        }
        if (knownMoveNames.contains(slug)) {
            return slug;
        }
        return null;
    }

    /**
     * 空為 NONE；無法對應 held_items 者視為無道具（NONE）。
     */
    public String normalizeItemLabel(String raw) {
        if (raw == null) {
            return "NONE";
        }
        String t = raw.trim();
        if (t.isEmpty()) {
            return "NONE";
        }
        if ("NONE".equalsIgnoreCase(t)) {
            return "NONE";
        }
        String slug = RosterSlugUtils.toSlug(t);
        String canon = itemAliasToCanonical.get(slug);
        if (canon != null && knownItemNames.contains(canon)) {
            return canon;
        }
        canon = itemAliasToCanonical.get(t.toLowerCase());
        if (canon != null && knownItemNames.contains(canon)) {
            return canon;
        }
        if (knownItemNames.contains(slug)) {
            return slug;
        }
        return "NONE";
    }
}
