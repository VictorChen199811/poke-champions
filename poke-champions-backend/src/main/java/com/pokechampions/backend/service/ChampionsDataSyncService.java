package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.HeldItem.ItemCategory;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Move.MoveCategory;
import com.pokechampions.backend.entity.Move.MoveSource;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonMove;
import com.pokechampions.backend.entity.PokemonType;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.PokemonTypeRepository;
import com.pokechampions.backend.util.OfficialEligibleListParser;
import com.pokechampions.backend.util.OfficialEligibleListParser.LocalizedName;
import com.pokechampions.backend.util.ShowdownChampionsData;
import com.pokechampions.backend.util.ShowdownChampionsData.MoveOverride;
import jakarta.persistence.EntityManager;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.util.*;
import java.util.regex.Pattern;

/**
 * 以官方名單 + 開放資料取代 Game8 / PokéBase 的同步流程：
 * <ul>
 *   <li>招式／持有物名單與三語名稱：官方 web-view {lang}/waza.html、{lang}/item.html</li>
 *   <li>招式數值與說明：PokeAPI /move，套用 Showdown champions mod 的覆寫與 Champions PP 規則</li>
 *   <li>持有物說明與分類：PokeAPI /item</li>
 *   <li>可學招式：Showdown data/mods/champions/learnsets.ts（MIT）</li>
 * </ul>
 * 每個同步都支援 dryRun：只回報與資料庫的差異，不寫入。
 */
@Service
public class ChampionsDataSyncService {

    private static final Logger log = LoggerFactory.getLogger(ChampionsDataSyncService.class);
    private static final String USER_AGENT = "PokeChampions-Backend (+data sync)";
    private static final Pattern MEGA_STONE_NAME = Pattern.compile(".+ite( [XY])?$");
    private static final int MAX_REPORT_LINES = 300;
    /** 本專案 slug 與 PokeAPI 識別碼不同者（PokeAPI 沿用舊名）。 */
    private static final Map<String, String> POKEAPI_ITEM_ALIASES = Map.of("leek", "stick");

    @Value("${scraper.timeout-ms:15000}")
    private int timeoutMs;

    @Value("${scraper.pokeapi-delay-ms:600}")
    private int pokeApiDelayMs;

    @Value("${scraper.eligible-url:https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/{lang}/pokemon.html}")
    private String eligiblePokemonUrlTemplate;

    @Value("${showdown.champions-base-url:https://raw.githubusercontent.com/smogon/pokemon-showdown/master/data/mods/champions/}")
    private String showdownBaseUrl;

    @Value("${pokeapi.base-url:https://pokeapi.co/api/v2/}")
    private String pokeApiBaseUrl;

    private final MoveRepository moveRepository;
    private final HeldItemRepository heldItemRepository;
    private final PokemonRepository pokemonRepository;
    private final PokemonMoveRepository pokemonMoveRepository;
    private final PokemonTypeRepository typeRepository;
    private final EntityManager entityManager;

    public ChampionsDataSyncService(MoveRepository moveRepository,
                                    HeldItemRepository heldItemRepository,
                                    PokemonRepository pokemonRepository,
                                    PokemonMoveRepository pokemonMoveRepository,
                                    PokemonTypeRepository typeRepository,
                                    EntityManager entityManager) {
        this.moveRepository = moveRepository;
        this.heldItemRepository = heldItemRepository;
        this.pokemonRepository = pokemonRepository;
        this.pokemonMoveRepository = pokemonMoveRepository;
        this.typeRepository = typeRepository;
        this.entityManager = entityManager;
    }

    // ═══════════════════════════════════════════════════════════
    //  招式：官方名單 + PokeAPI + Showdown 覆寫
    // ═══════════════════════════════════════════════════════════

    public MoveSyncReport syncMoves(boolean dryRun) {
        List<LocalizedName> official = fetchOfficialList("waza");
        Map<String, MoveOverride> overrides =
                ShowdownChampionsData.parseMoveOverrides(fetchText(showdownBaseUrl + "moves.ts"));
        log.info("========== 官方招式同步 dryRun={}: 官方 {} 招, Showdown 覆寫 {} 筆 ==========",
                dryRun, official.size(), overrides.size());

        RestClient pokeApi = pokeApiClient();
        List<String> created = new ArrayList<>();
        List<String> diffs = new ArrayList<>();
        List<String> notInPokeApi = new ArrayList<>();
        List<String> championsAdjusted = new ArrayList<>();
        List<Move> toSave = new ArrayList<>();
        int updated = 0;
        Set<String> officialSlugs = new HashSet<>();

        for (int i = 0; i < official.size(); i++) {
            LocalizedName name = official.get(i);
            String slug = name.slug();
            officialSlugs.add(slug);
            Map<String, Object> body = getPokeApi(pokeApi, "move/" + slug, i);
            if (body == null) {
                notInPokeApi.add(name.en());
                Optional<Move> existing = moveRepository.findByName(slug);
                if (existing.isPresent() && applyNames(existing.get(), name)) {
                    toSave.add(existing.get());
                    updated++;
                }
                continue;
            }

            MoveOverride override = overrides.get(ShowdownChampionsData.toId(name.en()));
            if (override != null && override.changesStats()) championsAdjusted.add(name.en());
            MoveStats stats = MoveStats.from(body, override);
            PokemonType type = typeRepository.findByName(stats.typeName()).orElse(null);
            if (type == null || stats.category() == null) {
                notInPokeApi.add(name.en() + " (type/category 無法解析)");
                continue;
            }

            Optional<Move> existingOpt = moveRepository.findByName(slug);
            Move move = existingOpt.orElse(null);
            if (move == null) {
                move = new Move(slug, name.en(), type, stats.category(), stats.power(), stats.pp(),
                        null, MoveSource.POKEAPI_DEFAULT);
                move.setAccuracy(stats.accuracy());
                created.add(name.en());
            } else {
                collectMoveDiffs(move, type, stats, diffs);
            }

            boolean changed = existingOpt.isEmpty();
            changed |= applyNames(move, name);
            changed |= applyStats(move, type, stats);
            changed |= fillMoveDescriptions(move, body);
            if (changed) {
                toSave.add(move);
                if (existingOpt.isPresent()) updated++;
            }
        }

        List<String> notOfficial = moveRepository.findAll().stream()
                .map(Move::getName)
                .filter(n -> !officialSlugs.contains(n))
                .sorted()
                .toList();

        if (dryRun) {
            discardPendingChanges();
        } else if (!toSave.isEmpty()) {
            moveRepository.saveAll(toSave);
        }
        log.info("========== 官方招式同步完成 dryRun={}: 新增 {}, 更新 {}, 數值差異 {}, PokeAPI 缺 {}, DB 有但官方未列 {} ==========",
                dryRun, created.size(), updated, diffs.size(), notInPokeApi.size(), notOfficial.size());
        return new MoveSyncReport(dryRun, official.size(), created.size(), updated,
                cap(created), cap(diffs), notInPokeApi, cap(notOfficial), championsAdjusted);
    }

    // ═══════════════════════════════════════════════════════════
    //  持有物：官方名單 + PokeAPI
    // ═══════════════════════════════════════════════════════════

    public ItemSyncReport syncItems(boolean dryRun) {
        List<LocalizedName> official = fetchOfficialList("item");
        log.info("========== 官方持有物同步 dryRun={}: 官方 {} 個 ==========", dryRun, official.size());

        RestClient pokeApi = pokeApiClient();
        List<String> created = new ArrayList<>();
        List<String> notInPokeApi = new ArrayList<>();
        List<HeldItem> toSave = new ArrayList<>();
        Set<String> officialSlugs = new HashSet<>();
        int updated = 0;

        for (int i = 0; i < official.size(); i++) {
            LocalizedName name = official.get(i);
            String slug = name.slug();
            officialSlugs.add(slug);
            Map<String, Object> body = getPokeApi(pokeApi,
                    "item/" + POKEAPI_ITEM_ALIASES.getOrDefault(slug, slug), i);
            if (body == null) notInPokeApi.add(name.en());

            Optional<HeldItem> existingOpt = heldItemRepository.findByName(slug);
            HeldItem item = existingOpt.orElse(null);
            boolean changed = false;
            if (item == null) {
                item = new HeldItem(slug, name.en(), categorize(name.en(), body), null, null, null);
                created.add(name.en());
                changed = true;
            }
            if (!name.en().equals(item.getDisplayName())) { item.setDisplayName(name.en()); changed = true; }
            if (!name.tc().equals(item.getChineseName())) { item.setChineseName(name.tc()); changed = true; }
            if (!name.ja().equals(item.getJapaneseName())) { item.setJapaneseName(name.ja()); changed = true; }
            if (body != null) {
                if (item.getEffect() == null) {
                    String effect = englishEffect(body);
                    if (effect != null) { item.setEffect(truncate(effect)); changed = true; }
                }
                if (item.getChineseEffect() == null) {
                    String zh = latestFlavorText(body, "zh-hant", "text");
                    if (zh != null) { item.setChineseEffect(truncate(zh)); changed = true; }
                }
                if (item.getJapaneseEffect() == null) {
                    String ja = latestFlavorText(body, "ja", "text");
                    if (ja != null) { item.setJapaneseEffect(truncate(ja)); changed = true; }
                }
            }
            if (changed) {
                toSave.add(item);
                if (existingOpt.isPresent()) updated++;
            }
        }

        List<String> notOfficial = heldItemRepository.findAll().stream()
                .map(HeldItem::getName)
                .filter(n -> !officialSlugs.contains(n))
                .sorted()
                .toList();

        if (dryRun) {
            discardPendingChanges();
        } else if (!toSave.isEmpty()) {
            heldItemRepository.saveAll(toSave);
        }
        log.info("========== 官方持有物同步完成 dryRun={}: 新增 {}, 更新 {}, PokeAPI 缺 {}, DB 有但官方未列 {} ==========",
                dryRun, created.size(), updated, notInPokeApi.size(), notOfficial.size());
        return new ItemSyncReport(dryRun, official.size(), created.size(), updated,
                created, notInPokeApi, notOfficial);
    }

    // ═══════════════════════════════════════════════════════════
    //  可學招式：Showdown champions learnsets
    // ═══════════════════════════════════════════════════════════

    /**
     * 比對 Showdown learnset 與資料庫 pokemon_moves。
     *
     * @param dryRun true 時只回報差異
     * @param prune  true 時（且非 dryRun）刪除 Showdown 沒有、且非手動建立的關聯
     */
    public LearnsetSyncReport syncLearnsets(boolean dryRun, boolean prune) {
        return syncLearnsets(dryRun, prune, null);
    }

    /**
     * 同 {@link #syncLearnsets(boolean, boolean)}，但可只同步單一寶可夢。
     *
     * @param apiName 寶可夢 apiName；null 或空白時同步全部
     * @throws IllegalArgumentException 指定的 apiName 不存在
     */
    public LearnsetSyncReport syncLearnsets(boolean dryRun, boolean prune, String apiName) {
        List<Pokemon> targets;
        if (apiName == null || apiName.isBlank()) {
            targets = pokemonRepository.findAll();
        } else {
            targets = pokemonRepository.findByApiName(apiName.trim().toLowerCase(Locale.ROOT))
                    .map(List::of)
                    .orElseThrow(() -> new IllegalArgumentException("Pokemon not found: " + apiName));
        }
        Map<String, Set<String>> learnsets =
                ShowdownChampionsData.parseLearnsets(fetchText(showdownBaseUrl + "learnsets.ts"));
        log.info("========== Showdown learnset 同步 dryRun={} prune={} apiName={}: {} 個物種 ==========",
                dryRun, prune, apiName, learnsets.size());

        Map<String, Move> movesById = new HashMap<>();
        for (Move move : moveRepository.findAll()) {
            movesById.put(ShowdownChampionsData.toId(move.getName()), move);
        }

        List<PokemonMove> toAdd = new ArrayList<>();
        List<PokemonMove> toRemove = new ArrayList<>();
        List<String> unmatchedPokemon = new ArrayList<>();
        Set<String> unknownMoves = new TreeSet<>();
        List<SpeciesDiff> speciesDiffs = new ArrayList<>();
        int identical = 0;
        int megaSkipped = 0;

        for (Pokemon pokemon : targets) {
            // Mega 形態沿用原型態招式（前端只對非 Mega 編輯招式），不建立獨立關聯
            if (pokemon.isMega()) {
                megaSkipped++;
                continue;
            }
            String key = ShowdownChampionsData.resolveSpeciesKey(pokemon.getApiName(), learnsets.keySet());
            if (key == null) {
                unmatchedPokemon.add(pokemon.getApiName());
                continue;
            }
            Set<String> expected = learnsets.get(key);
            List<PokemonMove> current = pokemonMoveRepository.findByPokemon(pokemon);
            Set<String> currentIds = new HashSet<>();
            List<String> extra = new ArrayList<>();
            for (PokemonMove link : current) {
                String id = ShowdownChampionsData.toId(link.getMove().getName());
                currentIds.add(id);
                if (!expected.contains(id)) {
                    extra.add(link.getMove().getName());
                    if (link.getSource() != MoveSource.MANUAL) toRemove.add(link);
                }
            }
            List<String> missing = new ArrayList<>();
            for (String moveId : expected) {
                if (currentIds.contains(moveId)) continue;
                Move move = movesById.get(moveId);
                if (move == null) {
                    unknownMoves.add(moveId);
                    continue;
                }
                missing.add(move.getName());
                toAdd.add(new PokemonMove(pokemon, move, MoveSource.COMMUNITY, false));
            }
            if (missing.isEmpty() && extra.isEmpty()) {
                identical++;
            } else {
                speciesDiffs.add(new SpeciesDiff(pokemon.getApiName(), key, missing, extra));
            }
        }

        if (!dryRun) {
            if (!toAdd.isEmpty()) pokemonMoveRepository.saveAll(toAdd);
            if (prune && !toRemove.isEmpty()) pokemonMoveRepository.deleteAll(toRemove);
        }
        log.info("========== Showdown learnset 完成 dryRun={}: 一致 {}, 有差異 {}, 待新增 {}, Showdown 沒有 {}, 無法對應物種 {}, 招式表缺 {} ==========",
                dryRun, identical, speciesDiffs.size(), toAdd.size(), toRemove.size(),
                unmatchedPokemon.size(), unknownMoves.size());
        return new LearnsetSyncReport(dryRun, prune, identical, speciesDiffs.size(), megaSkipped, toAdd.size(),
                toRemove.size(), !dryRun && prune ? toRemove.size() : 0,
                unmatchedPokemon, new ArrayList<>(unknownMoves), speciesDiffs);
    }

    // ─── 招式工具 ────────────────────────────────────────────

    record MoveStats(String typeName, MoveCategory category, Integer power, Integer accuracy, int pp) {

        @SuppressWarnings("unchecked")
        static MoveStats from(Map<String, Object> body, MoveOverride override) {
            String type = nestedName(body, "type");
            String damageClass = nestedName(body, "damage_class");
            Integer power = (Integer) body.get("power");
            Integer accuracy = (Integer) body.get("accuracy");
            // PokeAPI 對部分新招式以 0（變化招式）或 1（威力浮動）表示「無固定威力」，與既有資料一致存為 null
            if (power != null && power <= 1) power = null;
            if (accuracy != null && accuracy <= 0) accuracy = null;
            int basePp = body.get("pp") instanceof Integer pp ? pp : 0;
            if (override != null) {
                if (override.basePower() != null) power = override.basePower();
                if (override.alwaysHits()) accuracy = null;
                else if (override.accuracy() != null) accuracy = override.accuracy();
                if (override.pp() != null) basePp = override.pp();
                if (override.type() != null) type = override.type().toLowerCase(Locale.ROOT);
                if (override.category() != null) damageClass = override.category().toLowerCase(Locale.ROOT);
            }
            return new MoveStats(type, parseCategory(damageClass), power, accuracy,
                    ShowdownChampionsData.championsPp(basePp));
        }
    }

    private static void collectMoveDiffs(Move move, PokemonType type, MoveStats stats, List<String> diffs) {
        List<String> fields = new ArrayList<>();
        if (move.getType() == null || !move.getType().getId().equals(type.getId()))
            fields.add("type " + (move.getType() == null ? null : move.getType().getName()) + "→" + type.getName());
        if (move.getCategory() != stats.category()) fields.add("category " + move.getCategory() + "→" + stats.category());
        if (!Objects.equals(move.getPower(), stats.power())) fields.add("power " + move.getPower() + "→" + stats.power());
        if (!Objects.equals(move.getAccuracy(), stats.accuracy())) fields.add("accuracy " + move.getAccuracy() + "→" + stats.accuracy());
        if (move.getPp() != stats.pp()) fields.add("pp " + move.getPp() + "→" + stats.pp());
        if (!fields.isEmpty()) diffs.add(move.getName() + ": " + String.join(", ", fields));
    }

    private static boolean applyStats(Move move, PokemonType type, MoveStats stats) {
        boolean changed = false;
        if (move.getType() == null || !move.getType().getId().equals(type.getId())) { move.setType(type); changed = true; }
        if (move.getCategory() != stats.category()) { move.setCategory(stats.category()); changed = true; }
        if (!Objects.equals(move.getPower(), stats.power())) { move.setPower(stats.power()); changed = true; }
        if (!Objects.equals(move.getAccuracy(), stats.accuracy())) { move.setAccuracy(stats.accuracy()); changed = true; }
        if (move.getPp() != stats.pp()) { move.setPp(stats.pp()); changed = true; }
        return changed;
    }

    private static boolean applyNames(Move move, LocalizedName name) {
        boolean changed = false;
        if (!name.en().equals(move.getDisplayName())) { move.setDisplayName(name.en()); changed = true; }
        if (!name.tc().equals(move.getChineseName())) { move.setChineseName(name.tc()); changed = true; }
        if (!name.ja().equals(move.getJapaneseName())) { move.setJapaneseName(name.ja()); changed = true; }
        return changed;
    }

    /** 只補空值：既有說明（Game8 的 Champions 版本 + AI 翻譯）不覆蓋。 */
    private static boolean fillMoveDescriptions(Move move, Map<String, Object> body) {
        boolean changed = false;
        if (move.getDescription() == null) {
            String en = englishEffect(body);
            if (en != null) { move.setDescription(truncate(en)); changed = true; }
        }
        if (move.getChineseDescription() == null) {
            String zh = latestFlavorText(body, "zh-hant", "flavor_text");
            if (zh != null) { move.setChineseDescription(truncate(zh)); changed = true; }
        }
        if (move.getJapaneseDescription() == null) {
            String ja = latestFlavorText(body, "ja", "flavor_text");
            if (ja != null) { move.setJapaneseDescription(truncate(ja)); changed = true; }
        }
        return changed;
    }

    private static ItemCategory categorize(String englishName, Map<String, Object> body) {
        String category = body == null ? null : nestedName(body, "category");
        if ("mega-stones".equals(category)) return ItemCategory.MEGA_STONE;
        if (body == null && MEGA_STONE_NAME.matcher(englishName).matches()) return ItemCategory.MEGA_STONE;
        return ItemCategory.OTHER;
    }

    // ─── PokeAPI JSON 工具 ──────────────────────────────────

    @SuppressWarnings("unchecked")
    private static String nestedName(Map<String, Object> body, String field) {
        Object value = body.get(field);
        return value instanceof Map<?, ?> map ? (String) ((Map<String, Object>) map).get("name") : null;
    }

    @SuppressWarnings("unchecked")
    static String englishEffect(Map<String, Object> body) {
        Object entries = body.get("effect_entries");
        if (!(entries instanceof List<?> list)) return null;
        for (Object o : list) {
            Map<String, Object> entry = (Map<String, Object>) o;
            Map<String, Object> lang = (Map<String, Object>) entry.get("language");
            if (lang != null && "en".equals(lang.get("name"))) {
                String text = (String) entry.get("short_effect");
                if (text == null) return null;
                Object chance = body.get("effect_chance");
                return text.replace("$effect_chance", chance == null ? "" : chance.toString())
                        .replaceAll("\\s+", " ").trim();
            }
        }
        return latestFlavorText(body, "en", body.containsKey("damage_class") ? "flavor_text" : "text");
    }

    /** 取該語言最後一筆（版本最新）的遊戲內說明文字。 */
    @SuppressWarnings("unchecked")
    static String latestFlavorText(Map<String, Object> body, String language, String textField) {
        Object entries = body.get("flavor_text_entries");
        if (!(entries instanceof List<?> list)) return null;
        String latest = null;
        for (Object o : list) {
            Map<String, Object> entry = (Map<String, Object>) o;
            Map<String, Object> lang = (Map<String, Object>) entry.get("language");
            if (lang != null && language.equals(lang.get("name")) && entry.get(textField) instanceof String text) {
                latest = text;
            }
        }
        if (latest == null) return null;
        boolean cjk = language.startsWith("zh") || language.startsWith("ja");
        // 遊戲內文字以換行／全形空白斷行：中日文直接相連（含標點後的空白），英文改為一般空白
        return cjk
                ? latest.replaceAll("[\\n\\f\\r\\u3000]+", "").replaceAll("(?<=[，。、！？])\\s+", "").trim()
                : latest.replaceAll("\\s+", " ").trim();
    }

    private static MoveCategory parseCategory(String raw) {
        if (raw == null) return null;
        return switch (raw) {
            case "physical" -> MoveCategory.PHYSICAL;
            case "special" -> MoveCategory.SPECIAL;
            case "status" -> MoveCategory.STATUS;
            default -> null;
        };
    }

    // ─── 網路工具 ────────────────────────────────────────────

    private List<LocalizedName> fetchOfficialList(String page) {
        String template = eligiblePokemonUrlTemplate.replace("pokemon.html", page + ".html");
        return OfficialEligibleListParser.zip(
                OfficialEligibleListParser.parseNames(fetchDocument(template.replace("{lang}", "en"))),
                OfficialEligibleListParser.parseNames(fetchDocument(template.replace("{lang}", "tc"))),
                OfficialEligibleListParser.parseNames(fetchDocument(template.replace("{lang}", "ja"))));
    }

    private RestClient pokeApiClient() {
        return RestClient.builder()
                .baseUrl(pokeApiBaseUrl)
                .defaultHeader("User-Agent", USER_AGENT)
                .build();
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> getPokeApi(RestClient client, String path, int index) {
        try {
            if (index > 0) Thread.sleep(pokeApiDelayMs);
            return client.get().uri(path).retrieve().body(Map.class);
        } catch (HttpClientErrorException.NotFound e) {
            log.warn("  ⚠ PokeAPI 找不到 {}", path);
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("同步中斷", e);
        }
    }

    /** dryRun 時丟棄已修改但未寫入的實體（open-in-view 下同一請求共用 EntityManager）。 */
    private void discardPendingChanges() {
        entityManager.clear();
    }

    private String fetchText(String url) {
        String body = RestClient.builder().defaultHeader("User-Agent", USER_AGENT).build()
                .get().uri(url).retrieve().body(String.class);
        if (body == null || body.isBlank()) {
            throw new IllegalStateException("無法取得 " + url);
        }
        return body;
    }

    private Document fetchDocument(String url) {
        try {
            return Jsoup.connect(url).timeout(timeoutMs).userAgent(USER_AGENT).get();
        } catch (IOException e) {
            throw new IllegalStateException("無法連線: " + url, e);
        }
    }

    private static String truncate(String s) {
        return s.length() <= 1000 ? s : s.substring(0, 1000);
    }

    private static List<String> cap(List<String> lines) {
        return lines.size() <= MAX_REPORT_LINES ? lines : lines.subList(0, MAX_REPORT_LINES);
    }

    // ─── DTO ────────────────────────────────────────────────

    public record MoveSyncReport(boolean dryRun, int officialCount, int created, int updated,
                                 List<String> createdMoves, List<String> statDiffs,
                                 List<String> notInPokeApi, List<String> inDbNotOfficial,
                                 List<String> championsAdjustedMoves) {}

    public record ItemSyncReport(boolean dryRun, int officialCount, int created, int updated,
                                 List<String> createdItems, List<String> notInPokeApi,
                                 List<String> inDbNotOfficial) {}

    public record SpeciesDiff(String apiName, String showdownId,
                              List<String> missingInDb, List<String> notInShowdown) {}

    public record LearnsetSyncReport(boolean dryRun, boolean prune, int identicalSpecies, int differingSpecies,
                                     int megaSkipped,
                                     int linksToAdd, int linksNotInShowdown, int linksRemoved,
                                     List<String> unmatchedPokemon, List<String> unknownMoveIds,
                                     List<SpeciesDiff> speciesDiffs) {}
}
