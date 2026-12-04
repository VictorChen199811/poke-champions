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
 * 管理較長的招式同步工作。狀態保存在記憶體中，Cloud Run 執行個體重啟後會清除；
 * 同步結果本身已採冪等寫入，因此可安全重新啟動工作。
 */
@Service
public class RosterMoveSyncJobService {

    private static final Logger log = LoggerFactory.getLogger(RosterMoveSyncJobService.class);

    private final MoveSyncService moveSyncService;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<String, JobState> jobs = new ConcurrentHashMap<>();

    public RosterMoveSyncJobService(MoveSyncService moveSyncService) {
        this.moveSyncService = moveSyncService;
    }

    public JobStatus start(MoveSyncService.MoveLearnerSyncMode mode, Map<String, String> pokemonPageUrls) {
        if (mode == null) throw new IllegalArgumentException("mode is required");
        if (mode == MoveSyncService.MoveLearnerSyncMode.ROSTER_DELTA
                && (pokemonPageUrls == null || pokemonPageUrls.isEmpty())) {
            throw new IllegalArgumentException("ROSTER_DELTA requires pokemonPageUrls");
        }

        String id = UUID.randomUUID().toString();
        JobState state = new JobState(id, mode.name(), JobStatusType.QUEUED, Instant.now(), null, null, null,
                0, 0, 0, 0);
        jobs.put(id, state);
        executor.submit(() -> run(id, mode, pokemonPageUrls == null ? Map.of() : Map.copyOf(pokemonPageUrls)));
        return state.toStatus();
    }

    public JobStatus get(String id) {
        JobState state = jobs.get(id);
        if (state == null) throw new JobNotFoundException(id);
        return state.toStatus();
    }

    private void run(String id, MoveSyncService.MoveLearnerSyncMode mode, Map<String, String> pokemonPageUrls) {
        jobs.computeIfPresent(id, (key, state) -> state.withStatus(JobStatusType.RUNNING));
        try {
            Object result = mode == MoveSyncService.MoveLearnerSyncMode.ROSTER_DELTA
                    ? moveSyncService.syncRosterDeltaMoves(pokemonPageUrls)
                    : moveSyncService.syncPokemonMovesFromGame8(mode,
                        progress -> jobs.computeIfPresent(id, (key, state) -> state.withProgress(progress)));
            jobs.computeIfPresent(id, (key, state) -> state.completed(result));
        } catch (Throwable e) {
            log.error("招式同步工作失敗: id={}, mode={}", id, mode, e);
            jobs.computeIfPresent(id, (key, state) -> state.failed(
                    e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }

    public enum JobStatusType { QUEUED, RUNNING, SUCCEEDED, FAILED }

    public record JobStatus(
            String id,
            String mode,
            JobStatusType status,
            Instant startedAt,
            Instant finishedAt,
            Object result,
            String error,
            int total,
            int completed,
            int linked,
            int failed
    ) {}

    private record JobState(
            String id,
            String mode,
            JobStatusType status,
            Instant startedAt,
            Instant finishedAt,
            Object result,
            String error,
            int total,
            int completed,
            int linked,
            int failed
    ) {
        JobState withStatus(JobStatusType newStatus) {
            return new JobState(id, mode, newStatus, startedAt, finishedAt, result, error,
                    total, completed, linked, failed);
        }

        JobState withProgress(MoveSyncService.MoveLearnerSyncProgress progress) {
            return new JobState(id, mode, status, startedAt, finishedAt, result, error,
                    progress.total(), progress.completed(), progress.linked(), progress.failed());
        }

        JobState completed(Object newResult) {
            return new JobState(id, mode, JobStatusType.SUCCEEDED, startedAt, Instant.now(), newResult, null,
                    total, completed, linked, failed);
        }

        JobState failed(String newError) {
            return new JobState(id, mode, JobStatusType.FAILED, startedAt, Instant.now(), null, newError,
                    total, completed, linked, failed);
        }

        JobStatus toStatus() {
            return new JobStatus(id, mode, status, startedAt, finishedAt, result, error,
                    total, completed, linked, failed);
        }
    }

    public static class JobNotFoundException extends RuntimeException {
        public JobNotFoundException(String id) {
            super("Roster move sync job not found: " + id);
        }
    }
}
