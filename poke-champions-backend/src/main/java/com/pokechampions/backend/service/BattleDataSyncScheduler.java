package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Map;

/** 程式內每日排程；部署在 Cloud Run 時可關閉並改由 Cloud Scheduler 呼叫內部端點。 */
@Component
@ConditionalOnProperty(name = "battle-data.in-app-scheduler-enabled", havingValue = "true", matchIfMissing = true)
public class BattleDataSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(BattleDataSyncScheduler.class);

    private final BattleDataSyncJobService jobService;
    private final ScheduleRunHistoryService historyService;

    public BattleDataSyncScheduler(BattleDataSyncJobService jobService, ScheduleRunHistoryService historyService) {
        this.jobService = jobService;
        this.historyService = historyService;
    }

    @Scheduled(cron = "${battle-data.sync-cron:0 40 13 * * *}", zone = "${battle-data.sync-zone:Asia/Taipei}")
    public void dailySync() {
        Instant startedAt = Instant.now();
        try {
            OpggRankedSyncService.SyncResult result = jobService.run(true);
            boolean skipped = "sync-disabled".equals(result.errorCode());
            historyService.record(
                    ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    skipped ? ScheduleRunHistoryService.STATUS_SKIPPED
                            : (result.ok() ? ScheduleRunHistoryService.STATUS_SUCCESS
                            : ScheduleRunHistoryService.STATUS_FAILED),
                    startedAt, Instant.now(), result.message(), jobService.toAdminRunResponse(result));
            if (!skipped && !result.ok()) {
                log.warn("Battle Data 排程失敗，保留既有快照: {}", result.message());
            }
        } catch (Exception e) {
            historyService.record(ScheduleRunHistoryService.TRIGGER_SCHEDULED,
                    ScheduleRunHistoryService.STATUS_FAILED, startedAt, Instant.now(), e.getMessage(),
                    Map.of("jobName", BattleDataSyncJobService.JOB_NAME));
            log.error("Battle Data 排程例外", e);
        }
    }
}
