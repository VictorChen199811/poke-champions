package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.battledata.BattleDataClient;
import com.pokechampions.backend.battledata.BattleDataFormat;
import com.pokechampions.backend.battledata.BattleDataParser;
import com.pokechampions.backend.battledata.BattleDataParser.RankingRow;
import com.pokechampions.backend.battledata.BattleDataParser.Rankings;
import com.pokechampions.backend.battledata.BattleDataParser.SpeciesUsage;
import com.pokechampions.backend.battledata.BattleDataSpeciesMapper;
import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.entity.OpggRankedSpecies;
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
import java.util.*;

/**
 * 從 Pokémon Champions Battle Data 公開 API 同步排位使用率，寫入與 OP.GG 相同的排位快照表
 * （{@code /api/meta/ranked} 直接讀取）。失敗時保留既有快照。
 */
@Service
public class BattleDataSyncService {

    public static final String SOURCE = "championsbattledata";

    private static final Logger log = LoggerFactory.getLogger(BattleDataSyncService.class);

    private final BattleDataClient client;
    private final OpggRankedSnapshotRepository snapshotRepository;
    private final PokemonRepository pokemonRepository;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;
    private final BattleDataSpeciesMapper mapper = new BattleDataSpeciesMapper();

    private final int detailTopN;
    private final long requestDelayMs;
    private final int minRankedCount;
    private final double maxDetailFailureRatio;
    private final Duration retention;

    private final Object lock = new Object();

    public BattleDataSyncService(
            BattleDataClient client,
            OpggRankedSnapshotRepository snapshotRepository,
            PokemonRepository pokemonRepository,
            ObjectMapper objectMapper,
            PlatformTransactionManager transactionManager,
            @Value("${battle-data.detail-top-n:50}") int detailTopN,
            @Value("${battle-data.request-delay-ms:1000}") long requestDelayMs,
            @Value("${battle-data.min-ranked-count:50}") int minRankedCount,
            @Value("${battle-data.max-detail-failure-ratio:0.2}") double maxDetailFailureRatio,
            @Value("${battle-data.retention-days:14}") int retentionDays
    ) {
        this.client = client;
        this.snapshotRepository = snapshotRepository;
        this.pokemonRepository = pokemonRepository;
        this.objectMapper = objectMapper;
        this.tx = new TransactionTemplate(transactionManager);
        this.detailTopN = Math.max(detailTopN, 0);
        this.requestDelayMs = Math.max(requestDelayMs, 0);
        this.minRankedCount = Math.max(minRankedCount, 1);
        this.maxDetailFailureRatio = Math.max(0, Math.min(maxDetailFailureRatio, 1));
        this.retention = Duration.ofDays(Math.max(retentionDays, 1));
    }

    public OpggRankedSyncService.SyncResult syncBothModes() {
        synchronized (lock) {
            RequestCounter counter = new RequestCounter();
            try {
                mapper.reload(pokemonRepository.findAll());

                Map<BattleDataFormat, Rankings> current = new EnumMap<>(BattleDataFormat.class);
                Map<BattleDataFormat, Map<String, Integer>> previousPositions = new EnumMap<>(BattleDataFormat.class);
                Map<String, String> slugByName = new HashMap<>();
                for (BattleDataFormat format : BattleDataFormat.values()) {
                    Rankings rankings = BattleDataParser.parseRankings(
                            counter.call(() -> client.fetchRankings(format, null)));
                    if (rankings.rows().size() < minRankedCount) {
                        throw new IllegalStateException("排名筆數不足 format=" + format.apiValue()
                                + " count=" + rankings.rows().size());
                    }
                    current.put(format, rankings);
                    rankings.rows().forEach(r -> slugByName.putIfAbsent(r.name(), r.slug()));
                    previousPositions.put(format, loadPreviousPositions(format, rankings, counter));
                }

                List<String> warnings = new ArrayList<>();
                Map<BattleDataFormat, Map<String, SpeciesUsage>> usage = new EnumMap<>(BattleDataFormat.class);
                for (BattleDataFormat format : BattleDataFormat.values()) {
                    usage.put(format, loadUsage(format, current.get(format), counter, warnings));
                }

                Instant now = Instant.now();
                List<OpggRankedSnapshot> published = new ArrayList<>();
                for (BattleDataFormat format : BattleDataFormat.values()) {
                    OpggRankedSnapshot snap = tx.execute(status -> persist(format, current.get(format),
                            previousPositions.get(format), usage.get(format), slugByName, now, warnings));
                    if (snap == null) {
                        throw new IllegalStateException("無法寫入快照 format=" + format.apiValue());
                    }
                    published.add(snap);
                }
                int purged = purgeExpired(now);
                if (purged > 0) warnings.add("purged-expired-snapshots=" + purged);
                log.info("Battle Data 同步完成: requests={}, warnings={}", counter.count, warnings);
                return OpggRankedSyncService.SyncResult.ok(published, counter.count, warnings);
            } catch (Exception e) {
                log.warn("Battle Data 同步失敗，保留既有快照: {}", e.getMessage());
                return OpggRankedSyncService.SyncResult.failed(e.getClass().getSimpleName(), e.getMessage());
            }
        }
    }

    private Map<String, Integer> loadPreviousPositions(BattleDataFormat format, Rankings rankings,
                                                       RequestCounter counter) {
        String previous = rankings.previousSeason();
        if (previous == null) return Map.of();
        try {
            Map<String, Integer> out = new HashMap<>();
            BattleDataParser.parseRankings(counter.call(() -> client.fetchRankings(format, previous)))
                    .rows().forEach(r -> out.put(r.slug(), r.position()));
            return out;
        } catch (Exception e) {
            log.warn("無法取得上一季排名 format={} season={}: {}", format.apiValue(), previous, e.getMessage());
            return Map.of();
        }
    }

    private Map<String, SpeciesUsage> loadUsage(BattleDataFormat format, Rankings rankings,
                                                 RequestCounter counter, List<String> warnings) throws Exception {
        List<RankingRow> top = rankings.rows().stream().limit(detailTopN).toList();
        Map<String, SpeciesUsage> out = new LinkedHashMap<>();
        List<String> failed = new ArrayList<>();
        for (RankingRow row : top) {
            try {
                SpeciesUsage u = BattleDataParser.parseBattle(counter.call(() -> client.fetchBattle(format, row.slug())));
                if (u.hasDistributions()) {
                    out.put(row.slug(), u);
                } else {
                    failed.add(row.slug());
                }
            } catch (InterruptedException e) {
                throw e;
            } catch (Exception e) {
                failed.add(row.slug());
                log.warn("  ⚠ {} {} 使用率取得失敗: {}", format.apiValue(), row.slug(), e.getMessage());
            }
        }
        if (!top.isEmpty() && failed.size() > top.size() * maxDetailFailureRatio) {
            throw new IllegalStateException("使用率取得失敗過多 format=" + format.apiValue()
                    + " failed=" + failed.size() + "/" + top.size());
        }
        if (!failed.isEmpty()) warnings.add(format.apiValue() + ":detail-failed=" + failed);
        return out;
    }

    OpggRankedSnapshot persist(BattleDataFormat format, Rankings rankings, Map<String, Integer> previous,
                               Map<String, SpeciesUsage> usage, Map<String, String> slugByName,
                               Instant now, List<String> warnings) {
        String mode = format.battleMode().apiValue();
        snapshotRepository.unpublishMode(mode);
        OpggRankedSnapshot snap = new OpggRankedSnapshot();
        snap.setSource(SOURCE);
        snap.setBattleMode(mode);
        snap.setSeason(rankings.seasonLabel());
        snap.setComparisonSeason(previous.isEmpty() ? null : rankings.previousSeason());
        snap.setSourceUpdatedAt(rankings.generatedAt());
        snap.setRankedCount(rankings.rows().size());
        snap.setComputedAt(now);
        snap.setPublished(true);

        Set<String> unknown = new LinkedHashSet<>();
        int total = Math.max(rankings.rows().size(), 1);
        for (RankingRow row : rankings.rows()) {
            String speciesId = mapper.map(row.slug());
            if (speciesId == null) {
                unknown.add(row.slug());
                speciesId = row.slug();
            }
            OpggRankedSpecies species = new OpggRankedSpecies();
            species.setSnapshot(snap);
            species.setSpeciesId(speciesId);
            species.setSourceKey(row.slug());
            species.setRank(row.position());
            Integer prevPos = previous.get(row.slug());
            species.setRankChange(prevPos == null ? null : prevPos - row.position());
            species.setNew(!previous.isEmpty() && prevPos == null);
            species.setRankScore(1d - (row.position() - 1d) / total);
            SpeciesUsage u = usage.get(row.slug());
            if (u != null) {
                species.setMovesJson(write(u.moves()));
                species.setItemsJson(write(u.items()));
                species.setAbilitiesJson(write(u.abilities()));
                species.setTeammatesJson(write(mapTeammates(u.teammateNames(), slugByName)));
                species.setDetailFetched(true);
                species.setDetailFetchedAt(now);
            }
            snap.getSpecies().add(species);
        }
        if (!unknown.isEmpty()) warnings.add(mode + ":unknown-slugs=" + unknown);
        try {
            snap.setWarningsJson(objectMapper.writeValueAsString(Map.of("unknownSlugs", unknown, "mode", mode)));
        } catch (JsonProcessingException e) {
            snap.setWarningsJson("[]");
        }
        return snapshotRepository.save(snap);
    }

    /** 隊友以顯示名稱提供，轉成本站 apiName（前端以 apiName 對應寶可夢）。 */
    private List<OpggUsageEntry> mapTeammates(List<String> names, Map<String, String> slugByName) {
        List<OpggUsageEntry> out = new ArrayList<>();
        for (String name : names) {
            String slug = slugByName.getOrDefault(name, name.toLowerCase(Locale.ROOT).replace(' ', '-'));
            String speciesId = mapper.map(slug);
            if (speciesId != null) out.add(new OpggUsageEntry(speciesId, null));
        }
        return out;
    }

    /** API 規則不允許永久封存：刪除保留期限外的舊快照。 */
    private int purgeExpired(Instant now) {
        Integer purged = tx.execute(status -> {
            List<OpggRankedSnapshot> expired = snapshotRepository
                    .findBySourceAndPublishedFalseAndComputedAtBefore(SOURCE, now.minus(retention));
            snapshotRepository.deleteAll(expired);
            return expired.size();
        });
        return purged == null ? 0 : purged;
    }

    private String write(List<OpggUsageEntry> entries) {
        try {
            return objectMapper.writeValueAsString(entries);
        } catch (JsonProcessingException e) {
            return "[]";
        }
    }

    public Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("detailTopN", detailTopN);
        out.put("requestDelayMs", requestDelayMs);
        out.put("minRankedCount", minRankedCount);
        out.put("retentionDays", retention.toDays());
        return out;
    }

    /** 請求計數與節流（每次請求前等待 requestDelayMs）。 */
    private final class RequestCounter {
        int count;

        <T> T call(ThrowingSupplier<T> supplier) throws Exception {
            if (count > 0 && requestDelayMs > 0) Thread.sleep(requestDelayMs);
            count++;
            return supplier.get();
        }
    }

    @FunctionalInterface
    private interface ThrowingSupplier<T> {
        T get() throws Exception;
    }
}
