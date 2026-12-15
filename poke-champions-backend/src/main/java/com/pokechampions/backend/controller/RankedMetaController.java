package com.pokechampions.backend.controller;

import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.opgg.OpggBattleMode;
import com.pokechampions.backend.service.OpggCutoffSyncService;
import com.pokechampions.backend.service.OpggRankedQueryService;
import com.pokechampions.backend.service.OpggRankedSyncService;
import com.pokechampions.backend.service.OpggSyncJobService;
import com.pokechampions.backend.service.RankedWeeklyChangesService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/meta/ranked")
@Tag(name = "Ranked Meta", description = "OP.GG 積分對戰排名與配招分布（非選取率）。")
public class RankedMetaController {

    private final OpggRankedQueryService queryService;
    private final OpggSyncJobService jobService;
    private final OpggCutoffSyncService cutoffService;
    private final RankedWeeklyChangesService changesService;

    public RankedMetaController(OpggRankedQueryService queryService, OpggSyncJobService jobService,
                                OpggCutoffSyncService cutoffService, RankedWeeklyChangesService changesService) {
        this.queryService = queryService;
        this.jobService = jobService;
        this.cutoffService = cutoffService;
        this.changesService = changesService;
    }

    @GetMapping("/changes")
    @Operation(summary = "排位配招變化（最新快照 vs N 天前）",
            description = "比較 Battle Data 排位快照：TOP N 寶可夢的招式／道具採用率變化（百分點）與道具第 1 名更替。"
                    + "快照只保留約 14 天，days 上限 13。給每週資訊圖產生器使用。")
    public ResponseEntity<Map<String, Object>> getChanges(
            @RequestParam(required = false, defaultValue = "double") String battleMode,
            @RequestParam(required = false) Integer days,
            @RequestParam(required = false) Integer top,
            @RequestParam(required = false) Double threshold,
            @RequestParam(required = false) Integer limit
    ) {
        OpggBattleMode mode = OpggBattleMode.from(battleMode);
        return changesService.compute(mode, RankedWeeklyChangesService.Options.sanitize(days, top, threshold, limit))
                .map(ResponseEntity::ok)
                .orElseGet(() -> {
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("battleMode", mode.apiValue());
                    body.put("message", "沒有可比較的 Battle Data 快照（最新或基準日的快照不存在）");
                    return ResponseEntity.ok(body);
                });
    }

    @GetMapping("/cutoffs")
    @Operation(summary = "單打／雙打最強訓練家分數線", description = "來源 OP.GG 最強訓練家頁：第1名、前300名、前1000名分數。分數為來源原值（顯示值 ×1000）。尚未同步的模式不會出現在 modes 裡。")
    public ResponseEntity<Map<String, Object>> getCutoffs() {
        List<Map<String, Object>> modes = new java.util.ArrayList<>();
        for (OpggBattleMode mode : OpggBattleMode.values()) {
            cutoffService.latest(mode).ifPresent(c -> modes.add(OpggCutoffSyncService.toBody(c)));
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("source", "op.gg");
        body.put("sourceUrl", "https://op.gg/pokemon-champions/leaderboards");
        body.put("scoreScale", 1000);
        body.put("modes", modes);
        return ResponseEntity.ok(body);
    }

    @GetMapping
    @Operation(summary = "取得最新排名快照", description = "battleMode=single|double。compact+speciesId 時回傳該物種招式／道具／特性／隊友分布。主指標為排名，不是選取率。")
    public ResponseEntity<Map<String, Object>> getSnapshot(
            @Parameter(description = "single 或 double")
            @RequestParam(required = false, defaultValue = "double") String battleMode,
            @RequestParam(required = false) String speciesId,
            @RequestParam(required = false, defaultValue = "false") boolean compact
    ) {
        OpggBattleMode mode = OpggBattleMode.from(battleMode);
        Optional<OpggRankedSnapshot> opt = queryService.loadPublished(mode);
        if (opt.isEmpty()) {
            return ResponseEntity.ok(emptyBody(mode, "尚無 OP.GG 排名資料，請先於後端執行同步（需書面授權後才可啟用排程）"));
        }
        OpggRankedSnapshot snap = opt.get();
        if (speciesId != null && !speciesId.isBlank() && compact) {
            snap = queryService.maybeRefreshDetail(mode, speciesId, snap);
        }
        return ResponseEntity.ok(queryService.toSnapshotBody(snap, speciesId, compact));
    }

    @PostMapping("/species-batch")
    @Operation(summary = "批次查詢物種排名與熱門配招")
    public ResponseEntity<Map<String, Object>> getSpeciesBatch(@RequestBody(required = false) SpeciesBatchRequest request) {
        SpeciesBatchRequest req = request != null ? request : new SpeciesBatchRequest();
        OpggBattleMode mode = OpggBattleMode.from(req.getBattleMode());
        List<String> ids = req.getSpeciesIds() == null ? List.of() : req.getSpeciesIds();
        if (ids.size() > OpggRankedQueryService.batchMaxSpecies()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of(
                    "battleMode", mode.apiValue(),
                    "message", "speciesIds 超過上限 " + OpggRankedQueryService.batchMaxSpecies()
            ));
        }
        Optional<OpggRankedSnapshot> opt = queryService.loadPublished(mode);
        if (opt.isEmpty()) {
            Map<String, Object> empty = emptyBody(mode, "尚無 OP.GG 排名資料，請先於後端執行同步");
            empty.put("species", List.of());
            return ResponseEntity.ok(empty);
        }
        return ResponseEntity.ok(queryService.toBatchBody(
                opt.get(), ids, req.getTopMoves(), req.getTopItems(), req.getTopAbilities()));
    }

    @PostMapping("/sync")
    @Operation(summary = "同步 OP.GG 排名（公開端點，會尊重 opgg.sync-enabled；強制執行請用 /api/admin/schedule/opgg/run）")
    public ResponseEntity<Map<String, Object>> sync() {
        OpggRankedSyncService.SyncResult result = jobService.run(true);
        return ResponseEntity.ok(jobService.toAdminRunResponse(result));
    }

    private static Map<String, Object> emptyBody(OpggBattleMode mode, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("source", "op.gg");
        body.put("battleMode", mode.apiValue());
        body.put("message", message);
        body.put("speciesRankings", List.of());
        body.put("speciesMoves", List.of());
        body.put("speciesItems", List.of());
        body.put("speciesAbilities", List.of());
        body.put("speciesTeammates", List.of());
        return body;
    }

    public static class SpeciesBatchRequest {
        private String battleMode;
        private List<String> speciesIds;
        private Integer topMoves;
        private Integer topItems;
        private Integer topAbilities;

        public String getBattleMode() {
            return battleMode;
        }

        public void setBattleMode(String battleMode) {
            this.battleMode = battleMode;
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
}
