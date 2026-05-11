package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;

import java.time.Instant;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 每日同步 Limitless 賽事並重算 VGC 聚合（可關閉）。
 */
@Component
@ConditionalOnProperty(name = "limitless.in-app-scheduler-enabled", havingValue = "true", matchIfMissing = true)
public class LimitlessSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(LimitlessSyncScheduler.class);

    private final LimitlessSyncJobService jobService;
    private final ScheduleRunHistoryService historyService;

    public LimitlessSyncScheduler(LimitlessSyncJobService jobService,
                                  ScheduleRunHistoryService historyService) {
        this.jobService = jobService;
        this.historyService = historyService;
    }

    @PostConstruct
    public void logScheduleBootstrap() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("serverZone", ZoneId.systemDefault().getId());
        data.put("syncEnabled", jobService.isSyncEnabled());
        data.put("syncCron", jobService.getSyncCron());
        data.put("syncZone", jobService.getSyncZone());
        data.put("nextTriggerAt", jobService.scheduleConfigForAdmin().get("nextTriggerAt"));
        log.info("排程初始化資訊: {}", data);
    }

    @Scheduled(
            cron = "${limitless.sync-cron:0 0 6 * * *}",
            zone = "${limitless.sync-zone:Asia/Taipei}"
    )
    public void dailySyncAndAggregate() {
        Instant startedAt = Instant.now();
        try {
            LimitlessSyncJobService.SyncAggregateResult result = jobService.runSyncAndAggregate(true);
            if (result.runSkipped()) {
                historyService.record(
                        ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                        ScheduleRunHistoryService.STATUS_SKIPPED,
                        startedAt,
                        Instant.now(),
                        "sync-disabled",
                        Map.of("skipped", true)
                );
                return;
            }
            Map<String, Object> resultBody = new LinkedHashMap<>(jobService.toAdminRunResponse(result));
            historyService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_SUCCESS,
                    startedAt,
                    Instant.now(),
                    null,
                    resultBody
            );
            log.info("排程完成: Limitless 同步 + VGC 聚合, sync={}", result.syncReport());
        } catch (Exception e) {
            historyService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    Instant.now(),
                    e.getMessage(),
                    Map.of()
            );
            log.error("排程 Limitless 同步失敗", e);
        }
    }
}
