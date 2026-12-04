package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.entity.OpggRankedSpecies;
import com.pokechampions.backend.opgg.OpggBattleMode;
import com.pokechampions.backend.opgg.OpggUsageEntry;
import com.pokechampions.backend.repository.OpggRankedSnapshotRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

@Service
public class OpggRankedQueryService {

    private static final int COMPACT_MAX_MOVES = 28;
    private static final int COMPACT_MAX_ITEMS = 16;
    private static final int COMPACT_MAX_ABILITIES = 8;
    private static final int COMPACT_MAX_TEAMMATES = 10;
    private static final int BATCH_MAX_SPECIES = 60;
    private static final int DEFAULT_BATCH_TOP_MOVES = 4;
    private static final int DEFAULT_BATCH_TOP_ITEMS = 4;
    private static final int DEFAULT_BATCH_TOP_ABILITIES = 3;

    private final OpggRankedSnapshotRepository snapshotRepository;
    private final OpggRankedSyncService syncService;
    private final ObjectMapper objectMapper;

    /** 未取得 OP.GG 書面授權前保持關閉：關閉時不在使用者查詢時即時抓取 OP.GG。 */
    @Value("${opgg.sync-enabled:false}")
    private boolean opggSyncEnabled;

    public OpggRankedQueryService(
            OpggRankedSnapshotRepository snapshotRepository,
            OpggRankedSyncService syncService,
            ObjectMapper objectMapper
    ) {
        this.snapshotRepository = snapshotRepository;
        this.syncService = syncService;
        this.objectMapper = objectMapper;
    }

    @Transactional(readOnly = true)
    public Optional<OpggRankedSnapshot> loadPublished(OpggBattleMode mode) {
        return snapshotRepository.findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(mode.apiValue());
    }

    public Map<String, Object> toSnapshotBody(OpggRankedSnapshot snap, String speciesId, boolean compact) {
        Map<String, Object> body = snapshotMeta(snap);
        String sid = trimToNull(speciesId);
        boolean compactMode = compact && sid != null;

        List<OpggRankedSpecies> ranked = snap.getSpecies().stream()
                .sorted(Comparator.comparingInt(OpggRankedSpecies::getRank))
                .toList();
        List<Map<String, Object>> rankings = ranked.stream()
                .filter(row -> !compactMode || sid.equalsIgnoreCase(row.getSpeciesId())
                        || sid.equalsIgnoreCase(row.getSourceKey()))
                .map(this::toRankingRow)
                .toList();
        body.put("speciesRankings", rankings);

        OpggRankedSpecies focus = sid == null ? null : ranked.stream()
                .filter(row -> sid.equalsIgnoreCase(row.getSpeciesId()) || sid.equalsIgnoreCase(row.getSourceKey()))
                .findFirst()
                .orElse(null);

        List<Map<String, Object>> moves = new ArrayList<>();
        List<Map<String, Object>> items = new ArrayList<>();
        List<Map<String, Object>> abilities = new ArrayList<>();
        List<Map<String, Object>> teammates = new ArrayList<>();
        if (focus != null) {
            moves.addAll(toMoveRows(focus, compactMode ? COMPACT_MAX_MOVES : Integer.MAX_VALUE));
            items.addAll(toItemRows(focus, compactMode ? COMPACT_MAX_ITEMS : Integer.MAX_VALUE));
            abilities.addAll(toAbilityRows(focus, compactMode ? COMPACT_MAX_ABILITIES : Integer.MAX_VALUE));
            teammates.addAll(toTeammateRows(focus, compactMode ? COMPACT_MAX_TEAMMATES : Integer.MAX_VALUE));
        }
        body.put("speciesMoves", moves);
        body.put("speciesItems", items);
        body.put("speciesAbilities", abilities);
        body.put("speciesTeammates", teammates);
        return body;
    }

    public Map<String, Object> toBatchBody(
            OpggRankedSnapshot snap,
            List<String> speciesIds,
            Integer topMoves,
            Integer topItems,
            Integer topAbilities
    ) {
        List<String> ids = normalizeIds(speciesIds);
        int moveLimit = sanitize(topMoves, DEFAULT_BATCH_TOP_MOVES, COMPACT_MAX_MOVES);
        int itemLimit = sanitize(topItems, DEFAULT_BATCH_TOP_ITEMS, COMPACT_MAX_ITEMS);
        int abilityLimit = sanitize(topAbilities, DEFAULT_BATCH_TOP_ABILITIES, COMPACT_MAX_ABILITIES);
        Map<String, OpggRankedSpecies> byId = new LinkedHashMap<>();
        for (OpggRankedSpecies row : snap.getSpecies()) {
            byId.put(row.getSpeciesId().toLowerCase(Locale.ROOT), row);
            byId.putIfAbsent(row.getSourceKey().toLowerCase(Locale.ROOT), row);
        }
        List<Map<String, Object>> species = new ArrayList<>();
        for (String id : ids) {
            OpggRankedSpecies row = byId.get(id.toLowerCase(Locale.ROOT));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("speciesId", id);
            if (row == null) {
                out.put("rank", null);
                out.put("rankChange", null);
                out.put("rankScore", 0d);
                out.put("moves", List.of());
                out.put("items", List.of());
                out.put("abilities", List.of());
            } else {
                out.put("speciesId", row.getSpeciesId());
                out.put("rank", row.getRank());
                out.put("rankChange", row.getRankChange());
                out.put("rankScore", row.getRankScore());
                out.put("isNew", row.isNew());
                out.put("moves", toMoveRows(row, moveLimit));
                out.put("items", toItemRows(row, itemLimit));
                out.put("abilities", toAbilityRows(row, abilityLimit));
            }
            species.add(out);
        }
        Map<String, Object> body = snapshotMeta(snap);
        body.put("species", species);
        return body;
    }

    public OpggRankedSnapshot maybeRefreshDetail(OpggBattleMode mode, String speciesId, OpggRankedSnapshot current) {
        if (speciesId == null || speciesId.isBlank() || current == null) {
            return current;
        }
        // 只有 OP.GG 快照、且 OP.GG 同步已啟用時才即時補抓；Battle Data 快照只依每日排程更新
        if (!opggSyncEnabled || BattleDataSyncService.SOURCE.equals(current.getSource())) {
            return current;
        }
        boolean missing = current.getSpecies().stream()
                .filter(row -> speciesId.equalsIgnoreCase(row.getSpeciesId())
                        || speciesId.equalsIgnoreCase(row.getSourceKey()))
                .anyMatch(row -> row.getMovesJson() == null || row.getMovesJson().length() <= 2);
        if (!missing) {
            return current;
        }
        return syncService.refreshSpeciesDetail(mode, speciesId).orElse(current);
    }

    public static int batchMaxSpecies() {
        return BATCH_MAX_SPECIES;
    }

    private Map<String, Object> snapshotMeta(OpggRankedSnapshot snap) {
        Map<String, Object> body = new LinkedHashMap<>();
        boolean battleData = BattleDataSyncService.SOURCE.equals(snap.getSource());
        body.put("source", battleData ? BattleDataSyncService.SOURCE : "op.gg");
        // 依來源標示出處（Battle Data API 規則要求公開使用時標示並附連結）
        body.put("sourceLabel", battleData ? "Pokémon Champions Battle Data" : "OP.GG");
        body.put("sourceUrl", battleData ? "https://championsbattledata.com/" : "https://op.gg/pokemon-champions");
        body.put("battleMode", snap.getBattleMode());
        body.put("season", snap.getSeason());
        body.put("comparisonSeason", snap.getComparisonSeason());
        body.put("sourceUpdatedAt", snap.getSourceUpdatedAt());
        body.put("computedAt", snap.getComputedAt());
        body.put("rankedCount", snap.getRankedCount());
        return body;
    }

    private Map<String, Object> toRankingRow(OpggRankedSpecies row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("speciesId", row.getSpeciesId());
        m.put("sourceKey", row.getSourceKey());
        m.put("rank", row.getRank());
        m.put("rankChange", row.getRankChange());
        m.put("rankScore", row.getRankScore());
        m.put("isNew", row.isNew());
        return m;
    }

    private List<Map<String, Object>> toMoveRows(OpggRankedSpecies row, int limit) {
        return slice(readEntries(row.getMovesJson()), limit).stream().map(entry -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("speciesId", row.getSpeciesId());
            m.put("moveName", entry.name());
            m.put("presenceRate", entry.rate());
            m.put("rate", entry.rate());
            return m;
        }).toList();
    }

    private List<Map<String, Object>> toItemRows(OpggRankedSpecies row, int limit) {
        return slice(readEntries(row.getItemsJson()), limit).stream().map(entry -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("speciesId", row.getSpeciesId());
            m.put("itemLabel", entry.name());
            m.put("rate", entry.rate());
            return m;
        }).toList();
    }

    private List<Map<String, Object>> toAbilityRows(OpggRankedSpecies row, int limit) {
        return slice(readEntries(row.getAbilitiesJson()), limit).stream().map(entry -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("speciesId", row.getSpeciesId());
            m.put("abilityName", entry.name());
            m.put("rate", entry.rate());
            return m;
        }).toList();
    }

    private List<Map<String, Object>> toTeammateRows(OpggRankedSpecies row, int limit) {
        return slice(readEntries(row.getTeammatesJson()), limit).stream().map(entry -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("speciesId", row.getSpeciesId());
            m.put("teammateSpeciesId", entry.name());
            m.put("teammateRate", entry.rate());
            return m;
        }).toList();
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

    private static List<OpggUsageEntry> slice(List<OpggUsageEntry> rows, int limit) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        if (rows.size() <= limit) {
            return rows;
        }
        return rows.subList(0, limit);
    }

    private static List<String> normalizeIds(List<String> speciesIds) {
        if (speciesIds == null) {
            return List.of();
        }
        LinkedHashMap<String, String> seen = new LinkedHashMap<>();
        for (String raw : speciesIds) {
            if (raw == null) {
                continue;
            }
            String id = raw.trim();
            if (id.isEmpty()) {
                continue;
            }
            seen.putIfAbsent(id.toLowerCase(Locale.ROOT), id);
        }
        return new ArrayList<>(seen.values());
    }

    private static int sanitize(Integer raw, int fallback, int max) {
        int v = raw == null ? fallback : raw;
        if (v < 1) {
            return fallback;
        }
        return Math.min(v, max);
    }

    private static String trimToNull(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        return raw.trim();
    }
}
