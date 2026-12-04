package com.pokechampions.backend.service;

import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 以背景工作執行 {@link ChampionsDataSyncService}（逐筆呼叫 PokeAPI，可能超過 Cloud Run 請求逾時）。
 * 狀態保存在記憶體中；執行個體重啟後需重新啟動工作。
 */
@Service
public class ChampionsDataSyncJobService {

    private static final Logger log = LoggerFactory.getLogger(ChampionsDataSyncJobService.class);

    public enum Kind { MOVES, ITEMS, LEARNSETS }

    public enum Status { QUEUED, RUNNING, SUCCEEDED, FAILED }

    public record JobStatus(String id, Kind kind, boolean dryRun, boolean prune, Status status,
                            Instant startedAt, Instant finishedAt, Object result, String error) {}

    private final ChampionsDataSyncService syncService;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<String, JobStatus> jobs = new ConcurrentHashMap<>();

    public ChampionsDataSyncJobService(ChampionsDataSyncService syncService) {
        this.syncService = syncService;
    }

    public JobStatus start(Kind kind, boolean dryRun, boolean prune) {
        if (kind == null) throw new IllegalArgumentException("kind is required");
        String id = UUID.randomUUID().toString();
        JobStatus queued = new JobStatus(id, kind, dryRun, prune, Status.QUEUED, Instant.now(), null, null, null);
        jobs.put(id, queued);
        executor.submit(() -> run(queued));
        return queued;
    }

    public JobStatus get(String id) {
        JobStatus status = jobs.get(id);
        if (status == null) throw new JobNotFoundException(id);
        return status;
    }

    private void run(JobStatus job) {
        jobs.put(job.id(), withStatus(job, Status.RUNNING, null, null));
        try {
            Object result = switch (job.kind()) {
                case MOVES -> syncService.syncMoves(job.dryRun());
                case ITEMS -> syncService.syncItems(job.dryRun());
                case LEARNSETS -> syncService.syncLearnsets(job.dryRun(), job.prune());
            };
            jobs.put(job.id(), withStatus(job, Status.SUCCEEDED, result, null));
        } catch (Exception e) {
            log.error("官方資料同步工作失敗: {} {}", job.kind(), job.id(), e);
            jobs.put(job.id(), withStatus(job, Status.FAILED, null, e.getMessage()));
        }
    }

    private static JobStatus withStatus(JobStatus job, Status status, Object result, String error) {
        Instant finished = status == Status.SUCCEEDED || status == Status.FAILED ? Instant.now() : null;
        return new JobStatus(job.id(), job.kind(), job.dryRun(), job.prune(), status,
                job.startedAt(), finished, result, error);
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }

    public static class JobNotFoundException extends RuntimeException {
        public JobNotFoundException(String id) {
            super("Job not found: " + id);
        }
    }
}
