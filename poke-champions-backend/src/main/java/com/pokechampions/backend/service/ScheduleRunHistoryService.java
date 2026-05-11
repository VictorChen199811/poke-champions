package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.ScheduleRunHistory;
import com.pokechampions.backend.repository.ScheduleRunHistoryRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class ScheduleRunHistoryService {

    public static final String TRIGGER_MANUAL = "MANUAL";
    public static final String TRIGGER_SCHEDULED = "SCHEDULED";

    public static final String STATUS_SUCCESS = "SUCCESS";
    public static final String STATUS_FAILED = "FAILED";
    public static final String STATUS_SKIPPED = "SKIPPED";

    private final ScheduleRunHistoryRepository repository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public ScheduleRunHistoryService(ScheduleRunHistoryRepository repository) {
        this.repository = repository;
    }

    public void record(String triggerType,
                       String status,
                       Instant startedAt,
                       Instant finishedAt,
                       String message,
                       Map<String, Object> result) {
        ScheduleRunHistory row = new ScheduleRunHistory();
        row.setTriggerType(triggerType);
        row.setStatus(status);
        row.setStartedAt(startedAt != null ? startedAt : Instant.now());
        row.setFinishedAt(finishedAt != null ? finishedAt : Instant.now());
        row.setMessage(message);
        row.setResultJson(toJson(result));
        repository.save(row);
    }

    public List<Map<String, Object>> latestForAdmin(int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 100));
        return repository.findAllByOrderByStartedAtDesc(PageRequest.of(0, safeLimit)).stream()
                .map(this::toAdminItem)
                .toList();
    }

    private String toJson(Map<String, Object> result) {
        if (result == null || result.isEmpty()) return null;
        try {
            return objectMapper.writeValueAsString(result);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, Object> toAdminItem(ScheduleRunHistory row) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", row.getId());
        out.put("triggerType", row.getTriggerType());
        out.put("status", row.getStatus());
        out.put("startedAt", row.getStartedAt());
        out.put("finishedAt", row.getFinishedAt());
        out.put("message", row.getMessage());

        Map<String, Object> parsedResult = parseJson(row.getResultJson());
        out.put("result", parsedResult);
        if (!parsedResult.isEmpty()) {
            out.put("sync", parsedResult.get("sync"));
            out.put("snapshot", parsedResult.get("snapshot"));
        }
        return out;
    }

    private Map<String, Object> parseJson(String raw) {
        if (raw == null || raw.isBlank()) return Map.of();
        try {
            return objectMapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of("raw", raw);
        }
    }
}
