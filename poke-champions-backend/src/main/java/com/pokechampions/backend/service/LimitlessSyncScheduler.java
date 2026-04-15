package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 每日同步 Limitless 賽事並重算 VGC 聚合（可關閉）。
 */
@Component
public class LimitlessSyncScheduler {

    private static final Logger log = LoggerFactory.getLogger(LimitlessSyncScheduler.class);

    private final LimitlessTournamentSyncService tournamentSyncService;
    private final VgcMetaAggregationService aggregationService;

    private final boolean syncEnabled;
    private final String activeVgcFormat;

    public LimitlessSyncScheduler(
            LimitlessTournamentSyncService tournamentSyncService,
            VgcMetaAggregationService aggregationService,
            @Value("${limitless.sync-enabled:true}") boolean syncEnabled,
            @Value("${limitless.active-vgc-format:M-A}") String activeVgcFormat) {
        this.tournamentSyncService = tournamentSyncService;
        this.aggregationService = aggregationService;
        this.syncEnabled = syncEnabled;
        this.activeVgcFormat = activeVgcFormat;
    }

    @Scheduled(cron = "${limitless.sync-cron:0 0 6 * * *}")
    public void dailySyncAndAggregate() {
        if (!syncEnabled) {
            return;
        }
        try {
            log.info("排程開始: Limitless 同步 + VGC 聚合, format={}", activeVgcFormat);
            LimitlessTournamentSyncService.SyncReport report = tournamentSyncService.syncActiveFormat();
            log.info("Limitless 同步報告: {}", report);
            aggregationService.aggregateForFormat(activeVgcFormat);
        } catch (Exception e) {
            log.error("排程 Limitless 同步失敗", e);
        }
    }
}
