package com.pokechampions.backend.controller;

import com.pokechampions.backend.service.LimitlessSyncJobService;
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
    private final ScheduleRunHistoryService scheduleRunHistoryService;
    private final String schedulerToken;

    public CloudSchedulerController(
            LimitlessSyncJobService limitlessSyncJobService,
            ScheduleRunHistoryService scheduleRunHistoryService,
            @Value("${scheduler.limitless.token:}") String schedulerToken) {
        this.limitlessSyncJobService = limitlessSyncJobService;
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

    private boolean constantTimeEquals(String expected, String provided) {
        if (expected == null || provided == null) {
            return false;
        }
        byte[] expectedBytes = expected.getBytes(StandardCharsets.UTF_8);
        byte[] providedBytes = provided.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expectedBytes, providedBytes);
    }
}
