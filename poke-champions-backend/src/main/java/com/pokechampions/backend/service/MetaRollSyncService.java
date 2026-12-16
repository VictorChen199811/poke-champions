package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.battledata.BattleDataSpeciesMapper;
import com.pokechampions.backend.entity.MetaRollSpecies;
import com.pokechampions.backend.metaroll.MetaRollClient;
import com.pokechampions.backend.metaroll.MetaRollParser;
import com.pokechampions.backend.metaroll.MetaRollParser.Entry;
import com.pokechampions.backend.metaroll.MetaRollParser.Opponent;
import com.pokechampions.backend.metaroll.MetaRollParser.Snapshot;
import com.pokechampions.backend.repository.MetaRollSpeciesRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.*;

/**
 * 從 MetaRoll 同步雙打排位的性格、能力點配置與對戰相性（Battle Data 快照沒有這些）。
 * 一次只抓 all.json；失敗或資料不足時保留既有資料。MetaRoll 允許長期保存，過去賽季不刪除。
 */
@Service
public class MetaRollSyncService {

    public static final String SOURCE = "metaroll";
    public static final String SOURCE_LABEL = "MetaRoll";
    public static final String SOURCE_URL = "https://metaroll.app";
    public static final String JOB_NAME = "metaRollSync";

    private static final Logger log = LoggerFactory.getLogger(MetaRollSyncService.class);
    private static final TypeReference<List<Map<String, Object>>> LIST_OF_MAPS = new TypeReference<>() {};
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final MetaRollClient client;
    private final MetaRollSpeciesRepository repository;
    private final PokemonRepository pokemonRepository;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;
    private final BattleDataSpeciesMapper mapper = new BattleDataSpeciesMapper();

    private final boolean syncEnabled;
    private final String syncCron;
    private final String syncZone;
    private final int minCount;
    private final int maxSpreads;

    private final Object lock = new Object();

    public MetaRollSyncService(
            MetaRollClient client,
            MetaRollSpeciesRepository repository,
            PokemonRepository pokemonRepository,
            ObjectMapper objectMapper,
            PlatformTransactionManager transactionManager,
            @Value("${metaroll.sync-enabled:true}") boolean syncEnabled,
            @Value("${metaroll.sync-cron:0 20 1/6 * * *}") String syncCron,
            @Value("${metaroll.sync-zone:Asia/Taipei}") String syncZone,
            @Value("${metaroll.min-count:50}") int minCount,
            @Value("${metaroll.max-spreads:10}") int maxSpreads
    ) {
        this.client = client;
        this.repository = repository;
        this.pokemonRepository = pokemonRepository;
        this.objectMapper = objectMapper;
        this.tx = new TransactionTemplate(transactionManager);
        this.syncEnabled = syncEnabled;
        this.syncCron = syncCron;
        this.syncZone = syncZone;
        this.minCount = Math.max(minCount, 1);
        this.maxSpreads = Math.max(maxSpreads, 1);
    }

    /** @param respectSyncEnabled 排程觸發時為 true（關閉時略過）；管理員手動執行為 false。 */
    public Map<String, Object> run(boolean respectSyncEnabled) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("jobName", JOB_NAME);
        if (respectSyncEnabled && !syncEnabled) {
            out.put("ok", false);
            out.put("skipped", true);
            out.put("message", "metaroll.sync-enabled=false");
            return out;
        }
        synchronized (lock) {
            try {
                Snapshot snap = MetaRollParser.parseAll(client.fetchAll(), maxSpreads);
                if (snap.season() == null || snap.season().isBlank()) {
                    throw new IllegalStateException("MetaRoll 回應缺少 season");
                }
                if (snap.entries().size() < minCount) {
                    throw new IllegalStateException("MetaRoll 筆數不足 count=" + snap.entries().size());
                }
                Optional<MetaRollSpecies> latest = repository.findFirstByOrderByCapturedAtDescIdDesc();
                if (latest.isPresent() && snap.season().equals(latest.get().getSeason())
                        && Objects.equals(snap.capturedAt(), latest.get().getCapturedAt())) {
                    out.put("ok", true);
                    out.put("skipped", true);
                    out.put("message", "資料未更新 capturedAt=" + snap.capturedAt());
                    out.put("season", snap.season());
                    return out;
                }
                mapper.reload(pokemonRepository.findAll());
                List<String> unknown = new ArrayList<>();
                Instant now = Instant.now();
                Integer written = tx.execute(status -> persist(snap, now, unknown));
                out.put("ok", true);
                out.put("skipped", false);
                out.put("season", snap.season());
                out.put("capturedAt", snap.capturedAt() == null ? null : snap.capturedAt().toString());
                out.put("written", written);
                out.put("unknownIds", unknown);
                out.put("message", "MetaRoll 同步完成 season=" + snap.season() + " rows=" + written);
                log.info("MetaRoll 同步完成 season={} rows={} unknown={}", snap.season(), written, unknown);
                return out;
            } catch (Exception e) {
                log.warn("MetaRoll 同步失敗，保留既有資料: {}", e.getMessage());
                out.put("ok", false);
                out.put("skipped", false);
                out.put("error", e.getClass().getSimpleName());
                out.put("message", e.getMessage());
                return out;
            }
        }
    }

    int persist(Snapshot snap, Instant now, List<String> unknown) {
        repository.deleteBySeason(snap.season());
        List<MetaRollSpecies> rows = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Entry e : snap.entries()) {
            if (!seen.add(e.id())) continue;
            String speciesId = mapper.map(e.id());
            if (speciesId == null) {
                unknown.add(e.id());
                speciesId = e.id();
            }
            MetaRollSpecies row = new MetaRollSpecies();
            row.setFormat(snap.format());
            row.setSeason(snap.season());
            row.setSourceId(e.id());
            row.setSpeciesId(speciesId);
            row.setName(e.name());
            row.setRank(e.rank());
            row.setPreviousRank(e.previousRank());
            row.setNaturesJson(write(e.natures()));
            row.setSpreadsJson(write(e.spreads()));
            row.setMatchupsJson(write(matchupsBody(e.matchups())));
            row.setCapturedAt(snap.capturedAt());
            row.setSyncedAt(now);
            rows.add(row);
        }
        repository.saveAll(rows);
        return rows.size();
    }

    /** 對手名稱轉成本站 apiName（前端用來找多語名稱與圖片）；對不到時 speciesId 為 null。 */
    private Map<String, Object> matchupsBody(MetaRollParser.Matchups m) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("beats", opponents(m.beats()));
        out.put("losesTo", opponents(m.losesTo()));
        out.put("beatsWith", m.beatsWith());
        out.put("beatenBy", m.beatenBy());
        return out;
    }

    private List<Map<String, Object>> opponents(List<Opponent> list) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Opponent o : list) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("speciesId", mapper.map(MetaRollParser.idFromName(o.name())));
            m.put("name", o.name());
            m.put("games", o.games());
            out.add(m);
        }
        return out;
    }

    /** 本站 speciesId（apiName）查目前賽季資料；Mega 形態退回原形。 */
    public Optional<Map<String, Object>> speciesBody(String speciesId) {
        String sid = speciesId == null ? "" : speciesId.trim();
        if (sid.isEmpty()) return Optional.empty();
        Optional<MetaRollSpecies> latest = repository.findFirstByOrderByCapturedAtDescIdDesc();
        if (latest.isEmpty()) return Optional.empty();
        String season = latest.get().getSeason();
        for (String candidate : lookupCandidates(sid)) {
            Optional<MetaRollSpecies> hit = repository.findBySeasonAndSpeciesIdIgnoreCase(season, candidate)
                    .stream().findFirst()
                    .or(() -> repository.findBySeasonAndSourceIdIgnoreCase(season, candidate).stream().findFirst());
            if (hit.isPresent()) return Optional.of(toBody(hit.get()));
        }
        return Optional.empty();
    }

    static List<String> lookupCandidates(String sid) {
        List<String> out = new ArrayList<>();
        out.add(sid);
        String base = sid.replaceFirst("(?i)-mega(-[xyz])?$", "");
        if (!base.equals(sid) && !base.isBlank()) out.add(base);
        return out;
    }

    private Map<String, Object> toBody(MetaRollSpecies row) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("source", SOURCE);
        out.put("sourceLabel", SOURCE_LABEL);
        out.put("sourceUrl", SOURCE_URL);
        out.put("format", row.getFormat());
        out.put("season", row.getSeason());
        out.put("capturedAt", row.getCapturedAt());
        out.put("speciesId", row.getSpeciesId());
        out.put("sourceId", row.getSourceId());
        out.put("name", row.getName());
        out.put("rank", row.getRank());
        out.put("previousRank", row.getPreviousRank());
        out.put("natures", read(row.getNaturesJson(), LIST_OF_MAPS, List.of()));
        out.put("spreads", read(row.getSpreadsJson(), LIST_OF_MAPS, List.of()));
        out.put("matchups", read(row.getMatchupsJson(), MAP, Map.of()));
        return out;
    }

    public Map<String, Object> scheduleConfigForAdmin() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobName", JOB_NAME);
        m.put("source", SOURCE);
        m.put("syncEnabled", syncEnabled);
        m.put("syncCron", syncCron);
        m.put("syncZone", syncZone);
        try {
            ZonedDateTime next = CronExpression.parse(syncCron).next(ZonedDateTime.now(ZoneId.of(syncZone)));
            m.put("nextTriggerAt", next == null ? null : next.toInstant().toString());
        } catch (Exception ex) {
            m.put("nextTriggerAt", "invalid-cron-or-zone");
        }
        repository.findFirstByOrderByCapturedAtDescIdDesc().ifPresent(r -> {
            m.put("season", r.getSeason());
            m.put("capturedAt", r.getCapturedAt());
            m.put("syncedAt", r.getSyncedAt());
        });
        return m;
    }

    private String write(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            return null;
        }
    }

    private <T> T read(String json, TypeReference<T> type, T fallback) {
        if (json == null || json.isBlank()) return fallback;
        try {
            return objectMapper.readValue(json, type);
        } catch (JsonProcessingException e) {
            return fallback;
        }
    }
}
