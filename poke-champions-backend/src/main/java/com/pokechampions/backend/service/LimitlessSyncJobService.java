package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.VgcMetaSnapshot;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Limitless 賽事同步 + VGC 聚合（與 {@link LimitlessSyncScheduler} 每日排程相同邏輯）。
 */
@Service
public class LimitlessSyncJobService {

    private static final Logger log = LoggerFactory.getLogger(LimitlessSyncJobService.class);

    private final LimitlessTournamentSyncService tournamentSyncService;
    private final VgcMetaAggregationService aggregationService;

    private final boolean syncEnabled;
    private final String activeVgcFormat;
    private final String syncCron;

    public LimitlessSyncJobService(
            LimitlessTournamentSyncService tournamentSyncService,
            VgcMetaAggregationService aggregationService,
            @Value("${limitless.sync-enabled:true}") boolean syncEnabled,
            @Value("${limitless.active-vgc-format:M-A}") String activeVgcFormat,
            @Value("${limitless.sync-cron:0 0 6 * * *}") String syncCron) {
        this.tournamentSyncService = tournamentSyncService;
        this.aggregationService = aggregationService;
        this.syncEnabled = syncEnabled;
        this.activeVgcFormat = activeVgcFormat;
        this.syncCron = syncCron;
    }

    public boolean isSyncEnabled() {
        return syncEnabled;
    }

    public String getActiveVgcFormat() {
        return activeVgcFormat;
    }

    public String getSyncCron() {
        return syncCron;
    }

    /**
     * @param respectSyncEnabled true 時若 limitless.sync-enabled=false 則不執行（排程用）
     * @return {@link SyncAggregateResult#runSkipped()} 為 true 表示未執行
     */
    public SyncAggregateResult runSyncAndAggregate(boolean respectSyncEnabled) {
        if (respectSyncEnabled && !syncEnabled) {
            return SyncAggregateResult.notRun();
        }
        log.info("Limitless 同步 + VGC 聚合開始, format={}", activeVgcFormat);
        LimitlessTournamentSyncService.SyncReport report = tournamentSyncService.syncActiveFormat();
        log.info("Limitless 同步報告: {}", report);
        VgcMetaSnapshot snapshot = aggregationService.aggregateForFormat(activeVgcFormat);
        return SyncAggregateResult.completed(report, snapshot);
    }

    public Map<String, Object> scheduleConfigForAdmin() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobName", "limitlessVgcDaily");
        m.put("syncEnabled", syncEnabled);
        m.put("syncCron", syncCron);
        m.put("activeVgcFormat", activeVgcFormat);
        return m;
    }

    public Map<String, Object> toAdminRunResponse(SyncAggregateResult result) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("skipped", result.runSkipped());
        if (result.runSkipped() || result.syncReport() == null) {
            return out;
        }
        LimitlessTournamentSyncService.SyncReport r = result.syncReport();
        out.put("sync", Map.of(
                "game", r.game(),
                "format", r.format(),
                "pagesFetched", r.pagesFetched(),
                "tournamentsTouched", r.tournamentsTouched(),
                "skipped", r.skipped(),
                "standingsRows", r.standingsRows(),
                "errors", r.errors()
        ));
        VgcMetaSnapshot s = result.snapshot();
        if (s != null) {
            out.put("snapshot", Map.of(
                    "id", s.getId(),
                    "format", s.getFormat(),
                    "totalTeams", s.getTotalTeams(),
                    "computedAt", s.getComputedAt()
            ));
        }
        return out;
    }

    public record SyncAggregateResult(
            boolean runSkipped,
            LimitlessTournamentSyncService.SyncReport syncReport,
            VgcMetaSnapshot snapshot) {

        static SyncAggregateResult notRun() {
            return new SyncAggregateResult(true, null, null);
        }

        static SyncAggregateResult completed(
                LimitlessTournamentSyncService.SyncReport syncReport,
                VgcMetaSnapshot snapshot) {
            return new SyncAggregateResult(false, syncReport, snapshot);
        }
    }
}
