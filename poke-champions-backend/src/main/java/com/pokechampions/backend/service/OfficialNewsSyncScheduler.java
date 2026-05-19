package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "official-news.scheduler-enabled", havingValue = "true", matchIfMissing = true)
public class OfficialNewsSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(OfficialNewsSyncScheduler.class);
    private final OfficialNewsSyncService newsSyncService;

    public OfficialNewsSyncScheduler(OfficialNewsSyncService newsSyncService) {
        this.newsSyncService = newsSyncService;
    }

    @Scheduled(
            cron = "${official-news.sync-cron:0 20 6 * * *}",
            zone = "${official-news.sync-zone:Asia/Taipei}"
    )
    public void syncDaily() {
        try {
            OfficialNewsSyncService.SyncResult result = newsSyncService.syncAll();
            log.info("官方消息排程完成: created={} updated={} skipped={} failedLocales={}",
                    result.created(), result.updated(), result.skipped(), result.failedLocales());
        } catch (Exception e) {
            log.error("官方消息排程失敗", e);
        }
    }
}
