package com.pokechampions.backend.controller;

import com.pokechampions.backend.service.BattleDataSyncJobService;
import com.pokechampions.backend.service.MetaRollSyncScheduler;
import com.pokechampions.backend.service.MetaRollSyncService;
import com.pokechampions.backend.service.LimitlessSyncJobService;
import com.pokechampions.backend.service.OpggRankedSyncService;
import com.pokechampions.backend.service.OpggSyncJobService;
import com.pokechampions.backend.service.ScheduleRunHistoryService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/internal/scheduler")
@Tag(name = "Cloud Scheduler", description = "Cloud Scheduler 觸發端點（機器對機器）。")
public class CloudSchedulerController {

    private static final String SCHEDULER_TOKEN_HEADER = "X-Scheduler-Token";

    private final LimitlessSyncJobService limitlessSyncJobService;
    private final OpggSyncJobService opggSyncJobService;
    private final BattleDataSyncJobService battleDataSyncJobService;
    private final MetaRollSyncService metaRollSyncService;
    private final ScheduleRunHistoryService scheduleRunHistoryService;
    private final String schedulerToken;

    public CloudSchedulerController(
            LimitlessSyncJobService limitlessSyncJobService,
            OpggSyncJobService opggSyncJobService,
            BattleDataSyncJobService battleDataSyncJobService,
            MetaRollSyncService metaRollSyncService,
            ScheduleRunHistoryService scheduleRunHistoryService,
            @Value("${scheduler.limitless.token:}") String schedulerToken) {
        this.limitlessSyncJobService = limitlessSyncJobService;
        this.opggSyncJobService = opggSyncJobService;
        this.battleDataSyncJobService = battleDataSyncJobService;
        this.metaRollSyncService = metaRollSyncService;
        this.scheduleRunHistoryService = scheduleRunHistoryService;
        this.schedulerToken = schedulerToken;
    }

    @PostMapping("/limitless/run")
    @Operation(summary = "由 Cloud Scheduler 觸發 Limitless 同步與 VGC 聚合（會尊重 sync-enabled 設定）")
    public ResponseEntity<?> runLimitlessDaily(
            @RequestHeader(value = SCHEDULER_TOKEN_HEADER, required = false) String schedulerHeaderToken) {
        if (schedulerToken == null || schedulerToken.isBlank()) {
            return ResponseEntity.status(503)
                    .body(Map.of("error", "Scheduler token not configured"));
        }
        if (!constantTimeEquals(schedulerToken, schedulerHeaderToken)) {
            return ResponseEntity.status(401)
                    .body(Map.of("error", "Unauthorized scheduler token"));
        }

        Instant startedAt = Instant.now();
        try {
            LimitlessSyncJobService.SyncAggregateResult result = limitlessSyncJobService.runSyncAndAggregate(true);
            Map<String, Object> body = new LinkedHashMap<>(limitlessSyncJobService.toAdminRunResponse(result));
            Instant finishedAt = Instant.now();
            body.put("finishedAt", finishedAt.toString());
            body.put("source", "cloud-scheduler");

            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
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
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    finishedAt,
                    e.getMessage(),
                    Map.of("source", "cloud-scheduler")
            );
            return ResponseEntity.status(500)
                    .body(Map.of("error", e.getMessage() != null ? e.getMessage() : "Scheduler run failed"));
        }
    }

    @PostMapping("/opgg/run")
    @Operation(summary = "由 Cloud Scheduler 觸發 OP.GG 排名同步（會尊重 opgg.sync-enabled）")
    public ResponseEntity<?> runOpggDaily(
            @RequestHeader(value = SCHEDULER_TOKEN_HEADER, required = false) String schedulerHeaderToken) {
        ResponseEntity<?> authError = unauthorizedIfInvalid(schedulerHeaderToken);
        if (authError != null) {
            return authError;
        }
        Instant startedAt = Instant.now();
        try {
            OpggRankedSyncService.SyncResult result = opggSyncJobService.run(true);
            Map<String, Object> body = new LinkedHashMap<>(opggSyncJobService.toAdminRunResponse(result));
            Instant finishedAt = Instant.now();
            body.put("finishedAt", finishedAt.toString());
            body.put("source", "cloud-scheduler");
            boolean skipped = !result.ok() && "sync-disabled".equals(result.errorCode());
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    skipped
                            ? ScheduleRunHistoryService.STATUS_SKIPPED
                            : (result.ok() ? ScheduleRunHistoryService.STATUS_SUCCESS
                            : ScheduleRunHistoryService.STATUS_FAILED),
                    startedAt,
                    finishedAt,
                    result.message(),
                    body
            );
            return ResponseEntity.ok(body);
        } catch (Exception e) {
            Instant finishedAt = Instant.now();
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    finishedAt,
                    e.getMessage(),
                    Map.of("source", "cloud-scheduler", "jobName", "opggRankedDaily")
            );
            return ResponseEntity.status(500)
                    .body(Map.of("error", e.getMessage() != null ? e.getMessage() : "OP.GG scheduler run failed"));
        }
    }

    @PostMapping("/battle-data/run")
    @Operation(summary = "由 Cloud Scheduler 觸發 Battle Data 排位同步（會尊重 battle-data.sync-enabled）")
    public ResponseEntity<?> runBattleDataDaily(
            @RequestHeader(value = SCHEDULER_TOKEN_HEADER, required = false) String schedulerHeaderToken) {
        ResponseEntity<?> authError = unauthorizedIfInvalid(schedulerHeaderToken);
        if (authError != null) {
            return authError;
        }
        Instant startedAt = Instant.now();
        try {
            OpggRankedSyncService.SyncResult result = battleDataSyncJobService.run(true);
            Map<String, Object> body = new LinkedHashMap<>(battleDataSyncJobService.toAdminRunResponse(result));
            Instant finishedAt = Instant.now();
            body.put("finishedAt", finishedAt.toString());
            body.put("source", "cloud-scheduler");
            boolean skipped = "sync-disabled".equals(result.errorCode());
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    skipped ? ScheduleRunHistoryService.STATUS_SKIPPED
                            : (result.ok() ? ScheduleRunHistoryService.STATUS_SUCCESS
                            : ScheduleRunHistoryService.STATUS_FAILED),
                    startedAt, finishedAt, result.message(), body);
            return ResponseEntity.ok(body);
        } catch (Exception e) {
            scheduleRunHistoryService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED, ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt, Instant.now(), e.getMessage(),
                    Map.of("source", "cloud-scheduler", "jobName", BattleDataSyncJobService.JOB_NAME));
            return ResponseEntity.status(500)
                    .body(Map.of("error", e.getMessage() != null ? e.getMessage() : "Battle Data scheduler run failed"));
        }
    }

    @PostMapping("/metaroll/run")
    @Operation(summary = "由 Cloud Scheduler 觸發 MetaRoll 雙打同步（會尊重 metaroll.sync-enabled）")
    public ResponseEntity<?> runMetaRoll(
            @RequestHeader(value = SCHEDULER_TOKEN_HEADER, required = false) String schedulerHeaderToken) {
        ResponseEntity<?> authError = unauthorizedIfInvalid(schedulerHeaderToken);
        if (authError != null) {
            return authError;
        }
        Instant startedAt = Instant.now();
        Map<String, Object> body = new LinkedHashMap<>(metaRollSyncService.run(true));
        Instant finishedAt = Instant.now();
        body.put("finishedAt", finishedAt.toString());
        body.put("source", "cloud-scheduler");
        scheduleRunHistoryService.record(ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                MetaRollSyncScheduler.statusOf(body), startedAt, finishedAt,
                String.valueOf(body.get("message")), body);
        return ResponseEntity.ok(body);
    }

    private ResponseEntity<?> unauthorizedIfInvalid(String schedulerHeaderToken) {
        if (schedulerToken == null || schedulerToken.isBlank()) {
            return ResponseEntity.status(503)
                    .body(Map.of("error", "Scheduler token not configured"));
        }
        if (!constantTimeEquals(schedulerToken, schedulerHeaderToken)) {
            return ResponseEntity.status(401)
                    .body(Map.of("error", "Unauthorized scheduler token"));
        }
        return null;
    }

    private boolean constantTimeEquals(String expected, String provided) {
        if (expected == null || provided == null) {
            return false;
        }
        byte[] expectedBytes = expected.getBytes(StandardCharsets.UTF_8);
        byte[] providedBytes = provided.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expectedBytes, providedBytes);
    }
}
