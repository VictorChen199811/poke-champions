package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Map;

@Component
@ConditionalOnProperty(name = "opgg.in-app-scheduler-enabled", havingValue = "true", matchIfMissing = true)
public class OpggSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(OpggSyncScheduler.class);

    private final OpggSyncJobService jobService;
    private final ScheduleRunHistoryService historyService;

    public OpggSyncScheduler(OpggSyncJobService jobService, ScheduleRunHistoryService historyService) {
        this.jobService = jobService;
        this.historyService = historyService;
    }

    @Scheduled(
            cron = "${opgg.sync-cron:0 20 6 * * *}",
            zone = "${opgg.sync-zone:Asia/Taipei}"
    )
    public void dailySync() {
        Instant startedAt = Instant.now();
        try {
            OpggRankedSyncService.SyncResult result = jobService.run(true);
            boolean skipped = !result.ok() && "sync-disabled".equals(result.errorCode());
            historyService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    skipped
                            ? ScheduleRunHistoryService.STATUS_SKIPPED
                            : (result.ok() ? ScheduleRunHistoryService.STATUS_SUCCESS
                            : ScheduleRunHistoryService.STATUS_FAILED),
                    startedAt,
                    Instant.now(),
                    result.message(),
                    jobService.toAdminRunResponse(result)
            );
            if (skipped) {
                log.info("OP.GG 排程略過（sync-enabled=false）");
            } else if (result.ok()) {
                log.info("OP.GG 排程完成: {}", result.toMap());
            } else {
                log.warn("OP.GG 排程失敗，保留既有快照: {}", result.message());
            }
        } catch (Exception e) {
            historyService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_FAILED,
                    startedAt,
                    Instant.now(),
                    e.getMessage(),
                    Map.of("jobName", "opggRankedDaily")
            );
            log.error("OP.GG 排程例外", e);
        }
    }
}
