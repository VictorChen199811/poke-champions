package com.pokechampions.backend.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class OpggSyncJobService {

    private final OpggRankedSyncService syncService;
    private final OpggCutoffSyncService cutoffSyncService;
    private final boolean syncEnabled;
    private final String syncCron;
    private final String syncZone;

    public OpggSyncJobService(
            OpggRankedSyncService syncService,
            OpggCutoffSyncService cutoffSyncService,
            @Value("${opgg.sync-enabled:false}") boolean syncEnabled,
            @Value("${opgg.sync-cron:0 20 6 * * *}") String syncCron,
            @Value("${opgg.sync-zone:Asia/Taipei}") String syncZone
    ) {
        this.syncService = syncService;
        this.cutoffSyncService = cutoffSyncService;
        this.syncEnabled = syncEnabled;
        this.syncCron = syncCron;
        this.syncZone = syncZone;
    }

    public boolean isSyncEnabled() {
        return syncEnabled;
    }

    public OpggRankedSyncService.SyncResult run(boolean respectSyncEnabled) {
        if (respectSyncEnabled && !syncEnabled) {
            return OpggRankedSyncService.SyncResult.failed("sync-disabled", "opgg.sync-enabled=false");
        }
        OpggRankedSyncService.SyncResult result = syncService.syncBothModes(false);
        lastCutoffResult = cutoffSyncService.syncBothModes();
        return result;
    }

    /** 最近一次分數線同步結果（給管理介面回應用）。 */
    private volatile List<Map<String, Object>> lastCutoffResult = List.of();

    public Map<String, Object> scheduleConfigForAdmin() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobName", "opggRankedDaily");
        m.put("syncEnabled", syncEnabled);
        m.put("syncCron", syncCron);
        m.put("syncZone", syncZone);
        m.put("nextTriggerAt", computeNextTrigger(syncCron, syncZone));
        m.put("status", syncService.status());
        return m;
    }

    public Map<String, Object> toAdminRunResponse(OpggRankedSyncService.SyncResult result) {
        Map<String, Object> out = new LinkedHashMap<>(result.toMap());
        out.put("jobName", "opggRankedDaily");
        out.put("cutoffs", lastCutoffResult);
        out.put("skipped", !syncEnabled && "sync-disabled".equals(result.errorCode()));
        return out;
    }

    private String computeNextTrigger(String cron, String zone) {
        try {
            CronExpression expression = CronExpression.parse(cron);
            ZonedDateTime now = ZonedDateTime.now(ZoneId.of(zone));
            ZonedDateTime next = expression.next(now);
            return next == null ? null : next.toInstant().toString();
        } catch (IllegalArgumentException | DateTimeParseException ex) {
            return "invalid-cron-or-zone";
        }
    }
}
