package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Move.MoveCategory;
import com.pokechampions.backend.entity.Move.MoveSource;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonMove;
import com.pokechampions.backend.entity.PokemonType;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.PokemonTypeRepository;
import com.pokechampions.backend.util.PokeApiSlugResolver;
import com.pokechampions.backend.util.RosterSlugUtils;
import org.jsoup.Jsoup;
import org.springframework.web.client.RestClient;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class MoveSyncService {

    private static final Logger log = LoggerFactory.getLogger(MoveSyncService.class);

    private static final String DEFAULT_GAME8_URL =
            "https://game8.co/games/Pokemon-Champions/archives/590397";
    private static final String POKEAPI_MOVE_URL = "https://pokeapi.co/api/v2/move/";
    private static final String GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";

    @Value("${scraper.timeout-ms:15000}")
    private int timeoutMs;

    @Value("${scraper.move-detail-delay-ms:1500}")
    private int detailDelayMs;

    @Value("${scraper.move-detail-concurrency:3}")
    private int moveDetailConcurrency;

    @Value("${scraper.move-detail-min-interval-ms:500}")
    private long moveDetailMinIntervalMs;

    @Value("${scraper.move-detail-max-retries:2}")
    private int moveDetailMaxRetries;

    @Value("${scraper.pokeapi-delay-ms:600}")
    private int pokeApiDelayMs;

    @Value("${gemini.api-key:}")
    private String geminiApiKey;

    @Value("${gemini.model:gemini-3.6-flash}")
    private String geminiModel;

    @Value("${gemini.batch-size:20}")
    private int batchSize;

    @Value("${gemini.delay-ms:1000}")
    private int geminiDelayMs;

    private final MoveRepository moveRepository;
    private final PokemonTypeRepository typeRepository;
    private final PokemonRepository pokemonRepository;
    private final PokemonMoveRepository pokemonMoveRepository;

    public MoveSyncService(MoveRepository moveRepository,
                           PokemonTypeRepository typeRepository,
                           PokemonRepository pokemonRepository,
                           PokemonMoveRepository pokemonMoveRepository) {
        this.moveRepository = moveRepository;
        this.typeRepository = typeRepository;
        this.pokemonRepository = pokemonRepository;
        this.pokemonMoveRepository = pokemonMoveRepository;
    }

    // ═══════════════════════════════════════════════════════════
    //  Phase 1: 從主頁同步招式列表（含 game8Url）
    // ═══════════════════════════════════════════════════════════

    @Transactional
    public MoveSyncReport syncFromGame8() {
        return syncFromGame8(DEFAULT_GAME8_URL);
    }

    @Transactional
    public MoveSyncReport syncFromGame8(String url) {
        log.info("========== MoveSyncService: 開始從 Game8 爬取招式 ==========");

        Document doc = fetchDocument(url);
        List<RawMoveEntry> rawMoves = parseMovesTable(doc);
        log.info("Game8 招式頁: title='{}' tables={} bytes={} parsed={}",
                doc.title(), doc.select("table").size(), doc.outerHtml().length(), rawMoves.size());
        if (rawMoves.isEmpty()) {
            throw new IllegalStateException("Game8 招式頁未解析到資料，停止同步");
        }

        int created = 0, updated = 0, failed = 0;

        for (RawMoveEntry raw : rawMoves) {
            try {
                String slug = RosterSlugUtils.toSlug(raw.displayName());
                Optional<PokemonType> typeOpt = typeRepository.findByName(raw.typeName().toLowerCase());
                if (typeOpt.isEmpty()) {
                    log.warn("  ⚠ 找不到屬性 '{}' for move '{}', 跳過", raw.typeName(), raw.displayName());
                    failed++;
                    continue;
                }

                MoveCategory category = parseCategory(raw.category());
                if (category == null) {
                    log.warn("  ⚠ 無法解析分類 '{}' for move '{}', 跳過", raw.category(), raw.displayName());
                    failed++;
                    continue;
                }

                Integer power = parseIntOrNull(raw.power());
                Integer accuracy = parseIntOrNull(raw.accuracy());
                int pp = parseIntOrZero(raw.pp());
                String desc = raw.description() != null ? truncate(raw.description(), 1000) : null;

                Optional<Move> existing = moveRepository.findByName(slug);
                if (existing.isPresent()) {
                    Move move = existing.get();
                    boolean changed = applyMoveUpdates(move, raw.displayName(), typeOpt.get(),
                            category, power, accuracy, pp, desc, raw.game8Url());
                    if (changed) {
                        moveRepository.save(move);
                        updated++;
                    }
                } else {
                    Move move = new Move(slug, raw.displayName(), typeOpt.get(), category,
                            power, pp, desc, MoveSource.CHAMPIONS_GAME8);
                    move.setAccuracy(accuracy);
                    move.setGame8Url(raw.game8Url());
                    moveRepository.save(move);
                    created++;
                    log.debug("  ✓ 新增 {} ({}, {}, Power={}, PP={})",
                            slug, typeOpt.get().getName(), category, power != null ? power : "-", pp);
                }
            } catch (Exception e) {
                log.warn("  ✗ 處理 '{}' 失敗: {}", raw.displayName(), e.getMessage());
                failed++;
            }
        }

        log.info("========== 招式同步完成: 新增 {}, 更新 {}, 失敗 {}, 共解析 {} ==========",
                created, updated, failed, rawMoves.size());
        return new MoveSyncReport(rawMoves.size(), created, updated, failed);
    }

    // ═══════════════════════════════════════════════════════════
    //  Phase 2: 爬取每招的詳情頁，取得 accuracy + 可學習寶可夢
    // ═══════════════════════════════════════════════════════════

    /**
     * 遍歷所有有 game8Url 的招式，爬取詳情頁取得：
     * 1. accuracy（命中率）
     * 2. 可學習該招式的寶可夢列表 → 寫入 pokemon_moves
     *
     * @param forceRefresh 若 true，完整重新爬取；若 false，只同步尚未記錄成功時間的招式
     */
    public PokemonMoveSyncReport syncPokemonMovesFromGame8(boolean forceRefresh) {
        return syncPokemonMovesFromGame8(forceRefresh ? MoveLearnerSyncMode.REFRESH : MoveLearnerSyncMode.MISSING);
    }

    /**
     * 同步所有招式的可學寶可夢。MISSING 僅處理尚未成功同步的招式；REFRESH 完整重新驗證。
     * 網路抓取採受控並行，資料庫寫入集中在呼叫執行緒，以避免 JPA Entity 跨執行緒使用。
     */
    public PokemonMoveSyncReport syncPokemonMovesFromGame8(MoveLearnerSyncMode mode) {
        return syncPokemonMovesFromGame8(mode, progress -> {});
    }

    public PokemonMoveSyncReport syncPokemonMovesFromGame8(
            MoveLearnerSyncMode mode, Consumer<MoveLearnerSyncProgress> progressListener) {
        if (mode == MoveLearnerSyncMode.ROSTER_DELTA) {
            throw new IllegalArgumentException("ROSTER_DELTA requires Pokemon detail page URLs");
        }
        List<Move> allMoves = moveRepository.findByGame8UrlIsNotNull();
        List<Move> moves = mode == MoveLearnerSyncMode.MISSING
                ? moveRepository.findByGame8UrlIsNotNullAndLearnersSyncedAtIsNull()
                : allMoves;
        int skipped = allMoves.size() - moves.size();
        long started = System.nanoTime();
        log.info("========== 開始同步招式詳情頁: mode={}, 待處理 {}/{} 筆 ==========",
                mode, moves.size(), allMoves.size());

        PokemonLookup pokemonLookup = PokemonLookup.from(pokemonRepository.findAll());
        Set<MovePokemonKey> existingLinks = existingLinkKeys();
        List<PokemonMove> linksToSave = new ArrayList<>();
        List<Move> movesToSave = new ArrayList<>();
        Set<String> unmatchedPokemon = new LinkedHashSet<>();
        int processed = 0, linked = 0, failed = 0;

        for (MoveDetailResult result : fetchMoveDetails(moves)) {
            Move move = result.move();
            if (result.error() != null) {
                failed++;
                log.warn("  ✗ {} 詳情頁爬取失敗: {}", move.getDisplayName(), result.error());
                progressListener.accept(new MoveLearnerSyncProgress(moves.size(), processed + failed, linked, failed));
                continue;
            }

            Integer accuracy = result.accuracy();
            if (accuracy != null && !accuracy.equals(move.getAccuracy())) {
                move.setAccuracy(accuracy);
            }
            for (String game8Name : result.pokemonNames()) {
                Pokemon pokemon = pokemonLookup.resolve(game8Name);
                if (pokemon == null) {
                    unmatchedPokemon.add(game8Name);
                    continue;
                }
                MovePokemonKey key = new MovePokemonKey(pokemon.getId(), move.getId());
                if (existingLinks.add(key)) {
                    linksToSave.add(new PokemonMove(pokemon, move, MoveSource.CHAMPIONS_GAME8, true));
                    linked++;
                }
            }
            move.setLearnersSyncedAt(Instant.now());
            movesToSave.add(move);
            processed++;
            progressListener.accept(new MoveLearnerSyncProgress(moves.size(), processed + failed, linked, failed));
        }

        if (!linksToSave.isEmpty()) {
            pokemonMoveRepository.saveAll(linksToSave);
        }
        if (!movesToSave.isEmpty()) {
            moveRepository.saveAll(movesToSave);
        }

        long elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
        log.info("========== 招式詳情同步完成: mode={}, 已處理 {}, 新建關聯 {}, 跳過 {}, 失敗 {}, 耗時 {}ms ==========",
                mode, processed, linked, skipped, failed, elapsedMs);
        return new PokemonMoveSyncReport(allMoves.size(), processed, linked, skipped, failed,
                new ArrayList<>(unmatchedPokemon), elapsedMs, mode.name());
    }

    /**
     * 針對本季新增或缺招式的寶可夢，以其 Game8 詳情頁反向同步招式。
     * 呼叫端必須提供 apiName 與對應的 Game8 頁面 URL。
     */
    public RosterDeltaMoveSyncReport syncRosterDeltaMoves(Map<String, String> pokemonPageUrls) {
        long started = System.nanoTime();
        List<PokemonDetailMoveSyncReport> reports = new ArrayList<>();
        for (Map.Entry<String, String> entry : pokemonPageUrls.entrySet()) {
            reports.add(syncMovesFromPokemonDetailPage(entry.getKey(), entry.getValue()));
        }
        int linked = 0;
        int failed = 0;
        for (PokemonDetailMoveSyncReport report : reports) {
            linked += report.linked();
            if (report.totalParsed() == 0 && report.linked() == 0) failed++;
        }
        return new RosterDeltaMoveSyncReport(reports.size(), linked, failed,
                TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started), reports);
    }

    // ═══════════════════════════════════════════════════════════
    //  Phase 3: 從 PokeAPI 同步招式多語名稱（中文 + 日文）
    // ═══════════════════════════════════════════════════════════

    /**
     * 透過 PokeAPI /move/{slug} 取得繁體中文與日文招式名稱。
     *
     * @param forceRefresh 若 true，重新查詢所有招式；若 false，只查 chineseName 或 japaneseName 為 null 的招式
     */
    public LocalizedNameSyncReport syncLocalizedNames(boolean forceRefresh) {
        List<Move> moves = forceRefresh
                ? moveRepository.findAll()
                : moveRepository.findAll().stream()
                    .filter(m -> m.getChineseName() == null || m.getJapaneseName() == null)
                    .toList();
        log.info("========== 開始同步招式多語名稱: {} 筆待處理 ==========", moves.size());

        RestClient restClient = RestClient.builder().baseUrl(POKEAPI_MOVE_URL).build();

        int updated = 0, skipped = 0, notFound = 0;
        List<String> failedMoves = new ArrayList<>();

        for (int i = 0; i < moves.size(); i++) {
            Move move = moves.get(i);

            try {
                if (i > 0) {
                    Thread.sleep(pokeApiDelayMs);
                }

                log.info("  [{}/{}] 查詢 PokeAPI: {}", i + 1, moves.size(), move.getName());

                @SuppressWarnings("unchecked")
                Map<String, Object> body = restClient.get()
                        .uri(move.getName())
                        .retrieve()
                        .body(Map.class);

                if (body == null) {
                    log.warn("    ⚠ {} 回傳 null", move.getName());
                    failedMoves.add(move.getName());
                    notFound++;
                    continue;
                }

                boolean changed = false;

                if (move.getChineseName() == null || forceRefresh) {
                    String zhHant = extractName(body, "zh-hant");
                    if (zhHant == null) zhHant = extractName(body, "zh-hans");
                    if (zhHant != null && !zhHant.equals(move.getChineseName())) {
                        move.setChineseName(zhHant);
                        changed = true;
                    }
                }

                if (move.getJapaneseName() == null || forceRefresh) {
                    String ja = extractName(body, "ja");
                    if (ja != null && !ja.equals(move.getJapaneseName())) {
                        move.setJapaneseName(ja);
                        changed = true;
                    }
                }

                if (changed) {
                    moveRepository.save(move);
                    updated++;
                    log.info("    ✓ {} → zh:{} / ja:{}", move.getName(), move.getChineseName(), move.getJapaneseName());
                } else {
                    skipped++;
                }

            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.warn("  ⚠ 中斷");
                break;
            } catch (Exception e) {
                String msg = e.getMessage();
                if (msg != null && msg.contains("404")) {
                    log.warn("    ⚠ {} 在 PokeAPI 找不到 (404)", move.getName());
                } else {
                    log.warn("    ✗ {} 查詢失敗: {}", move.getName(), msg);
                }
                failedMoves.add(move.getName());
                notFound++;
            }
        }

        log.info("========== 多語名稱同步完成: 更新 {}, 跳過 {}, 找不到 {}, 共 {} ==========",
                updated, skipped, notFound, moves.size());
        return new LocalizedNameSyncReport(moves.size(), updated, skipped, notFound, failedMoves);
    }

    /** @deprecated Use {@link #syncLocalizedNames(boolean)} instead */
    @Deprecated
    public LocalizedNameSyncReport syncChineseNames(boolean forceRefresh) {
        return syncLocalizedNames(forceRefresh);
    }

    @SuppressWarnings("unchecked")
    private String extractName(Map<String, Object> body, String langCode) {
        List<Map<String, Object>> names = (List<Map<String, Object>>) body.get("names");
        if (names == null) return null;
        for (Map<String, Object> entry : names) {
            Map<String, Object> lang = (Map<String, Object>) entry.get("language");
            if (lang != null && langCode.equals(lang.get("name"))) {
                return (String) entry.get("name");
            }
        }
        return null;
    }

    // ═══════════════════════════════════════════════════════════
    //  Phase 4: 用 Gemini 批次翻譯招式描述
    // ═══════════════════════════════════════════════════════════

    private static final String TRANSLATION_SYSTEM_PROMPT = """
            你是寶可夢遊戲翻譯專家。請將以下 JSON 中的寶可夢招式效果描述從英文翻譯成繁體中文。
            規則：
            1. 使用台灣官方寶可夢譯名和遊戲術語
            2. 保持簡潔，符合遊戲內描述風格
            3. 回傳格式必須是相同 key 的 JSON 物件，value 為翻譯後的繁體中文
            4. 只回傳 JSON，不要有其他文字""";

    private static final int MAX_RETRIES = 3;
    private static final long DEFAULT_RETRY_DELAY_MS = 60_000;
    private static final Pattern RETRY_DELAY_PATTERN = Pattern.compile("\"retryDelay\"\\s*:\\s*\"(\\d+)s?\"");

    /**
     * 透過 Gemini API 批次翻譯 Move.description → Move.chineseDescription。
     * 遇到 429 rate limit 時會自動等待並重試（最多 MAX_RETRIES 次）。
     *
     * @param forceRefresh 若 true，重新翻譯所有有英文描述的招式；若 false，只翻譯 chineseDescription 為 null 的
     */
    public TranslationReport translateDescriptions(boolean forceRefresh) {
        if (geminiApiKey == null || geminiApiKey.isBlank()) {
            throw new IllegalStateException("未設定 gemini.api-key，無法翻譯");
        }

        List<Move> moves = forceRefresh
                ? moveRepository.findAll().stream()
                    .filter(m -> m.getDescription() != null && !m.getDescription().isBlank())
                    .toList()
                : moveRepository.findByDescriptionIsNotNullAndChineseDescriptionIsNull();

        log.info("========== 開始 AI 翻譯招式描述: {} 筆待處理 ==========", moves.size());

        if (moves.isEmpty()) {
            return new TranslationReport(0, 0, 0, 0, List.of());
        }

        String geminiUrl = GEMINI_API_BASE + geminiModel + ":generateContent?key=" + geminiApiKey;
        RestClient restClient = RestClient.builder()
                .baseUrl(geminiUrl)
                .defaultHeader("Content-Type", "application/json")
                .build();

        ObjectMapper mapper = new ObjectMapper();
        int translated = 0, skipped = 0, failed = 0;
        List<String> failedMoves = new ArrayList<>();

        List<List<Move>> batches = partitionList(moves, batchSize);

        for (int batchIdx = 0; batchIdx < batches.size(); batchIdx++) {
            List<Move> batch = batches.get(batchIdx);

            try {
                if (batchIdx > 0) {
                    Thread.sleep(geminiDelayMs);
                }

                Map<String, String> inputMap = new LinkedHashMap<>();
                for (Move m : batch) {
                    inputMap.put(m.getName(), m.getDescription());
                }

                String inputJson = mapper.writeValueAsString(inputMap);
                log.info("  [批次 {}/{}] 翻譯 {} 筆: {}",
                        batchIdx + 1, batches.size(), batch.size(),
                        batch.stream().map(move -> move.getName()).toList());

                Map<String, Object> requestBody = buildGeminiRequest(inputJson);
                String requestJson = mapper.writeValueAsString(requestBody);

                String responseJson = callGeminiWithRetry(restClient, requestJson, batchIdx + 1);

                Map<String, String> translations = parseGeminiResponse(mapper, responseJson);

                for (Move m : batch) {
                    String zhDesc = translations.get(m.getName());
                    if (zhDesc != null && !zhDesc.isBlank()) {
                        m.setChineseDescription(zhDesc);
                        moveRepository.save(m);
                        translated++;
                        log.debug("    ✓ {} → {}", m.getName(), truncate(zhDesc, 40));
                    } else {
                        skipped++;
                        log.warn("    ⏭ {} 翻譯結果為空", m.getName());
                    }
                }

            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.warn("  ⚠ 翻譯中斷");
                batch.forEach(m -> failedMoves.add(m.getName()));
                failed += batch.size();
                break;
            } catch (Exception e) {
                log.warn("  ✗ 批次 {} 翻譯失敗（重試耗盡）: {}", batchIdx + 1, e.getMessage());
                batch.forEach(m -> failedMoves.add(m.getName()));
                failed += batch.size();
            }
        }

        log.info("========== AI 翻譯完成: 翻譯 {}, 跳過 {}, 失敗 {}, 共 {} ==========",
                translated, skipped, failed, moves.size());
        return new TranslationReport(moves.size(), translated, skipped, failed, failedMoves);
    }

    /**
     * 呼叫 Gemini API，遇到 429 時自動解析 retryDelay 等待後重試。
     */
    private String callGeminiWithRetry(RestClient restClient, String requestJson, int batchNum)
            throws InterruptedException {
        for (int attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            try {
                return restClient.post()
                        .body(requestJson)
                        .retrieve()
                        .body(String.class);
            } catch (Exception e) {
                String msg = e.getMessage();
                if (msg != null && msg.contains("429") && attempt < MAX_RETRIES) {
                    long waitMs = parseRetryDelay(msg);
                    log.warn("    ⏳ 批次 {} 遇到 429 rate limit，等待 {}s 後重試 ({}/{})",
                            batchNum, waitMs / 1000, attempt + 1, MAX_RETRIES);
                    Thread.sleep(waitMs);
                } else {
                    throw e;
                }
            }
        }
        throw new RuntimeException("不應到達此處");
    }

    /**
     * 從 Gemini 429 錯誤訊息中解析 retryDelay 秒數。
     * 格式範例: "retryDelay": "58s"
     */
    private static long parseRetryDelay(String errorMessage) {
        Matcher matcher = RETRY_DELAY_PATTERN.matcher(errorMessage);
        if (matcher.find()) {
            long seconds = Long.parseLong(matcher.group(1));
            return (seconds + 2) * 1000;
        }
        return DEFAULT_RETRY_DELAY_MS;
    }

    private Map<String, Object> buildGeminiRequest(String userContent) {
        Map<String, Object> request = new LinkedHashMap<>();

        request.put("systemInstruction", Map.of(
                "parts", List.of(Map.of("text", TRANSLATION_SYSTEM_PROMPT))
        ));

        request.put("contents", List.of(
                Map.of("parts", List.of(Map.of("text", userContent)))
        ));

        request.put("generationConfig", Map.of(
                "temperature", 0.3,
                "responseMimeType", "application/json",
                "thinkingConfig", Map.of("thinkingBudget", 0)
        ));

        return request;
    }

    @SuppressWarnings("unchecked")
    private Map<String, String> parseGeminiResponse(ObjectMapper mapper, String responseJson) throws Exception {
        Map<String, Object> response = mapper.readValue(responseJson, new TypeReference<>() {});

        List<Map<String, Object>> candidates = (List<Map<String, Object>>) response.get("candidates");
        if (candidates == null || candidates.isEmpty()) {
            throw new RuntimeException("Gemini 回應中無 candidates");
        }

        Map<String, Object> content = (Map<String, Object>) candidates.get(0).get("content");
        List<Map<String, Object>> parts = (List<Map<String, Object>>) content.get("parts");
        if (parts == null || parts.isEmpty()) {
            throw new RuntimeException("Gemini 回應中無 parts");
        }

        String text = (String) parts.get(0).get("text");
        return mapper.readValue(text, new TypeReference<Map<String, String>>() {});
    }

    private static <T> List<List<T>> partitionList(List<T> list, int size) {
        List<List<T>> partitions = new ArrayList<>();
        for (int i = 0; i < list.size(); i += size) {
            partitions.add(list.subList(i, Math.min(i + size, list.size())));
        }
        return partitions;
    }

    // ─── 主頁表格解析 ─────────────────────────────────────────

    private List<RawMoveEntry> parseMovesTable(Document doc) {
        List<RawMoveEntry> entries = new ArrayList<>();

        Elements tables = doc.select("table");
        for (Element table : tables) {
            Elements headerCells = table.select("thead tr th, thead tr td, tr:first-child th, tr:first-child td");
            if (headerCells.isEmpty()) continue;

            boolean isMoveTable = headerCells.stream()
                    .anyMatch(cell -> cell.text().trim().equalsIgnoreCase("Move"));
            if (!isMoveTable) continue;

            Elements rows = table.select("tbody tr, tr");
            Map<String, String> descriptionsByGroup = new HashMap<>();
            for (Element row : rows) {
                Elements cells = row.select("td");
                if (cells.size() == 1) {
                    String groupId = row.attr("data-group-id");
                    if (!groupId.isBlank()) {
                        descriptionsByGroup.put(groupId, cells.getFirst().text().trim());
                    }
                }
            }

            for (Element row : rows) {
                Elements cells = row.select("td");
                if (cells.size() < 6) continue;

                String moveName = cells.get(0).text().trim();
                if (moveName.isEmpty() || moveName.equalsIgnoreCase("Move")) continue;

                Element link = cells.get(0).selectFirst("a[href]");
                String game8Url = link != null ? link.absUrl("href") : null;

                String typeName = labelFromCell(cells.get(1));
                String category = labelFromCell(cells.get(2));
                String power = cells.get(3).text().trim();
                String accuracy = cells.get(4).text().trim();
                String pp = cells.get(5).text().trim();
                String description = descriptionsByGroup.get(row.attr("data-group-id"));

                entries.add(new RawMoveEntry(moveName, typeName, category, power, accuracy, pp, description, game8Url));
            }
        }

        return entries;
    }

    private List<MoveDetailResult> fetchMoveDetails(List<Move> moves) {
        if (moves.isEmpty()) return List.of();

        ExecutorService executor = Executors.newFixedThreadPool(Math.max(1, moveDetailConcurrency));
        CompletionService<MoveDetailResult> completionService = new ExecutorCompletionService<>(executor);
        MoveDetailRateLimiter rateLimiter = new MoveDetailRateLimiter(moveDetailMinIntervalMs);
        try {
            for (Move move : moves) {
                completionService.submit(() -> fetchMoveDetail(move, rateLimiter));
            }

            List<MoveDetailResult> results = new ArrayList<>(moves.size());
            for (int i = 0; i < moves.size(); i++) {
                try {
                    results.add(completionService.take().get());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                } catch (ExecutionException e) {
                    log.warn("  ✗ 招式詳情工作執行失敗: {}", e.getCause().getMessage());
                }
            }
            return results;
        } finally {
            executor.shutdownNow();
        }
    }

    private MoveDetailResult fetchMoveDetail(Move move, MoveDetailRateLimiter rateLimiter) {
        Exception lastError = null;
        for (int attempt = 0; attempt <= moveDetailMaxRetries; attempt++) {
            try {
                rateLimiter.acquire();
                Document detailDoc = fetchDocument(move.getGame8Url());
                return new MoveDetailResult(move, parseAccuracyFromDetail(detailDoc),
                        parsePokemonLearnersFromDetail(detailDoc), null);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return new MoveDetailResult(move, null, List.of(), e.getMessage());
            } catch (Exception e) {
                lastError = e;
                if (attempt < moveDetailMaxRetries) {
                    try {
                        Thread.sleep(Math.max(detailDelayMs, 500) * (attempt + 1L));
                    } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                        return new MoveDetailResult(move, null, List.of(), interrupted.getMessage());
                    }
                }
            }
        }
        return new MoveDetailResult(move, null, List.of(),
                lastError == null ? "unknown error" : lastError.getMessage());
    }

    private Set<MovePokemonKey> existingLinkKeys() {
        Set<MovePokemonKey> links = new HashSet<>();
        for (Object[] ids : pokemonMoveRepository.findAllPokemonAndMoveIds()) {
            links.add(new MovePokemonKey((Long) ids[0], (Long) ids[1]));
        }
        return links;
    }

    // ─── 詳情頁解析 ──────────────────────────────────────────

    /**
     * 從招式詳情頁解析 Accuracy 值。
     * HTML 結構: 表格中有 "Accuracy" 文字的儲存格，旁邊的儲存格就是值。
     */
    private Integer parseAccuracyFromDetail(Document doc) {
        Elements cells = doc.select("td, th");
        for (int i = 0; i < cells.size(); i++) {
            if (cells.get(i).text().trim().equalsIgnoreCase("Accuracy") && i + 1 < cells.size()) {
                return parseIntOrNull(cells.get(i + 1).text().trim());
            }
        }
        return null;
    }

    /**
     * 從招式詳情頁解析「Pokemon that Learn [Move]」區塊中的寶可夢名稱列表。
     * 尋找包含 "Pokemon that Learn" 的標題，然後取其後的表格或連結。
     */
    private List<String> parsePokemonLearnersFromDetail(Document doc) {
        List<String> names = new ArrayList<>();

        Elements headings = doc.select("h2, h3");
        Element learnerHeading = null;
        for (Element h : headings) {
            if (h.text().toLowerCase().contains("pokemon that learn")) {
                learnerHeading = h;
                break;
            }
        }

        if (learnerHeading == null) return names;

        Element sibling = learnerHeading.nextElementSibling();
        while (sibling != null) {
            String tag = sibling.tagName();
            if (tag.matches("h[1-6]")) break;

            Elements links = sibling.select("a[href*=/archives/]");
            for (Element link : links) {
                String pokeName = link.text().trim();
                if (!pokeName.isEmpty() && !pokeName.equalsIgnoreCase("List of All Moves")) {
                    names.add(pokeName);
                }
            }
            sibling = sibling.nextElementSibling();
        }

        return names;
    }

    // ═══════════════════════════════════════════════════════════
    //  從寶可夢詳情頁同步招式（pokemon→moves 反向同步）
    // ═══════════════════════════════════════════════════════════

    /**
     * 從 Game8 寶可夢詳情頁爬取招式列表，為指定寶可夢建立 pokemon_moves 關聯。
     * 適用於 Game8 招式頁「Pokemon that Learn」區塊未列出的特殊形態
     * （如 Eternal Flower Floette、Palafin Hero Form）。
     *
     * @param apiName   目標寶可夢的 apiName（如 "floette-eternal"）
     * @param game8Url  Game8 寶可夢詳情頁 URL
     */
    public PokemonDetailMoveSyncReport syncMovesFromPokemonDetailPage(String apiName, String game8Url) {
        log.info("========== 從寶可夢詳情頁同步招式: {} → {} ==========", apiName, game8Url);

        Optional<Pokemon> pokemonOpt = pokemonRepository.findByApiName(apiName);
        if (pokemonOpt.isEmpty()) {
            log.error("  ✗ 找不到寶可夢: {}", apiName);
            return new PokemonDetailMoveSyncReport(apiName, 0, 0, 0, List.of());
        }
        Pokemon pokemon = pokemonOpt.get();

        Document doc = fetchDocument(game8Url);
        List<String> moveNames = parseMoveNamesFromPokemonDetail(doc);
        log.info("  解析到 {} 招", moveNames.size());

        int linked = 0, skipped = 0;
        List<String> notFound = new ArrayList<>();

        for (String moveName : moveNames) {
            String slug = RosterSlugUtils.toSlug(moveName);
            Optional<Move> moveOpt = moveRepository.findByName(slug);

            if (moveOpt.isEmpty()) {
                notFound.add(moveName + " (" + slug + ")");
                log.warn("    ⚠ 招式不在 DB: {} → slug={}", moveName, slug);
                continue;
            }

            Move move = moveOpt.get();
            Optional<PokemonMove> existing = pokemonMoveRepository.findByPokemonAndMove(pokemon, move);
            if (existing.isPresent()) {
                skipped++;
                continue;
            }

            pokemonMoveRepository.save(new PokemonMove(pokemon, move, MoveSource.CHAMPIONS_GAME8, true));
            linked++;
            log.debug("    ✓ {} → {}", apiName, move.getName());
        }

        log.info("========== 詳情頁同步完成: {} — 新建 {}, 已存在 {}, 找不到 {} ==========",
                apiName, linked, skipped, notFound.size());
        return new PokemonDetailMoveSyncReport(apiName, moveNames.size(), linked, skipped, notFound);
    }

    /**
     * 從 Game8 寶可夢詳情頁解析招式表格中的招式名稱。
     * 直接搜尋含 "Move" header 的表格（不依賴 heading 定位），
     * 因為 Game8 頁面的 DOM 結構可能使 heading 和表格不相鄰。
     */
    List<String> parseMoveNamesFromPokemonDetail(Document doc) {
        List<String> names = new ArrayList<>();

        Elements tables = doc.select("table");
        for (Element table : tables) {
            Elements headerCells = table.select("thead tr th, thead tr td, tr:first-child th, tr:first-child td");
            if (headerCells.isEmpty()) continue;

            boolean isMoveTable = headerCells.stream()
                    .anyMatch(cell -> cell.text().trim().equalsIgnoreCase("Move"));
            if (!isMoveTable) continue;

            Elements rows = table.select("tbody tr, tr");
            for (Element row : rows) {
                Elements cells = row.select("td");
                if (cells.size() < 5) continue;

                String moveName = cells.get(0).text().trim();
                if (moveName.isEmpty() || moveName.equalsIgnoreCase("Move")) continue;

                names.add(moveName);
            }
        }

        return names;
    }

    // ─── 寶可夢名稱匹配 + 關聯建立 ──────────────────────────

    @Transactional
    protected int linkPokemonToMove(Move move, List<String> game8PokemonNames,
                                    Set<String> unmatchedCollector) {
        int linked = 0;
        for (String g8Name : game8PokemonNames) {
            Optional<Pokemon> pokemonOpt = matchPokemon(g8Name);

            if (pokemonOpt.isEmpty()) {
                unmatchedCollector.add(g8Name);
                continue;
            }

            Pokemon pokemon = pokemonOpt.get();
            Optional<PokemonMove> existing = pokemonMoveRepository.findByPokemonAndMove(pokemon, move);
            if (existing.isPresent()) continue;

            pokemonMoveRepository.save(new PokemonMove(pokemon, move, MoveSource.CHAMPIONS_GAME8, true));
            linked++;
            log.debug("    ✓ {} → {}", pokemon.getApiName(), move.getName());
        }
        return linked;
    }

    /**
     * 嘗試將 Game8 顯示的寶可夢名稱匹配到 DB 中的 Pokemon。
     * 策略：
     * 1. displayName 完全匹配
     * 2. 轉為 PokeAPI slug 後匹配 apiName
     * 3. 常見格式轉換（Mega X/Y、地區形態等）
     */
    private Optional<Pokemon> matchPokemon(String game8Name) {
        Optional<Pokemon> byDisplay = pokemonRepository.findByDisplayName(game8Name);
        if (byDisplay.isPresent()) return byDisplay;

        String slug = PokeApiSlugResolver.resolve(game8Name);
        if (slug != null && !slug.isBlank()) {
            Optional<Pokemon> byApi = pokemonRepository.findByApiName(slug);
            if (byApi.isPresent()) return byApi;
        }

        String manualSlug = manualNameToSlug(game8Name);
        if (manualSlug != null) {
            return pokemonRepository.findByApiName(manualSlug);
        }

        return Optional.empty();
    }

    /**
     * Game8 特有的命名格式手動轉換。
     */
    private static String manualNameToSlug(String name) {
        if (name == null) return null;

        // Paldean Tauros breeds: "Paldean Tauros (Aqua Breed)" → "tauros-paldea-aqua-breed"
        if (name.startsWith("Paldean Tauros")) {
            if (name.contains("Aqua")) return "tauros-paldea-aqua-breed";
            if (name.contains("Blaze")) return "tauros-paldea-blaze-breed";
            if (name.contains("Combat")) return "tauros-paldea-combat-breed";
            return "tauros-paldea-combat-breed";
        }

        // "{Form} Form Lycanroc" → "lycanroc-{form}"
        if (name.endsWith("Lycanroc") && name.contains("Form")) {
            if (name.contains("Midday")) return "lycanroc-midday";
            if (name.contains("Midnight")) return "lycanroc-midnight";
            if (name.contains("Dusk")) return "lycanroc-dusk";
        }

        // "Eternal Flower Floette" → "floette-eternal"
        if (name.contains("Eternal") && name.contains("Floette")) return "floette-eternal";

        // "Palafin (Hero Form)" / "Palafin (Zero Form)"
        if (name.startsWith("Palafin")) {
            return name.contains("Hero") ? "palafin-hero" : "palafin-zero";
        }

        // "Morpeko (Full Belly Mode)" → "morpeko-full-belly"
        if (name.startsWith("Morpeko")) return "morpeko-full-belly";

        // "Maushold (Family of Four/Three)" → "maushold-family-of-four"（DB 只有一筆）
        if (name.startsWith("Maushold")) return "maushold-family-of-four";

        // "Aegislash (Blade Forme)" → DB 只有 Shield 形態
        if (name.contains("Aegislash") && name.contains("Blade")) return "aegislash-shield";

        // "Mega Meowstic (Male/Female)" → "meowstic-mega"
        if (name.startsWith("Mega Meowstic")) return "meowstic-mega";

        if (name.startsWith("Mega ") && name.endsWith(" X")) {
            return RosterSlugUtils.toSlug(name.replace("Mega ", "").replace(" X", "")) + "-mega-x";
        }
        if (name.startsWith("Mega ") && name.endsWith(" Y")) {
            return RosterSlugUtils.toSlug(name.replace("Mega ", "").replace(" Y", "")) + "-mega-y";
        }
        if (name.startsWith("Mega ")) {
            return RosterSlugUtils.toSlug(name.replace("Mega ", "")) + "-mega";
        }

        if (name.contains("(Alolan Form)") || name.startsWith("Alolan ")) {
            String base = name.replace("(Alolan Form)", "").replace("Alolan ", "").trim();
            return RosterSlugUtils.toSlug(base) + "-alola";
        }
        if (name.contains("(Galarian Form)") || name.startsWith("Galarian ")) {
            String base = name.replace("(Galarian Form)", "").replace("Galarian ", "").trim();
            return RosterSlugUtils.toSlug(base) + "-galar";
        }
        if (name.contains("(Hisuian Form)") || name.startsWith("Hisuian ")) {
            String base = name.replace("(Hisuian Form)", "").replace("Hisuian ", "").trim();
            return RosterSlugUtils.toSlug(base) + "-hisui";
        }
        if (name.contains("(Paldean Form)") || name.startsWith("Paldean ")) {
            String base = name.replace("(Paldean Form)", "").replace("Paldean ", "").trim();
            return RosterSlugUtils.toSlug(base) + "-paldea";
        }

        return null;
    }

    // ─── 更新工具 ────────────────────────────────────────────

    static boolean isPlaceholder(String text) {
        return text == null || text.strip().replaceAll("[—–\\-－?？無无]", "").isEmpty();
    }

    private boolean applyMoveUpdates(Move move, String displayName, PokemonType type,
                                     MoveCategory category, Integer power, Integer accuracy, int pp,
                                     String desc, String game8Url) {
        boolean changed = false;
        if (!move.getDisplayName().equals(displayName)) {
            move.setDisplayName(displayName);
            changed = true;
        }
        if (move.getType() == null || !move.getType().getId().equals(type.getId())) {
            move.setType(type);
            changed = true;
        }
        if (move.getCategory() != category) {
            move.setCategory(category);
            changed = true;
        }
        if (!Objects.equals(move.getPower(), power)) {
            move.setPower(power);
            changed = true;
        }
        if (!Objects.equals(move.getAccuracy(), accuracy)) {
            move.setAccuracy(accuracy);
            changed = true;
        }
        if (move.getPp() != pp) {
            move.setPp(pp);
            changed = true;
        }
        // Game8 部分招式只給「—」佔位，不要拿來蓋掉既有說明
        if (desc != null && !isPlaceholder(desc) && !desc.equals(move.getDescription())) {
            move.setDescription(desc);
            changed = true;
        }
        if (game8Url != null && !game8Url.equals(move.getGame8Url())) {
            move.setGame8Url(game8Url);
            changed = true;
        }
        return changed;
    }

    // ─── 通用工具 ────────────────────────────────────────────

    private Document fetchDocument(String url) {
        try {
            return Jsoup.connect(url)
                    .timeout(timeoutMs)
                    .userAgent("Mozilla/5.0 (PokéChampions-Backend)")
                    .get();
        } catch (IOException e) {
            throw new RuntimeException("無法連線: " + url, e);
        }
    }

    private static MoveCategory parseCategory(String raw) {
        if (raw == null) return null;
        return switch (raw.trim().toUpperCase()) {
            case "PHYSICAL" -> MoveCategory.PHYSICAL;
            case "SPECIAL" -> MoveCategory.SPECIAL;
            case "STATUS" -> MoveCategory.STATUS;
            default -> null;
        };
    }

    private static Integer parseIntOrNull(String raw) {
        if (raw == null || raw.isBlank() || raw.equals("-") || raw.equals("—")) return null;
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static int parseIntOrZero(String raw) {
        Integer val = parseIntOrNull(raw);
        return val != null ? val : 0;
    }

    private static String labelFromCell(Element cell) {
        Element image = cell.selectFirst("img[alt]");
        String label = image != null ? image.attr("alt") : cell.text();
        return label.replaceFirst("\\s+Type Moves$", "").trim();
    }

    private static String truncate(String s, int maxLen) {
        return s.length() <= maxLen ? s : s.substring(0, maxLen);
    }

    private record MovePokemonKey(Long pokemonId, Long moveId) {}

    private record MoveDetailResult(Move move, Integer accuracy, List<String> pokemonNames, String error) {}

    private static final class PokemonLookup {
        private final Map<String, Pokemon> byDisplayName;
        private final Map<String, Pokemon> byApiName;

        private PokemonLookup(Map<String, Pokemon> byDisplayName, Map<String, Pokemon> byApiName) {
            this.byDisplayName = byDisplayName;
            this.byApiName = byApiName;
        }

        static PokemonLookup from(List<Pokemon> pokemon) {
            Map<String, Pokemon> byDisplay = new HashMap<>();
            Map<String, Pokemon> byApi = new HashMap<>();
            for (Pokemon entry : pokemon) {
                byDisplay.put(entry.getDisplayName(), entry);
                byApi.put(entry.getApiName(), entry);
            }
            return new PokemonLookup(byDisplay, byApi);
        }

        Pokemon resolve(String game8Name) {
            Pokemon direct = byDisplayName.get(game8Name);
            if (direct != null) return direct;

            String slug = PokeApiSlugResolver.resolve(game8Name);
            if (slug != null && !slug.isBlank()) {
                Pokemon bySlug = byApiName.get(slug);
                if (bySlug != null) return bySlug;
            }
            String manualSlug = manualNameToSlug(game8Name);
            return manualSlug == null ? null : byApiName.get(manualSlug);
        }
    }

    private static final class MoveDetailRateLimiter {
        private final long minIntervalMs;
        private long nextAllowedAt;

        private MoveDetailRateLimiter(long minIntervalMs) {
            this.minIntervalMs = Math.max(0, minIntervalMs);
        }

        synchronized void acquire() throws InterruptedException {
            long now = System.currentTimeMillis();
            long waitMs = nextAllowedAt - now;
            if (waitMs > 0) Thread.sleep(waitMs);
            nextAllowedAt = System.currentTimeMillis() + minIntervalMs;
        }
    }

    // ─── DTO ────────────────────────────────────────────────────

    public record MoveSyncReport(int totalParsed, int created, int updated, int failed) {}

    public record LocalizedNameSyncReport(
            int total,
            int updated,
            int skipped,
            int notFound,
            List<String> failedMoves
    ) {}

    public record TranslationReport(
            int total,
            int translated,
            int skipped,
            int failed,
            List<String> failedMoves
    ) {}

    public record PokemonMoveSyncReport(
            int totalMoves,
            int processed,
            int linked,
            int skipped,
            int failed,
            List<String> unmatchedPokemon,
            long elapsedMs,
            String mode
    ) {}

    public record MoveLearnerSyncProgress(
            int total,
            int completed,
            int linked,
            int failed
    ) {}

    public record PokemonDetailMoveSyncReport(
            String apiName,
            int totalParsed,
            int linked,
            int skipped,
            List<String> notFoundMoves
    ) {}

    public record RosterDeltaMoveSyncReport(
            int totalPokemon,
            int linked,
            int failed,
            long elapsedMs,
            List<PokemonDetailMoveSyncReport> pokemon
    ) {}

    private record RawMoveEntry(
            String displayName,
            String typeName,
            String category,
            String power,
            String accuracy,
            String pp,
            String description,
            String game8Url
    ) {}

    public enum MoveLearnerSyncMode {
        MISSING,
        REFRESH,
        ROSTER_DELTA
    }
}
