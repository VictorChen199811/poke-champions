package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.entity.OpggRankedSpecies;
import com.pokechampions.backend.opgg.OpggBattleMode;
import com.pokechampions.backend.opgg.OpggClient;
import com.pokechampions.backend.opgg.OpggPokedexPage;
import com.pokechampions.backend.opgg.OpggRankingRow;
import com.pokechampions.backend.opgg.OpggSpeciesDetail;
import com.pokechampions.backend.opgg.OpggSpeciesNormalizer;
import com.pokechampions.backend.opgg.OpggSsrFlightParser;
import com.pokechampions.backend.opgg.OpggTierPage;
import com.pokechampions.backend.opgg.OpggUsageEntry;
import com.pokechampions.backend.repository.OpggRankedSnapshotRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

@Service
public class OpggRankedSyncService {

    private static final Logger log = LoggerFactory.getLogger(OpggRankedSyncService.class);

    private final OpggClient client;
    private final OpggSsrFlightParser parser;
    private final OpggSpeciesNormalizer normalizer = new OpggSpeciesNormalizer();
    private final OpggRankedSnapshotRepository snapshotRepository;
    private final PokemonRepository pokemonRepository;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;

    private final int minRankedCount;
    private final int detailTopN;
    private final Duration detailTtl;
    private final long requestDelayMs;
    private final int dailyBudget;
    private final int maxConsecutiveFailures;

    private final Object lock = new Object();
    private final AtomicInteger requestsToday = new AtomicInteger();
    private volatile LocalDate budgetDay = LocalDate.now(ZoneId.of("Asia/Taipei"));
    private volatile int consecutiveFailures = 0;
    private volatile boolean circuitOpen = false;

    public OpggRankedSyncService(
            OpggClient client,
            ObjectMapper objectMapper,
            OpggRankedSnapshotRepository snapshotRepository,
            PokemonRepository pokemonRepository,
            PlatformTransactionManager transactionManager,
            @Value("${opgg.min-ranked-count:50}") int minRankedCount,
            @Value("${opgg.detail-top-n:30}") int detailTopN,
            @Value("${opgg.detail-ttl-hours:24}") int detailTtlHours,
            @Value("${opgg.request-delay-ms:1500}") long requestDelayMs,
            @Value("${opgg.daily-request-budget:80}") int dailyBudget,
            @Value("${opgg.max-consecutive-failures:3}") int maxConsecutiveFailures
    ) {
        this.client = client;
        this.objectMapper = objectMapper;
        this.parser = new OpggSsrFlightParser(objectMapper);
        this.snapshotRepository = snapshotRepository;
        this.pokemonRepository = pokemonRepository;
        this.tx = new TransactionTemplate(transactionManager);
        this.minRankedCount = Math.max(minRankedCount, 1);
        this.detailTopN = Math.max(detailTopN, 0);
        this.detailTtl = Duration.ofHours(Math.max(detailTtlHours, 1));
        this.requestDelayMs = Math.max(requestDelayMs, 0);
        this.dailyBudget = Math.max(dailyBudget, 4);
        this.maxConsecutiveFailures = Math.max(maxConsecutiveFailures, 1);
    }

    public SyncResult syncBothModes() {
        return syncBothModes(false);
    }

    public SyncResult syncBothModes(boolean forceDetails) {
        synchronized (lock) {
            if (circuitOpen) {
                return SyncResult.failed("circuit-open", "連續失敗已熔斷，保留既有快照");
            }
            try {
                normalizer.reload(pokemonRepository.findAll());
                Map<OpggBattleMode, OpggTierPage> tiers = new EnumMap<>(OpggBattleMode.class);
                for (OpggBattleMode mode : OpggBattleMode.values()) {
                    String html = fetchWithGuard(() -> client.fetchTierHtml(mode));
                    OpggTierPage page = parser.parseTier(html, mode);
                    if (page.rankedCount() < minRankedCount) {
                        throw new IllegalStateException(
                                "tier 筆數不足 mode=" + mode.apiValue() + " count=" + page.rankedCount());
                    }
                    tiers.put(mode, page);
                }

                Map<String, OpggPokedexPage> details = loadDetails(tiers, forceDetails);
                Instant now = Instant.now();
                List<OpggRankedSnapshot> published = new ArrayList<>();
                List<String> warnings = new ArrayList<>();
                for (OpggBattleMode mode : OpggBattleMode.values()) {
                    OpggRankedSnapshot snap = tx.execute(status ->
                            persistMode(mode, tiers.get(mode), details, now, warnings));
                    if (snap == null) {
                        throw new IllegalStateException("無法寫入 OP.GG 快照 mode=" + mode.apiValue());
                    }
                    published.add(snap);
                }
                consecutiveFailures = 0;
                circuitOpen = false;
                return SyncResult.ok(published, requestsToday.get(), warnings);
            } catch (Exception e) {
                consecutiveFailures++;
                if (consecutiveFailures >= maxConsecutiveFailures) {
                    circuitOpen = true;
                }
                log.warn("OP.GG 同步失敗，保留既有快照: {}", e.getMessage());
                return SyncResult.failed(e.getClass().getSimpleName(), e.getMessage());
            }
        }
    }

    public Optional<OpggRankedSnapshot> refreshSpeciesDetail(OpggBattleMode mode, String speciesOrKey) {
        synchronized (lock) {
            if (circuitOpen) {
                return Optional.empty();
            }
            try {
                normalizer.reload(pokemonRepository.findAll());
                OpggRankedSnapshot snap = snapshotRepository
                        .findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(mode.apiValue())
                        .orElse(null);
                if (snap == null) {
                    return Optional.empty();
                }
                OpggRankedSpecies target = snap.getSpecies().stream()
                        .filter(s -> matchesSpecies(s, speciesOrKey))
                        .findFirst()
                        .orElse(null);
                if (target == null) {
                    return Optional.of(snap);
                }
                if (hasFreshDetail(target, Instant.now()) && hasJson(target.getMovesJson())) {
                    return Optional.of(snap);
                }
                OpggPokedexPage page = parser.parsePokedex(
                        fetchWithGuard(() -> client.fetchPokedexHtml(target.getSourceKey())),
                        target.getSourceKey()
                );
                applyDetail(target, page.detailsByMode().get(mode), Instant.now());
                tx.executeWithoutResult(status -> snapshotRepository.save(snap));
                consecutiveFailures = 0;
                return Optional.of(snap);
            } catch (Exception e) {
                consecutiveFailures++;
                if (consecutiveFailures >= maxConsecutiveFailures) {
                    circuitOpen = true;
                }
                log.warn("OP.GG 單筆補抓失敗: {}", e.getMessage());
                return snapshotRepository.findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(mode.apiValue());
            }
        }
    }

    public Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("circuitOpen", circuitOpen);
        out.put("consecutiveFailures", consecutiveFailures);
        out.put("requestsToday", requestsToday.get());
        out.put("dailyBudget", dailyBudget);
        out.put("detailTopN", detailTopN);
        out.put("minRankedCount", minRankedCount);
        return out;
    }

    OpggRankedSnapshot persistMode(
            OpggBattleMode mode,
            OpggTierPage page,
            Map<String, OpggPokedexPage> details,
            Instant now,
            List<String> warnings
    ) {
        snapshotRepository.unpublishMode(mode.apiValue());
        OpggRankedSnapshot snap = new OpggRankedSnapshot();
        snap.setBattleMode(mode.apiValue());
        snap.setSeason(page.season());
        snap.setComparisonSeason(page.comparisonSeason());
        snap.setSourceUpdatedAt(page.sourceUpdatedAt());
        snap.setRankedCount(page.rankedCount());
        snap.setComputedAt(now);
        snap.setPublished(true);

        Set<String> unknown = new LinkedHashSet<>();
        for (OpggRankingRow row : page.rankings()) {
            OpggSpeciesNormalizer.NormalizeResult mapped = normalizer.normalize(row.sourceKey());
            if (mapped.unknown()) {
                unknown.add(mapped.sourceKey());
            }
            OpggRankedSpecies species = new OpggRankedSpecies();
            species.setSnapshot(snap);
            species.setSpeciesId(mapped.speciesId());
            species.setSourceKey(row.sourceKey());
            species.setRank(row.rank());
            species.setRankChange(row.rankChange());
            species.setRankScore(row.rankScore());
            species.setNew(row.isNew());
            OpggPokedexPage pokedex = details.get(row.sourceKey());
            if (pokedex != null) {
                applyDetail(species, pokedex.detailsByMode().get(mode), now);
            }
            snap.getSpecies().add(species);
        }
        if (!unknown.isEmpty()) {
            warnings.add(mode.apiValue() + ":unknown-slugs=" + unknown.size());
        }
        try {
            snap.setWarningsJson(objectMapper.writeValueAsString(Map.of(
                    "unknownSlugs", unknown,
                    "mode", mode.apiValue()
            )));
        } catch (JsonProcessingException ignored) {
            snap.setWarningsJson("[]");
        }
        return snapshotRepository.save(snap);
    }

    private Map<String, OpggPokedexPage> loadDetails(
            Map<OpggBattleMode, OpggTierPage> tiers,
            boolean forceDetails
    ) throws Exception {
        Map<String, OpggPokedexPage> cached = new LinkedHashMap<>();
        Instant now = Instant.now();
        Map<String, OpggRankedSpecies> previousByModeKey = previousDetailsByModeAndSourceKey();
        Set<String> wanted = new LinkedHashSet<>();
        for (OpggBattleMode mode : OpggBattleMode.values()) {
            tiers.get(mode).rankings().stream()
                    .sorted(Comparator.comparingInt(OpggRankingRow::rank))
                    .limit(detailTopN)
                    .forEach(row -> wanted.add(row.sourceKey()));
        }
        for (String key : wanted) {
            OpggRankedSpecies prevSingle = previousByModeKey.get(detailCacheKey(OpggBattleMode.SINGLE, key));
            OpggRankedSpecies prevDouble = previousByModeKey.get(detailCacheKey(OpggBattleMode.DOUBLE, key));
            boolean reuse = !forceDetails
                    && hasFreshDetail(prevSingle, now) && hasJson(prevSingle == null ? null : prevSingle.getMovesJson())
                    && hasFreshDetail(prevDouble, now) && hasJson(prevDouble == null ? null : prevDouble.getMovesJson());
            if (reuse) {
                cached.put(key, fromPrevious(key, prevSingle, prevDouble));
                continue;
            }
            OpggPokedexPage page = parser.parsePokedex(
                    fetchWithGuard(() -> client.fetchPokedexHtml(key)),
                    key
            );
            if (page.detailsByMode().values().stream().noneMatch(OpggSpeciesDetail::hasDistributions)) {
                throw new IllegalStateException("pokedex 缺少招式/道具分布: " + key);
            }
            cached.put(key, page);
        }
        return cached;
    }

    private Map<String, OpggRankedSpecies> previousDetailsByModeAndSourceKey() {
        Map<String, OpggRankedSpecies> out = new LinkedHashMap<>();
        for (OpggBattleMode mode : OpggBattleMode.values()) {
            snapshotRepository.findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(mode.apiValue())
                    .ifPresent(snap -> {
                        for (OpggRankedSpecies row : snap.getSpecies()) {
                            if (row.getSourceKey() != null) {
                                out.putIfAbsent(detailCacheKey(mode, row.getSourceKey()), row);
                            }
                        }
                    });
        }
        return out;
    }

    private OpggPokedexPage fromPrevious(String key, OpggRankedSpecies single, OpggRankedSpecies dbl) {
        Map<OpggBattleMode, OpggSpeciesDetail> details = new EnumMap<>(OpggBattleMode.class);
        details.put(OpggBattleMode.SINGLE, single == null ? OpggSpeciesDetail.empty(key) : toDetail(single, key));
        details.put(OpggBattleMode.DOUBLE, dbl == null ? OpggSpeciesDetail.empty(key) : toDetail(dbl, key));
        return new OpggPokedexPage(key, details);
    }

    private static String detailCacheKey(OpggBattleMode mode, String sourceKey) {
        return mode.apiValue() + "|" + sourceKey;
    }

    private OpggSpeciesDetail toDetail(OpggRankedSpecies row, String key) {
        return new OpggSpeciesDetail(
                key,
                readEntries(row.getMovesJson()),
                readEntries(row.getItemsJson()),
                readEntries(row.getAbilitiesJson()),
                readEntries(row.getTeammatesJson())
        );
    }

    private void applyDetail(OpggRankedSpecies species, OpggSpeciesDetail detail, Instant now) {
        if (detail == null) {
            return;
        }
        species.setMovesJson(writeEntries(detail.moves()));
        species.setItemsJson(writeEntries(detail.items()));
        species.setAbilitiesJson(writeEntries(detail.abilities()));
        species.setTeammatesJson(writeEntries(detail.teammates()));
        species.setDetailFetched(detail.hasDistributions());
        species.setDetailFetchedAt(now);
    }

    private List<OpggUsageEntry> readEntries(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(
                    json,
                    objectMapper.getTypeFactory().constructCollectionType(List.class, OpggUsageEntry.class)
            );
        } catch (Exception e) {
            return List.of();
        }
    }

    private String writeEntries(List<OpggUsageEntry> entries) {
        try {
            return objectMapper.writeValueAsString(entries == null ? List.of() : entries);
        } catch (JsonProcessingException e) {
            return "[]";
        }
    }

    private boolean hasFreshDetail(OpggRankedSpecies row, Instant now) {
        if (row == null || !row.isDetailFetched() || row.getDetailFetchedAt() == null) {
            return false;
        }
        return Duration.between(row.getDetailFetchedAt(), now).compareTo(detailTtl) < 0;
    }

    private static boolean hasJson(String json) {
        return json != null && json.length() > 2;
    }

    private static boolean matchesSpecies(OpggRankedSpecies row, String raw) {
        String needle = OpggSpeciesNormalizer.normalizeToken(raw);
        return needle.equalsIgnoreCase(row.getSpeciesId()) || needle.equalsIgnoreCase(row.getSourceKey());
    }

    private String fetchWithGuard(ThrowingSupplier<String> supplier) throws Exception {
        resetBudgetIfNeeded();
        if (requestsToday.incrementAndGet() > dailyBudget) {
            requestsToday.decrementAndGet();
            throw new IllegalStateException("已達 OP.GG 每日請求預算 " + dailyBudget);
        }
        if (requestDelayMs > 0) {
            try {
                Thread.sleep(requestDelayMs);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw e;
            }
        }
        String body = supplier.get();
        if (body == null || body.isBlank()) {
            throw new IllegalStateException("OP.GG 回傳空白 HTML");
        }
        return body;
    }

    private void resetBudgetIfNeeded() {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Taipei"));
        if (!today.equals(budgetDay)) {
            budgetDay = today;
            requestsToday.set(0);
            circuitOpen = false;
            consecutiveFailures = 0;
        }
    }

    @FunctionalInterface
    private interface ThrowingSupplier<T> {
        T get() throws Exception;
    }

    public record SyncResult(
            boolean ok,
            String errorCode,
            String message,
            List<Map<String, Object>> snapshots,
            int requestsUsed,
            List<String> warnings
    ) {
        static SyncResult ok(List<OpggRankedSnapshot> snaps, int requestsUsed, List<String> warnings) {
            List<Map<String, Object>> rows = snaps.stream().map(s -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", s.getId());
                m.put("battleMode", s.getBattleMode());
                m.put("season", s.getSeason());
                m.put("rankedCount", s.getRankedCount());
                m.put("sourceUpdatedAt", s.getSourceUpdatedAt());
                m.put("computedAt", s.getComputedAt());
                return m;
            }).toList();
            return new SyncResult(true, null, null, rows, requestsUsed, warnings);
        }

        static SyncResult failed(String code, String message) {
            return new SyncResult(false, code, message, List.of(), 0, List.of());
        }

        public Map<String, Object> toMap() {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", ok);
            out.put("errorCode", errorCode);
            out.put("message", message);
            out.put("snapshots", snapshots);
            out.put("requestsUsed", requestsUsed);
            out.put("warnings", warnings);
            return out;
        }
    }
}
