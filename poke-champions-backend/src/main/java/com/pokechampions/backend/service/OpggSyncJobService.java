package com.pokechampions.backend.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class OpggSyncJobService {

    private final OpggRankedSyncService syncService;
    private final boolean syncEnabled;
    private final String syncCron;
    private final String syncZone;

    public OpggSyncJobService(
            OpggRankedSyncService syncService,
            @Value("${opgg.sync-enabled:false}") boolean syncEnabled,
            @Value("${opgg.sync-cron:0 20 6 * * *}") String syncCron,
            @Value("${opgg.sync-zone:Asia/Taipei}") String syncZone
    ) {
        this.syncService = syncService;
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
        return syncService.syncBothModes(false);
    }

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
