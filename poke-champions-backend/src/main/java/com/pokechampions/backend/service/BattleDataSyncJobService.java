package com.pokechampions.backend.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;

/** Battle Data 排位同步的開關、排程設定與管理端回應格式。 */
@Service
public class BattleDataSyncJobService {

    public static final String JOB_NAME = "battleDataRankedDaily";

    private final BattleDataSyncService syncService;
    private final boolean syncEnabled;
    private final String syncCron;
    private final String syncZone;

    public BattleDataSyncJobService(
            BattleDataSyncService syncService,
            @Value("${battle-data.sync-enabled:true}") boolean syncEnabled,
            @Value("${battle-data.sync-cron:0 40 13 * * *}") String syncCron,
            @Value("${battle-data.sync-zone:Asia/Taipei}") String syncZone
    ) {
        this.syncService = syncService;
        this.syncEnabled = syncEnabled;
        this.syncCron = syncCron;
        this.syncZone = syncZone;
    }

    /** @param respectSyncEnabled 排程觸發時為 true（關閉時略過）；管理員手動執行為 false。 */
    public OpggRankedSyncService.SyncResult run(boolean respectSyncEnabled) {
        if (respectSyncEnabled && !syncEnabled) {
            return OpggRankedSyncService.SyncResult.failed("sync-disabled", "battle-data.sync-enabled=false");
        }
        return syncService.syncBothModes();
    }

    public Map<String, Object> scheduleConfigForAdmin() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jobName", JOB_NAME);
        m.put("source", BattleDataSyncService.SOURCE);
        m.put("syncEnabled", syncEnabled);
        m.put("syncCron", syncCron);
        m.put("syncZone", syncZone);
        m.put("nextTriggerAt", computeNextTrigger());
        m.put("status", syncService.status());
        return m;
    }

    public Map<String, Object> toAdminRunResponse(OpggRankedSyncService.SyncResult result) {
        Map<String, Object> out = new LinkedHashMap<>(result.toMap());
        out.put("jobName", JOB_NAME);
        out.put("skipped", "sync-disabled".equals(result.errorCode()));
        return out;
    }

    private String computeNextTrigger() {
        try {
            ZonedDateTime next = CronExpression.parse(syncCron).next(ZonedDateTime.now(ZoneId.of(syncZone)));
            return next == null ? null : next.toInstant().toString();
        } catch (IllegalArgumentException | DateTimeParseException ex) {
            return "invalid-cron-or-zone";
        }
    }
}
