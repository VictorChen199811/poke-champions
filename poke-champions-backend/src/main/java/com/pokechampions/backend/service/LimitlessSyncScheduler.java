package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 每日同步 Limitless 賽事並重算 VGC 聚合（可關閉）。
 */
@Component
public class LimitlessSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(LimitlessSyncScheduler.class);

    private final LimitlessSyncJobService jobService;

    public LimitlessSyncScheduler(LimitlessSyncJobService jobService) {
        this.jobService = jobService;
    }

    @Scheduled(cron = "${limitless.sync-cron:0 0 6 * * *}")
    public void dailySyncAndAggregate() {
        try {
            LimitlessSyncJobService.SyncAggregateResult result = jobService.runSyncAndAggregate(true);
            if (result.runSkipped()) {
                return;
            }
            log.info("排程完成: Limitless 同步 + VGC 聚合, sync={}", result.syncReport());
        } catch (Exception e) {
            log.error("排程 Limitless 同步失敗", e);
        }
    }
}
