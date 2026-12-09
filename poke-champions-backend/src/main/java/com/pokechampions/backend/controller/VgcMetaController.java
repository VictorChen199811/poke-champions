package com.pokechampions.backend.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.*;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.service.LimitlessTournamentSyncService;
import com.pokechampions.backend.service.VgcMetaAggregationService;
import com.pokechampions.backend.service.VgcMetaSnapshotQueryService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/meta/vgc")
@Tag(name = "VGC 環境統計", description = "Limitless 同步之使用率／招式／道具聚合（唯讀查詢與維運觸發）。")
public class VgcMetaController {

    private final VgcMetaSnapshotQueryService snapshotQueryService;
    private final LimitlessTournamentSyncService tournamentSyncService;
    private final VgcMetaAggregationService aggregationService;
    private final LimitlessTournamentRepository tournamentRepository;
    private final LimitlessStandingRepository standingRepository;
    private final HeldItemRepository heldItemRepository;
    private final String defaultFormat;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public VgcMetaController(
            VgcMetaSnapshotQueryService snapshotQueryService,
            LimitlessTournamentSyncService tournamentSyncService,
            VgcMetaAggregationService aggregationService,
            LimitlessTournamentRepository tournamentRepository,
            LimitlessStandingRepository standingRepository,
            HeldItemRepository heldItemRepository,
            @Value("${limitless.active-vgc-format:M-D}") String defaultFormat) {
        this.snapshotQueryService = snapshotQueryService;
        this.tournamentSyncService = tournamentSyncService;
        this.aggregationService = aggregationService;
        this.tournamentRepository = tournamentRepository;
        this.standingRepository = standingRepository;
        this.heldItemRepository = heldItemRepository;
        this.defaultFormat = defaultFormat;
    }

    private static final int COMPACT_GLOBAL_ITEMS = 12;
    private static final int COMPACT_MAX_MOVES = 28;
    private static final int COMPACT_MAX_ITEMS = 16;
    private static final int COMPACT_MAX_ABILITIES = 8;
    private static final int TOURNAMENT_MAX_PAGE_SIZE = 100;
    private static final int BATCH_MAX_SPECIES = 60;
    private static final int DEFAULT_BATCH_TOP_MOVES = 4;
    private static final int DEFAULT_BATCH_TOP_ITEMS = 4;
    private static final int DEFAULT_BATCH_TOP_ABILITIES = 3;

    /** 進化石等非對戰用道具（含 NONE 佔位符） — 小寫匹配 */
    private static final Set<String> EXCLUDED_ITEM_SLUGS;
    static {
        Set<String> s = new HashSet<>();
        for (String name : List.of(
                "fire-stone", "water-stone", "thunder-stone", "leaf-stone",
                "ice-stone", "shiny-stone", "dusk-stone", "dawn-stone",
                "moon-stone", "sun-stone", "oval-stone", "everstone",
                "none")) {
            s.add(name);
        }
        EXCLUDED_ITEM_SLUGS = Collections.unmodifiableSet(s);
    }

    @Operation(summary = "賽事採用率（輕量）", description = "只回傳最新聚合快照的 speciesBring（各物種在賽事隊伍中的採用率）與樣本資訊，供積分排名頁並列顯示。")
    @GetMapping("/bring")
    public ResponseEntity<Map<String, Object>> getBringRates(
            @Parameter(description = "Limitless format id，如 M-D")
            @RequestParam(required = false) String format
    ) {
        String f = format != null && !format.isBlank() ? format : defaultFormat;
        Optional<VgcMetaSnapshot> opt = snapshotQueryService.loadLatestFullyInitialized(f);
        if (opt.isEmpty()) {
            return ResponseEntity.ok(Map.of("format", f, "speciesBring", List.of()));
        }
        VgcMetaSnapshot snap = opt.get();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("format", snap.getFormat());
        body.put("windowStart", snap.getWindowStart());
        body.put("windowEnd", snap.getWindowEnd());
        body.put("computedAt", snap.getComputedAt());
        body.put("totalTeams", snap.getTotalTeams());
        body.put("lowSampleWarning", snap.isLowSampleWarning());
        body.put("speciesBring", snap.getSpeciesBring().stream()
                .sorted(Comparator.comparingDouble(VgcMetaSpeciesBring::getBringRate).reversed())
                .map(b -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("speciesId", b.getSpeciesId());
                    m.put("teamsWithSpecies", b.getTeamsWithSpecies());
                    m.put("bringRate", b.getBringRate());
                    return m;
                })
                .collect(Collectors.toList()));
        return ResponseEntity.ok(body);
    }

    @Operation(summary = "取得最新聚合快照", description = "依 format 回傳最近一次計算結果；可帶 speciesId 僅篩該物種之招式與道具列。compact=true 且帶 speciesId 時縮小 speciesBring／globalItems 以降低傳輸量。")
    @GetMapping
    public ResponseEntity<Map<String, Object>> getSnapshot(
            @Parameter(description = "Limitless format id，如 M-A")
            @RequestParam(required = false) String format,
            @Parameter(description = "Limitless 物種 id，如 gengar-mega")
            @RequestParam(required = false) String speciesId,
            @Parameter(description = "精簡回傳（需搭配 speciesId）：僅該物種 bring 一筆＋熱門道具前若干筆")
            @RequestParam(required = false, defaultValue = "false") boolean compact
    ) {
        String f = format != null && !format.isBlank() ? format : defaultFormat;
        Optional<VgcMetaSnapshot> opt = snapshotQueryService.loadLatestFullyInitialized(f);
        if (opt.isEmpty()) {
            return ResponseEntity.ok(Map.of(
                    "format", f,
                    "message", "尚無聚合資料，請先執行同步與重算"
            ));
        }
        VgcMetaSnapshot snap = opt.get();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("format", snap.getFormat());
        body.put("windowStart", snap.getWindowStart());
        body.put("windowEnd", snap.getWindowEnd());
        body.put("computedAt", snap.getComputedAt());
        body.put("totalTeams", snap.getTotalTeams());
        body.put("lowSampleWarning", snap.isLowSampleWarning());

        String trimmed = speciesId != null && !speciesId.isBlank() ? speciesId.trim() : null;
        final String sid = trimmed != null && !trimmed.isEmpty() ? trimmed : null;
        boolean compactMode = compact && sid != null;
        Set<String> megaStoneSlugs = loadMegaStoneSlugs();

        List<Map<String, Object>> bring = snap.getSpeciesBring().stream()
                .filter(b -> !compactMode || (sid != null && sid.equalsIgnoreCase(b.getSpeciesId())))
                .sorted(Comparator.comparingDouble(VgcMetaSpeciesBring::getBringRate).reversed())
                .map(b -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("speciesId", b.getSpeciesId());
                    m.put("teamsWithSpecies", b.getTeamsWithSpecies());
                    m.put("bringRate", b.getBringRate());
                    return m;
                })
                .collect(Collectors.toList());
        body.put("speciesBring", bring);

        List<Map<String, Object>> moves = filterMoves(snap, sid);
        List<Map<String, Object>> items = filterItems(snap, sid, megaStoneSlugs);
        if (compactMode) {
            if (moves.size() > COMPACT_MAX_MOVES) {
                moves = new ArrayList<>(moves.subList(0, COMPACT_MAX_MOVES));
            }
            if (items.size() > COMPACT_MAX_ITEMS) {
                items = new ArrayList<>(items.subList(0, COMPACT_MAX_ITEMS));
            }
        }
        List<Map<String, Object>> abilities = filterAbilities(snap, sid);
        if (compactMode && abilities.size() > COMPACT_MAX_ABILITIES) {
            abilities = new ArrayList<>(abilities.subList(0, COMPACT_MAX_ABILITIES));
        }
        body.put("speciesMoves", moves);
        body.put("speciesItems", items);
        body.put("speciesAbilities", abilities);
        body.put("speciesTeammates", filterTeammates(snap, sid));

        var globalStream = snap.getGlobalItems().stream()
                .filter(g -> !isExcludedItem(g.getItemLabel(), megaStoneSlugs))
                .sorted(Comparator.comparingDouble(VgcMetaGlobalItem::getRate).reversed())
                .map(this::toGlobalItemMap);
        if (compactMode) {
            body.put("globalItems", globalStream.limit(COMPACT_GLOBAL_ITEMS).collect(Collectors.toList()));
        } else {
            body.put("globalItems", globalStream.collect(Collectors.toList()));
        }

        return ResponseEntity.ok(body);
    }

    @Operation(
            summary = "批次查詢物種 meta 明細",
            description = "一次傳入多個 speciesId，回傳各物種的 bringRate 與熱門 moves/items/abilities，供組隊頁批次分析使用。"
    )
    @PostMapping("/species-batch")
    public ResponseEntity<Map<String, Object>> getSpeciesBatch(
            @RequestBody(required = false) SpeciesBatchRequest request
    ) {
        SpeciesBatchRequest req = request != null ? request : new SpeciesBatchRequest();
        String f = req.getFormat() != null && !req.getFormat().isBlank() ? req.getFormat() : defaultFormat;
        List<String> normalizedSpeciesIds = normalizeSpeciesIds(req.getSpeciesIds());
        if (normalizedSpeciesIds.size() > BATCH_MAX_SPECIES) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of(
                    "format", f,
                    "message", "speciesIds 超過上限 " + BATCH_MAX_SPECIES
            ));
        }

        Optional<VgcMetaSnapshot> opt = snapshotQueryService.loadLatestFullyInitialized(f);
        if (opt.isEmpty()) {
            return ResponseEntity.ok(Map.of(
                    "format", f,
                    "message", "尚無聚合資料，請先執行同步與重算",
                    "species", List.of()
            ));
        }
        VgcMetaSnapshot snap = opt.get();
        int topMoves = sanitizeLimit(req.getTopMoves(), DEFAULT_BATCH_TOP_MOVES, COMPACT_MAX_MOVES);
        int topItems = sanitizeLimit(req.getTopItems(), DEFAULT_BATCH_TOP_ITEMS, COMPACT_MAX_ITEMS);
        int topAbilities = sanitizeLimit(req.getTopAbilities(), DEFAULT_BATCH_TOP_ABILITIES, COMPACT_MAX_ABILITIES);

        Map<String, Double> bringRateMap = snap.getSpeciesBring().stream()
                .collect(Collectors.toMap(
                        row -> row.getSpeciesId().toLowerCase(),
                        VgcMetaSpeciesBring::getBringRate,
                        (a, b) -> a
                ));
        Set<String> megaStoneSlugs = loadMegaStoneSlugs();

        List<Map<String, Object>> speciesRows = normalizedSpeciesIds.stream()
                .map(speciesId -> {
                    List<Map<String, Object>> moves = filterMoves(snap, speciesId);
                    if (moves.size() > topMoves) {
                        moves = new ArrayList<>(moves.subList(0, topMoves));
                    }
                    List<Map<String, Object>> items = filterItems(snap, speciesId, megaStoneSlugs);
                    if (items.size() > topItems) {
                        items = new ArrayList<>(items.subList(0, topItems));
                    }
                    List<Map<String, Object>> abilities = filterAbilities(snap, speciesId);
                    if (abilities.size() > topAbilities) {
                        abilities = new ArrayList<>(abilities.subList(0, topAbilities));
                    }
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("speciesId", speciesId);
                    row.put("bringRate", bringRateMap.getOrDefault(speciesId.toLowerCase(), 0d));
                    row.put("moves", moves);
                    row.put("items", items);
                    row.put("abilities", abilities);
                    return row;
                })
                .collect(Collectors.toList());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("format", snap.getFormat());
        out.put("computedAt", snap.getComputedAt());
        out.put("totalTeams", snap.getTotalTeams());
        out.put("lowSampleWarning", snap.isLowSampleWarning());
        out.put("species", speciesRows);
        return ResponseEntity.ok(out);
    }

    @Operation(summary = "賽事列表", description = "依 format 由新到舊分頁回傳已同步賽事。")
    @GetMapping("/tournaments")
    public ResponseEntity<Map<String, Object>> listTournaments(
            @RequestParam(required = false) String format,
            @RequestParam(required = false, defaultValue = "0") int page,
            @RequestParam(required = false, defaultValue = "20") int size
    ) {
        String f = format != null && !format.isBlank() ? format : defaultFormat;
        int safePage = Math.max(page, 0);
        int safeSize = Math.max(1, Math.min(size, TOURNAMENT_MAX_PAGE_SIZE));

        Page<LimitlessTournament> result = tournamentRepository
                .findByFormatIgnoreCaseOrderByTournamentDateDesc(f, PageRequest.of(safePage, safeSize));

        List<Map<String, Object>> items = result.getContent().stream()
                .map(this::toTournamentListRow)
                .collect(Collectors.toList());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("format", f);
        out.put("content", items);
        out.put("page", result.getNumber());
        out.put("size", result.getSize());
        out.put("totalElements", result.getTotalElements());
        out.put("totalPages", result.getTotalPages());
        return ResponseEntity.ok(out);
    }

    @Operation(summary = "賽事詳情與排名", description = "回傳單一賽事資訊與 standings（含 W-L-T 與 decklist）。")
    @GetMapping("/tournaments/{tournamentId}")
    public ResponseEntity<Map<String, Object>> getTournamentDetail(
            @PathVariable String tournamentId,
            @RequestParam(required = false) String format
    ) {
        Optional<LimitlessTournament> opt = tournamentRepository.findByTournamentId(tournamentId);
        if (opt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        LimitlessTournament t = opt.get();
        if (format != null && !format.isBlank() && !format.equalsIgnoreCase(t.getFormat())) {
            return ResponseEntity.notFound().build();
        }

        List<Map<String, Object>> standings = standingRepository.findStandingsForTournament(t).stream()
                .map(this::toStandingRow)
                .collect(Collectors.toList());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("tournament", toTournamentDetailRow(t));
        out.put("standings", standings);
        out.put("totalStandings", standings.size());
        return ResponseEntity.ok(out);
    }

    private List<Map<String, Object>> filterMoves(VgcMetaSnapshot snap, String speciesId) {
        return snap.getSpeciesMoves().stream()
                .filter(m -> speciesId == null || speciesId.equalsIgnoreCase(m.getSpeciesId()))
                .sorted(Comparator.comparingDouble(VgcMetaSpeciesMove::getPresenceRate).reversed())
                .map(m -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("speciesId", m.getSpeciesId());
                    row.put("moveName", m.getMoveName());
                    row.put("presenceNumerator", m.getPresenceNumerator());
                    row.put("presenceDenominator", m.getPresenceDenominator());
                    row.put("presenceRate", m.getPresenceRate());
                    row.put("slotNumerator", m.getSlotNumerator());
                    row.put("slotDenominator", m.getSlotDenominator());
                    row.put("slotRate", m.getSlotRate());
                    return row;
                })
                .collect(Collectors.toList());
    }

    private List<Map<String, Object>> filterAbilities(VgcMetaSnapshot snap, String speciesId) {
        return snap.getSpeciesAbilities().stream()
                .filter(a -> speciesId == null || speciesId.equalsIgnoreCase(a.getSpeciesId()))
                .sorted(Comparator.comparingDouble(VgcMetaSpeciesAbility::getRate).reversed())
                .map(a -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("speciesId", a.getSpeciesId());
                    row.put("abilityName", a.getAbilityName());
                    row.put("count", a.getCount());
                    row.put("speciesSamples", a.getSpeciesSamples());
                    row.put("rate", a.getRate());
                    return row;
                })
                .collect(Collectors.toList());
    }

    private List<Map<String, Object>> filterTeammates(VgcMetaSnapshot snap, String speciesId) {
        if (speciesId == null) {
            return List.of();
        }
        return snap.getSpeciesTeammates().stream()
                .filter(t -> speciesId.equalsIgnoreCase(t.getSpeciesId()))
                .sorted(Comparator.comparingDouble(VgcMetaSpeciesTeammate::getTeammateRate).reversed())
                .map(t -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("speciesId", t.getSpeciesId());
                    row.put("teammateSpeciesId", t.getTeammateSpeciesId());
                    row.put("teamsWithBoth", t.getTeamsWithBoth());
                    row.put("anchorTeamCount", t.getAnchorTeamCount());
                    row.put("teammateRate", t.getTeammateRate());
                    return row;
                })
                .collect(Collectors.toList());
    }

    private Set<String> loadMegaStoneSlugs() {
        try {
            return heldItemRepository.findByCategory(HeldItem.ItemCategory.MEGA_STONE).stream()
                    .map(HeldItem::getName)
                    .filter(Objects::nonNull)
                    .map(s -> s.trim().toLowerCase())
                    .collect(Collectors.toSet());
        } catch (Exception ignored) {
            return Set.of();
        }
    }

    private static boolean isExcludedItem(String label, Set<String> megaStoneSlugs) {
        if (label == null) return true;
        String slug = label.trim().toLowerCase().replace(' ', '-');
        return EXCLUDED_ITEM_SLUGS.contains(slug) || megaStoneSlugs.contains(slug);
    }

    private List<Map<String, Object>> filterItems(VgcMetaSnapshot snap, String speciesId, Set<String> megaStoneSlugs) {
        return snap.getSpeciesItems().stream()
                .filter(i -> speciesId == null || speciesId.equalsIgnoreCase(i.getSpeciesId()))
                .filter(i -> !isExcludedItem(i.getItemLabel(), megaStoneSlugs))
                .sorted(Comparator.comparingDouble(VgcMetaSpeciesItem::getRate).reversed())
                .map(i -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("speciesId", i.getSpeciesId());
                    row.put("itemLabel", i.getItemLabel());
                    row.put("count", i.getCount());
                    row.put("speciesSamples", i.getSpeciesSamples());
                    row.put("rate", i.getRate());
                    return row;
                })
                .collect(Collectors.toList());
    }

    private Map<String, Object> toGlobalItemMap(VgcMetaGlobalItem g) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("itemLabel", g.getItemLabel());
        m.put("count", g.getCount());
        m.put("totalSlots", g.getTotalSlots());
        m.put("rate", g.getRate());
        return m;
    }

    private Map<String, Object> toTournamentListRow(LimitlessTournament t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("tournamentId", t.getTournamentId());
        m.put("name", t.getName());
        m.put("format", t.getFormat());
        m.put("tournamentDate", t.getTournamentDate());
        m.put("players", t.getPlayers());
        m.put("decklists", t.getDecklists());
        m.put("syncedStandingsAt", t.getSyncedStandingsAt());
        return m;
    }

    private Map<String, Object> toTournamentDetailRow(LimitlessTournament t) {
        Map<String, Object> m = toTournamentListRow(t);
        m.put("organizerId", t.getOrganizerId());
        m.put("updatedAt", t.getUpdatedAt());
        return m;
    }

    private Map<String, Object> toStandingRow(LimitlessStanding s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("playerName", s.getPlayerName());
        m.put("placing", s.getTournamentPlacing());
        m.put("wins", s.getWins());
        m.put("losses", s.getLosses());
        m.put("ties", s.getTies());
        m.put("decklist", parseJson(s.getDecklistJson()));
        m.put("ingestedAt", s.getIngestedAt());
        return m;
    }

    private Object parseJson(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(raw, Object.class);
        } catch (Exception ignored) {
            return raw;
        }
    }

    private static int sanitizeLimit(Integer raw, int fallback, int max) {
        int v = raw == null ? fallback : raw;
        if (v < 1) return fallback;
        return Math.min(v, max);
    }

    private static List<String> normalizeSpeciesIds(List<String> speciesIds) {
        if (speciesIds == null || speciesIds.isEmpty()) {
            return List.of();
        }
        Set<String> seen = new LinkedHashSet<>();
        for (String raw : speciesIds) {
            if (raw == null) continue;
            String id = raw.trim();
            if (id.isEmpty()) continue;
            seen.add(id);
        }
        return new ArrayList<>(seen);
    }

    public static class SpeciesBatchRequest {
        private String format;
        private List<String> speciesIds;
        private Integer topMoves;
        private Integer topItems;
        private Integer topAbilities;

        public String getFormat() {
            return format;
        }

        public void setFormat(String format) {
            this.format = format;
        }

        public List<String> getSpeciesIds() {
            return speciesIds;
        }

        public void setSpeciesIds(List<String> speciesIds) {
            this.speciesIds = speciesIds;
        }

        public Integer getTopMoves() {
            return topMoves;
        }

        public void setTopMoves(Integer topMoves) {
            this.topMoves = topMoves;
        }

        public Integer getTopItems() {
            return topItems;
        }

        public void setTopItems(Integer topItems) {
            this.topItems = topItems;
        }

        public Integer getTopAbilities() {
            return topAbilities;
        }

        public void setTopAbilities(Integer topAbilities) {
            this.topAbilities = topAbilities;
        }
    }

    @Operation(summary = "僅同步 Limitless 賽事與隊伍",
            description = "增量同步：已有 syncedStandingsAt 的舊賽事預設跳過。forceResync=true 強制重算所有資料（用於修正舊資料）。")
    @PostMapping("/sync-tournaments")
    public ResponseEntity<LimitlessTournamentSyncService.SyncReport> syncTournamentsOnly(
            @RequestParam(required = false) String format,
            @RequestParam(required = false, defaultValue = "false") boolean forceResync
    ) {
        String f = format != null && !format.isBlank() ? format : defaultFormat;
        return ResponseEntity.ok(tournamentSyncService.syncFormat("VGC", f, forceResync));
    }

    @Operation(summary = "僅重算聚合", description = "依本地 standings 與 stats-window-days 重算。")
    @PostMapping("/aggregate")
    public ResponseEntity<Map<String, Object>> aggregateOnly(
            @RequestParam(required = false) String format
    ) {
        String f = format != null && !format.isBlank() ? format : defaultFormat;
        VgcMetaSnapshot snap = aggregationService.aggregateForFormat(f);
        return ResponseEntity.ok(Map.of(
                "snapshotId", snap.getId(),
                "format", snap.getFormat(),
                "totalTeams", snap.getTotalTeams(),
                "computedAt", snap.getComputedAt()
        ));
    }

    @Operation(summary = "同步後重算", description = "先 sync-tournaments 再 aggregate。forceResync=true 強制重算所有資料。")
    @PostMapping("/run-full")
    public ResponseEntity<Map<String, Object>> runFull(
            @RequestParam(required = false) String format,
            @RequestParam(required = false, defaultValue = "false") boolean forceResync
    ) {
        String f = format != null && !format.isBlank() ? format : defaultFormat;
        LimitlessTournamentSyncService.SyncReport report = tournamentSyncService.syncFormat("VGC", f, forceResync);
        VgcMetaSnapshot snap = aggregationService.aggregateForFormat(f);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sync", report);
        out.put("snapshotId", snap.getId());
        out.put("totalTeams", snap.getTotalTeams());
        out.put("computedAt", snap.getComputedAt());
        return ResponseEntity.ok(out);
    }
}
