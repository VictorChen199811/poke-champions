package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.AdminTokenService;

import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.repository.SharedTeamRepository;
import com.pokechampions.backend.service.BattleDataSyncJobService;
import com.pokechampions.backend.service.MetaRollSyncScheduler;
import com.pokechampions.backend.service.MetaRollSyncService;
import com.pokechampions.backend.service.LimitlessSyncJobService;
import com.pokechampions.backend.service.OpggRankedSyncService;
import com.pokechampions.backend.service.OpggSyncJobService;
import com.pokechampions.backend.service.ScheduleRunHistoryService;
import com.pokechampions.backend.service.TournamentTeamImportService;
import com.pokechampions.backend.service.TournamentTeamRefreshService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TimeZone;

@RestController
@RequestMapping("/api/admin")
@Tag(name = "Admin", description = "後台管理 API")
public class AdminController {

    private final SharedTeamRepository repo;
    private final LimitlessSyncJobService limitlessSyncJobService;
    private final OpggSyncJobService opggSyncJobService;
    private final BattleDataSyncJobService battleDataSyncJobService;
    private final MetaRollSyncService metaRollSyncService;
    private final ScheduleRunHistoryService scheduleRunHistoryService;
    private final TournamentTeamImportService tournamentTeamImportService;
    private final TournamentTeamRefreshService tournamentTeamRefreshService;
    private final String activeVgcFormat;
    private final String adminUsername;
    private final String adminPassword;
    private final AdminTokenService adminTokenService;

    public AdminController(SharedTeamRepository repo,
                           LimitlessSyncJobService limitlessSyncJobService,
                           OpggSyncJobService opggSyncJobService,
                           BattleDataSyncJobService battleDataSyncJobService,
                           MetaRollSyncService metaRollSyncService,
                           ScheduleRunHistoryService scheduleRunHistoryService,
                           TournamentTeamImportService tournamentTeamImportService,
                           TournamentTeamRefreshService tournamentTeamRefreshService,
                           @Value("${limitless.active-vgc-format:M-D}") String activeVgcFormat,
                           @Value("${admin.username:}") String adminUsername,
                           @Value("${admin.password:}") String adminPassword,
                           AdminTokenService adminTokenService) {
        this.repo = repo;
        this.limitlessSyncJobService = limitlessSyncJobService;
        this.opggSyncJobService = opggSyncJobService;
        this.battleDataSyncJobService = battleDataSyncJobService;
        this.metaRollSyncService = metaRollSyncService;
        this.scheduleRunHistoryService = scheduleRunHistoryService;
        this.tournamentTeamImportService = tournamentTeamImportService;
        this.tournamentTeamRefreshService = tournamentTeamRefreshService;
        this.activeVgcFormat = activeVgcFormat;
        this.adminUsername = adminUsername;
        this.adminPassword = adminPassword;
        this.adminTokenService = adminTokenService;
    }

    @PostMapping("/login")
    @Operation(summary = "管理員登入")
    public ResponseEntity<?> login(@RequestBody Map<String, Object> body) {
        if (adminUsername == null || adminUsername.isBlank()
                || adminPassword == null || adminPassword.isBlank()) {
            return ResponseEntity.status(503)
                    .body(Map.of("error", "Admin not configured"));
        }
        String username = body.get("username") instanceof String s ? s : "";
        String password = body.get("password") instanceof String s ? s : "";
        if (!adminUsername.equals(username) || !adminPassword.equals(password)) {
            return ResponseEntity.status(401)
                    .body(Map.of("error", "Invalid credentials"));
        }
        String token = generateToken();
        return ResponseEntity.ok(Map.of("token", token));
    }

    @GetMapping("/stats")
    @Operation(summary = "取得統計數據")
    public ResponseEntity<?> stats(@RequestHeader("Authorization") String auth) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) return err;

        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("totalTeams", repo.count());
        stats.put("publicTeams", repo.countByIsPublicTrue());
        stats.put("reportedTeams", repo.countByReportCountGreaterThan(0));
        stats.put("expiredTeams", repo.countByExpiredTrue());
        stats.put("totalViews", repo.sumViewCount());
        return ResponseEntity.ok(stats);
    }

    @GetMapping("/schedule")
    @Operation(summary = "取得 Limitless／VGC 排程設定（唯讀）")
    public ResponseEntity<?> schedule(@RequestHeader("Authorization") String auth) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("limitless", limitlessSyncJobService.scheduleConfigForAdmin());
        body.put("opgg", opggSyncJobService.scheduleConfigForAdmin());
        body.put("battleData", battleDataSyncJobService.scheduleConfigForAdmin());
        body.put("metaRoll", metaRollSyncService.scheduleConfigForAdmin());
        body.put("serverTimeZone", TimeZone.getDefault().getID());
        // 向後相容：舊管理頁仍讀頂層 Limitless 欄位
        body.putAll(limitlessSyncJobService.scheduleConfigForAdmin());
        return ResponseEntity.ok(body);
    }

    @PostMapping("/schedule/run")
    @Operation(summary = "立即執行 Limitless 同步與 VGC 聚合（與每日排程相同；不受 sync-enabled 關閉影響）")
    public ResponseEntity<?> runSchedule(@RequestHeader("Authorization") String auth) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        Instant startedAt = Instant.now();
        try {
            LimitlessSyncJobService.SyncAggregateResult result = limitlessSyncJobService.runSyncAndAggregate(false);
            Map<String, Object> body = new LinkedHashMap<>(limitlessSyncJobService.toAdminRunResponse(result));
            Instant finishedAt = Instant.now();
            body.put("finishedAt", finishedAt.toString());
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_MANUAL,
                    result.runSkipped()
                            ? ScheduleRunHistoryService.STATUS_SKIPPED
                            : ScheduleRunHistoryService.STATUS_SUCCESS,
                    startedAt,
                    finishedAt,
                    null,
                    body
            );
            return ResponseEntity.ok(body);
        } catch (Exception e) {
            Instant finishedAt = Instant.now();
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_MANUAL,
                    ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    finishedAt,
                    e.getMessage(),
                    Map.of()
            );
            return ResponseEntity.status(500)
                    .body(Map.of("error", e.getMessage() != null ? e.getMessage() : "Run failed"));
        }
    }

    @PostMapping("/tournament-teams/backfill")
    @Operation(summary = "補匯入已同步賽事的前四名隊伍至隊伍探索（已匯入者略過）")
    public ResponseEntity<?> backfillTournamentTeams(
            @RequestHeader("Authorization") String auth,
            @RequestParam(required = false) String format,
            @RequestParam(defaultValue = "200") int maxTournaments) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        String f = format == null || format.isBlank() ? activeVgcFormat : format.trim();
        return ResponseEntity.ok(tournamentTeamImportService.backfill(f, Math.min(Math.max(maxTournaments, 1), 1000)));
    }

    @PostMapping("/tournament-teams/refresh")
    @Operation(summary = "重新向 Limitless 抓取並修正已匯入的賽事隊伍（道具、特性、性格、缺漏成員）",
            description = "dryRun 預設為 true，只回報會變動的隊伍數；dryRun=false 才寫入。"
                    + "分享碼、標題與瀏覽數不變，使用者自行分享的隊伍不受影響。依 totalPages 逐頁執行。")
    public ResponseEntity<?> refreshTournamentTeams(
            @RequestHeader("Authorization") String auth,
            @RequestParam(required = false) String format,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "30") int maxTournaments,
            @RequestParam(defaultValue = "true") boolean dryRun) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        String f = format == null || format.isBlank() ? activeVgcFormat : format.trim();
        return ResponseEntity.ok(tournamentTeamRefreshService.refresh(
                f, Math.max(page, 0), Math.min(Math.max(maxTournaments, 1), 100), dryRun));
    }

    @PostMapping("/schedule/opgg/run")
    @Operation(summary = "立即執行 OP.GG 排名同步（不受 opgg.sync-enabled 關閉影響；失敗時保留舊快照）")
    public ResponseEntity<?> runOpggSchedule(@RequestHeader("Authorization") String auth) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        Instant startedAt = Instant.now();
        try {
            OpggRankedSyncService.SyncResult result = opggSyncJobService.run(false);
            Map<String, Object> body = new LinkedHashMap<>(opggSyncJobService.toAdminRunResponse(result));
            Instant finishedAt = Instant.now();
            body.put("finishedAt", finishedAt.toString());
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_MANUAL,
                    result.ok()
                            ? ScheduleRunHistoryService.STATUS_SUCCESS
                            : ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    finishedAt,
                    result.message(),
                    body
            );
            return ResponseEntity.ok(body);
        } catch (Exception e) {
            Instant finishedAt = Instant.now();
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_MANUAL,
                    ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    finishedAt,
                    e.getMessage(),
                    Map.of("jobName", "opggRankedDaily")
            );
            return ResponseEntity.status(500)
                    .body(Map.of("error", e.getMessage() != null ? e.getMessage() : "OP.GG run failed"));
        }
    }

    @PostMapping("/schedule/battle-data/run")
    @Operation(summary = "立即執行 Battle Data 排位同步（不受 battle-data.sync-enabled 關閉影響；失敗時保留舊快照）")
    public ResponseEntity<?> runBattleDataSchedule(@RequestHeader("Authorization") String auth) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        Instant startedAt = Instant.now();
        try {
            OpggRankedSyncService.SyncResult result = battleDataSyncJobService.run(false);
            Map<String, Object> body = new LinkedHashMap<>(battleDataSyncJobService.toAdminRunResponse(result));
            Instant finishedAt = Instant.now();
            body.put("finishedAt", finishedAt.toString());
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_MANUAL,
                    result.ok() ? ScheduleRunHistoryService.STATUS_SUCCESS : ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt, finishedAt, result.message(), body);
            return ResponseEntity.ok(body);
        } catch (Exception e) {
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_MANUAL, ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt, Instant.now(), e.getMessage(),
                    Map.of("jobName", BattleDataSyncJobService.JOB_NAME));
            return ResponseEntity.status(500)
                    .body(Map.of("error", e.getMessage() != null ? e.getMessage() : "Battle Data run failed"));
        }
    }

    @PostMapping("/schedule/metaroll/run")
    @Operation(summary = "立即執行 MetaRoll 雙打同步（性格／能力點／對戰相性；失敗時保留舊資料）")
    public ResponseEntity<?> runMetaRollSchedule(@RequestHeader("Authorization") String auth) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        Instant startedAt = Instant.now();
        Map<String, Object> body = new LinkedHashMap<>(metaRollSyncService.run(false));
        Instant finishedAt = Instant.now();
        body.put("finishedAt", finishedAt.toString());
        scheduleRunHistoryService.record(ScheduleRunHistoryService.TRIGGER_MANUAL,
                MetaRollSyncScheduler.statusOf(body), startedAt, finishedAt,
                String.valueOf(body.get("message")), body);
        return ResponseEntity.ok(body);
    }

    @GetMapping("/schedule/history")
    @Operation(summary = "取得排程執行歷史（最新在前）")
    public ResponseEntity<?> scheduleHistory(@RequestHeader("Authorization") String auth,
                                             @RequestParam(defaultValue = "20") int limit) {
        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) {
            return err;
        }
        return ResponseEntity.ok(scheduleRunHistoryService.latestForAdmin(limit));
    }

    @GetMapping("/teams")
    @Operation(summary = "取得全部隊伍列表（含篩選排序）")
    public ResponseEntity<?> teams(
            @RequestHeader("Authorization") String auth,
            @RequestParam(defaultValue = "") String search,
            @RequestParam(defaultValue = "all") String filter,
            @RequestParam(defaultValue = "latest") String sort,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {

        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) return err;

        size = Math.min(size, 100);

        Sort ordering = switch (sort) {
            case "popular" -> Sort.by(Sort.Direction.DESC, "view_count");
            case "mostReported" -> Sort.by(Sort.Direction.DESC, "report_count");
            default -> Sort.by(Sort.Direction.DESC, "created_at");
        };

        String searchParam = search.isBlank() ? null : search.trim();
        Page<SharedTeam> result = repo.findAllForAdmin(searchParam, filter,
                PageRequest.of(page, size, ordering));

        var items = result.getContent().stream().map(this::toAdminItem).toList();
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("content", items);
        response.put("page", result.getNumber());
        response.put("size", result.getSize());
        response.put("totalElements", result.getTotalElements());
        response.put("totalPages", result.getTotalPages());
        return ResponseEntity.ok(response);
    }

    @PutMapping("/teams/{shareCode}/mark-expired")
    @Operation(summary = "標記/取消標記隊伍失效")
    @Transactional
    public ResponseEntity<?> markExpired(
            @RequestHeader("Authorization") String auth,
            @PathVariable String shareCode,
            @RequestBody(required = false) Map<String, Object> body) {

        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) return err;

        return repo.findByShareCode(shareCode)
                .map(team -> {
                    boolean expired = true;
                    if (body != null && body.get("expired") instanceof Boolean b) {
                        expired = b;
                    }
                    team.setExpired(expired);
                    repo.save(team);
                    return ResponseEntity.ok(Map.of(
                            "shareCode", shareCode,
                            "expired", team.isExpired()));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/teams/{shareCode}")
    @Operation(summary = "強制刪除隊伍")
    @Transactional
    public ResponseEntity<?> forceDelete(
            @RequestHeader("Authorization") String auth,
            @PathVariable String shareCode) {

        ResponseEntity<?> err = checkAuth(auth);
        if (err != null) return err;

        return repo.findByShareCode(shareCode)
                .map(team -> {
                    repo.delete(team);
                    return ResponseEntity.ok(Map.of("message", "Deleted"));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    // ── Helpers ────────────────────────────────────

    private Map<String, Object> toAdminItem(SharedTeam t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("shareCode", t.getShareCode());
        m.put("rentalCode", t.getRentalCode());
        m.put("title", t.getTitle());
        m.put("description", t.getDescription());
        m.put("isPublic", t.isPublic());
        m.put("viewCount", t.getViewCount());
        m.put("reportCount", t.getReportCount());
        m.put("expired", t.isExpired());
        m.put("battleFormat", t.getBattleFormat());
        m.put("createdAt", t.getCreatedAt());
        m.put("updatedAt", t.getUpdatedAt());
        if (t.getOwner() != null) {
            m.put("ownerDisplayName", t.getOwner().getDisplayName());
            m.put("ownerEmail", t.getOwner().getEmail());
        }
        return m;
    }

    private String generateToken() {
        return adminTokenService.generateToken();
    }

    private ResponseEntity<?> checkAuth(String auth) {
        if (adminPassword == null || adminPassword.isBlank()) {
            return ResponseEntity.status(503)
                    .body(Map.of("error", "Admin not configured"));
        }
        if (auth == null || !auth.startsWith("Bearer ")) {
            return ResponseEntity.status(401)
                    .body(Map.of("error", "Unauthorized"));
        }
        String token = auth.substring(7);
        if (!verifyToken(token)) {
            return ResponseEntity.status(401)
                    .body(Map.of("error", "Invalid or expired token"));
        }
        return null;
    }

    private boolean verifyToken(String token) {
        return adminTokenService.verifyToken(token);
    }
}
