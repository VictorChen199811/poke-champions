package com.pokechampions.backend.smogon;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.pokechampions.backend.battledata.BattleDataSpeciesMapper;
import com.pokechampions.backend.metaroll.MetaRollParser;
import com.pokechampions.backend.repository.PokemonRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 全環境招式使用率：讀 Smogon 每月公開統計（https://www.smogon.com/stats/）的 chaos JSON，
 * 把每隻寶可夢的加權招式數加總，得到「攜帶此招式的寶可夢比例」。
 * <p>
 * 資料是 Pokémon Showdown 上 Champions 格式的對戰（不是遊戲內積分），每月初更新一次。
 * 結果只放記憶體快取，不寫資料庫；啟動後背景預熱，之後每天重新檢查有沒有新月份。
 */
@Service
public class SmogonMoveUsageService {

    private static final Logger log = LoggerFactory.getLogger(SmogonMoveUsageService.class);

    private static final Pattern MONTH_DIR = Pattern.compile("href=\"(\\d{4}-\\d{2})/\"");
    /** 雙打：gen9championsvgc2026regmc-1630.json（排除 bo3 版本） */
    private static final Pattern DOUBLES_FILE = Pattern.compile("href=\"(gen9championsvgc(\\d{4})reg([a-z]+)-(\\d+)\\.json)\"");
    /** 單打：gen9championsbssregmc-1630.json */
    private static final Pattern SINGLES_FILE = Pattern.compile("href=\"(gen9championsbssreg([a-z]+)-(\\d+)\\.json)\"");
    private static final int MONTHS_TO_SCAN = 3;
    private static final Duration CACHE_TTL = Duration.ofHours(24);

    private final RestClient restClient;
    private final String baseUrl;
    private final int rating;
    private final boolean warmOnStartup;
    private final PokemonRepository pokemonRepository;
    private final Map<String, Snapshot> cache = new ConcurrentHashMap<>();

    public SmogonMoveUsageService(
            PokemonRepository pokemonRepository,
            @Value("${smogon.stats.base-url:https://www.smogon.com/stats}") String baseUrl,
            @Value("${smogon.stats.rating:1630}") int rating,
            @Value("${smogon.stats.timeout-ms:60000}") int timeoutMs,
            @Value("${smogon.stats.warm-on-startup:true}") boolean warmOnStartup,
            @Value("${smogon.stats.user-agent:PokeChampions/1.0 (+https://victorpoke-champions.com; move-usage)}") String userAgent) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Math.min(timeoutMs, 15000));
        factory.setReadTimeout(timeoutMs);
        this.restClient = RestClient.builder()
                .requestFactory(factory)
                .defaultHeader("User-Agent", userAgent)
                .build();
        this.pokemonRepository = pokemonRepository;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.rating = rating;
        this.warmOnStartup = warmOnStartup;
    }

    public record MoveUsage(String moveId, double weight, double rate) {}

    public record Snapshot(
            String battleMode,
            String month,
            String formatId,
            int rating,
            long battles,
            double totalPokemonWeight,
            String sourceUrl,
            List<MoveUsage> moves,
            Map<String, List<SmogonSpreads.Spread>> singlesSpreads,
            Instant fetchedAt) {}

    /** 取得指定模式（single / double）的最新招式使用率；快取 24 小時。 */
    public Snapshot get(String battleMode) throws IOException {
        String mode = "single".equals(battleMode) ? "single" : "double";
        Snapshot cached = cache.get(mode);
        if (cached != null && cached.fetchedAt().plus(CACHE_TTL).isAfter(Instant.now())) {
            return cached;
        }
        synchronized (this) {
            cached = cache.get(mode);
            if (cached != null && cached.fetchedAt().plus(CACHE_TTL).isAfter(Instant.now())) {
                return cached;
            }
            try {
                Snapshot fresh = load(mode);
                cache.put(mode, fresh);
                return fresh;
            } catch (IOException | RuntimeException e) {
                if (cached != null) {
                    log.warn("Smogon 招式使用率更新失敗，沿用舊快取 ({}): {}", mode, e.getMessage());
                    return cached;
                }
                throw e instanceof IOException io ? io : new IOException(e.getMessage(), e);
            }
        }
    }

    @EventListener(ApplicationReadyEvent.class)
    public void warmUp() {
        if (!warmOnStartup) return;
        Thread t = new Thread(this::refreshAll, "smogon-move-usage-warmup");
        t.setDaemon(true);
        t.start();
    }

    /** 每天台北 06:10 重新檢查（新月份的統計通常在月初幾天內出現）。 */
    @Scheduled(cron = "0 10 6 * * *", zone = "Asia/Taipei")
    public void refreshAll() {
        for (String mode : List.of("double", "single")) {
            try {
                cache.remove(mode);
                get(mode);
            } catch (Exception e) {
                log.warn("Smogon 招式使用率預熱失敗 ({}): {}", mode, e.getMessage());
            }
        }
    }

    private Snapshot load(String mode) throws IOException {
        String index = fetchText(baseUrl + "/");
        List<String> months = new ArrayList<>();
        Matcher m = MONTH_DIR.matcher(index);
        while (m.find()) months.add(m.group(1));
        months.sort(Comparator.reverseOrder());
        if (months.isEmpty()) throw new IOException("Smogon stats 索引沒有月份資料夾");

        for (String month : months.subList(0, Math.min(MONTHS_TO_SCAN, months.size()))) {
            String chaosIndex;
            try {
                chaosIndex = fetchText(baseUrl + "/" + month + "/chaos/");
            } catch (Exception e) {
                log.debug("略過 {}：{}", month, e.getMessage());
                continue;
            }
            String file = pickFile(chaosIndex, mode, rating);
            if (file == null) continue;
            String url = baseUrl + "/" + month + "/chaos/" + file;
            long started = System.currentTimeMillis();
            BattleDataSpeciesMapper mapper = new BattleDataSpeciesMapper();
            if ("single".equals(mode)) mapper.reload(pokemonRepository.findAll());
            Snapshot snap = restClient.get().uri(url).exchange((req, res) -> {
                if (!res.getStatusCode().is2xxSuccessful()) {
                    throw new IOException("Smogon chaos 回應 " + res.getStatusCode() + ": " + url);
                }
                try (InputStream in = res.getBody()) {
                    return parseChaos(in, mode, month, file.replaceAll("-\\d+\\.json$", ""), rating, url, mapper);
                }
            });
            log.info("Smogon 招式使用率已載入 {} {} ({} 招, {} 場, {} ms)", mode, file,
                    snap.moves().size(), snap.battles(), System.currentTimeMillis() - started);
            return snap;
        }
        throw new IOException("最近 " + MONTHS_TO_SCAN + " 個月找不到 Champions " + mode + " 的 Smogon 統計");
    }

    /** 在 chaos 目錄裡挑出指定評分門檻、規則代號最新的檔案。 */
    static String pickFile(String chaosIndexHtml, String mode, int rating) {
        Pattern p = "single".equals(mode) ? SINGLES_FILE : DOUBLES_FILE;
        Matcher m = p.matcher(chaosIndexHtml);
        String best = null;
        String bestKey = null;
        while (m.find()) {
            String file = m.group(1);
            String key;
            int fileRating;
            if ("single".equals(mode)) {
                key = String.format("%4s", m.group(2));
                fileRating = Integer.parseInt(m.group(3));
            } else {
                key = m.group(2) + String.format("%4s", m.group(3));
                fileRating = Integer.parseInt(m.group(4));
            }
            if (fileRating != rating) continue;
            if (bestKey == null || key.compareTo(bestKey) > 0) {
                bestKey = key;
                best = file;
            }
        }
        return best;
    }

    /**
     * 串流解析 chaos JSON：每隻寶可夢的加權數取其 Abilities 合計，招式取 Moves 物件（略過空白招式 ""）。
     * 檔案可能有數十 MB，所以不整份載入成樹。
     */
    static Snapshot parseChaos(InputStream in, String mode, String month, String formatId, int rating, String url,
                               BattleDataSpeciesMapper mapper)
            throws IOException {
        Map<String, Double> moveWeights = new HashMap<>();
        Map<String, List<SmogonSpreads.Spread>> singlesSpreads = new HashMap<>();
        double totalWeight = 0;
        long battles = 0;
        try (JsonParser p = new JsonFactory().createParser(in)) {
            expect(p.nextToken(), JsonToken.START_OBJECT);
            while (p.nextToken() == JsonToken.FIELD_NAME) {
                String top = p.currentName();
                p.nextToken();
                if ("info".equals(top) && p.currentToken() == JsonToken.START_OBJECT) {
                    while (p.nextToken() == JsonToken.FIELD_NAME) {
                        String k = p.currentName();
                        p.nextToken();
                        if ("number of battles".equals(k) && p.currentToken().isNumeric()) {
                            battles = p.getLongValue();
                        } else {
                            p.skipChildren();
                        }
                    }
                } else if ("data".equals(top) && p.currentToken() == JsonToken.START_OBJECT) {
                    while (p.nextToken() == JsonToken.FIELD_NAME) {
                        String species = p.currentName();
                        p.nextToken(); // species object
                        if (p.currentToken() != JsonToken.START_OBJECT) {
                            p.skipChildren();
                            continue;
                        }
                        while (p.nextToken() == JsonToken.FIELD_NAME) {
                            String section = p.currentName();
                            p.nextToken();
                            if ("Abilities".equals(section) && p.currentToken() == JsonToken.START_OBJECT) {
                                while (p.nextToken() == JsonToken.FIELD_NAME) {
                                    p.nextToken();
                                    totalWeight += p.getValueAsDouble(0);
                                }
                            } else if ("single".equals(mode) && "Spreads".equals(section)
                                    && p.currentToken() == JsonToken.START_OBJECT) {
                                String slug = MetaRollParser.idFromName(species);
                                String mapped = mapper.map(slug);
                                singlesSpreads.put(mapped != null ? mapped : slug, SmogonSpreads.read(p));
                            } else if ("Moves".equals(section) && p.currentToken() == JsonToken.START_OBJECT) {
                                while (p.nextToken() == JsonToken.FIELD_NAME) {
                                    String move = p.currentName();
                                    p.nextToken();
                                    double w = p.getValueAsDouble(0);
                                    if (move == null || move.isBlank() || w <= 0) continue;
                                    moveWeights.merge(move, w, Double::sum);
                                }
                            } else {
                                p.skipChildren();
                            }
                        }
                    }
                } else {
                    p.skipChildren();
                }
            }
        }
        final double total = totalWeight;
        List<MoveUsage> moves = moveWeights.entrySet().stream()
                .map(e -> new MoveUsage(e.getKey(), e.getValue(), total > 0 ? Math.min(1.0, e.getValue() / total) : 0))
                .sorted(Comparator.comparingDouble(MoveUsage::weight).reversed())
                .toList();
        return new Snapshot(mode, month, formatId, rating, battles, total, url, moves, Map.copyOf(singlesSpreads), Instant.now());
    }

    private static void expect(JsonToken actual, JsonToken expected) throws IOException {
        if (actual != expected) throw new IOException("Smogon chaos JSON 格式不符：預期 " + expected + " 實際 " + actual);
    }

    private String fetchText(String url) throws IOException {
        String body = restClient.get().uri(url).retrieve().body(String.class);
        if (body == null || body.isBlank()) throw new IOException("Smogon 回傳空白: " + url);
        return body;
    }
}
