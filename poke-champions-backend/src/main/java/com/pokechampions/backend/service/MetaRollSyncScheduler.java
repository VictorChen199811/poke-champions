package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Map;

/** MetaRoll 同步的程式內排程；Cloud Run 上也可改由 Cloud Scheduler 呼叫 /api/internal/scheduler/metaroll/run。 */
@Component
@ConditionalOnProperty(name = "metaroll.in-app-scheduler-enabled", havingValue = "true", matchIfMissing = true)
public class MetaRollSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(MetaRollSyncScheduler.class);

    private final MetaRollSyncService syncService;
    private final ScheduleRunHistoryService historyService;

    public MetaRollSyncScheduler(MetaRollSyncService syncService, ScheduleRunHistoryService historyService) {
        this.syncService = syncService;
        this.historyService = historyService;
    }

    @Scheduled(cron = "${metaroll.sync-cron:0 20 1/6 * * *}", zone = "${metaroll.sync-zone:Asia/Taipei}")
    public void scheduledSync() {
        Instant startedAt = Instant.now();
        try {
            Map<String, Object> result = syncService.run(true);
            historyService.record(ScheduleRunHistoryService.TRIGGER_SCHEDULED, statusOf(result),
                    startedAt, Instant.now(), String.valueOf(result.get("message")), result);
        } catch (Exception e) {
            historyService.record(ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_FAILED, startedAt, Instant.now(), e.getMessage(),
                    Map.of("jobName", MetaRollSyncService.JOB_NAME));
            log.error("MetaRoll 排程例外", e);
        }
    }

    public static String statusOf(Map<String, Object> result) {
        if (Boolean.TRUE.equals(result.get("skipped"))) return ScheduleRunHistoryService.STATUS_SKIPPED;
        return Boolean.TRUE.equals(result.get("ok"))
                ? ScheduleRunHistoryService.STATUS_SUCCESS : ScheduleRunHistoryService.STATUS_FAILED;
    }
}
