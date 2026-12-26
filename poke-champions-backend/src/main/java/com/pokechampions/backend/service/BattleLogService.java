package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static com.pokechampions.backend.service.BattleSnapshot.require;

@Service
public class BattleLogService {
    private static final int PAGE_SIZE = 100;
    private final JdbcTemplate db;
    private final ObjectMapper json;

    public BattleLogService(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    @PostConstruct
    void schema() {
        db.execute("""
                CREATE TABLE IF NOT EXISTS battle_log_clock (
                  owner_uid varchar(128) PRIMARY KEY, revision bigint NOT NULL
                )""");
        db.execute("""
                CREATE TABLE IF NOT EXISTS battle_log_entry (
                  owner_uid varchar(128) NOT NULL REFERENCES battle_log_clock(owner_uid) ON DELETE CASCADE,
                  battle_id varchar(64) NOT NULL, revision bigint NOT NULL, payload text,
                  PRIMARY KEY (owner_uid, battle_id), UNIQUE (owner_uid, revision)
                )""");
    }

    // Lock one account until commit. A sequence alone could expose a later revision
    // first and make an incremental reader skip an earlier, uncommitted change.
    private long reserve(String owner, int count) {
        return db.queryForObject("""
                INSERT INTO battle_log_clock(owner_uid, revision) VALUES (?, ?)
                ON CONFLICT (owner_uid) DO UPDATE SET revision = battle_log_clock.revision + EXCLUDED.revision
                RETURNING revision
                """, Long.class, owner, count);
    }

    public record Page(List<Map<String, Object>> changes, boolean more) {}

    public Page changes(String owner, long after) {
        require(after >= 0);
        var rows = db.query("""
                SELECT battle_id, revision, payload FROM battle_log_entry
                WHERE owner_uid = ? AND revision > ? ORDER BY revision LIMIT ?
                """, (rs, i) -> {
            var payload = rs.getString("payload");
            if (payload == null) return Map.<String, Object>of("id", rs.getString("battle_id"),
                    "revision", rs.getLong("revision"), "deleted", true);
            try {
                var battle = json.readValue(payload, new TypeReference<Map<String, Object>>() {});
                battle.put("revision", rs.getLong("revision"));
                return battle;
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("Unreadable battle");
            }
        }, owner, after, PAGE_SIZE + 1);
        return new Page(rows.subList(0, Math.min(rows.size(), PAGE_SIZE)), rows.size() > PAGE_SIZE);
    }

    private String encode(Map<String, Object> battle) {
        BattleSnapshot.validate(battle);
        try {
            String payload = json.writeValueAsString(battle);
            require(payload.getBytes(StandardCharsets.UTF_8).length <= 65536);
            return payload;
        } catch (JsonProcessingException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid battle");
        }
    }

    private void check(int changed) {
        if (changed != 1) throw new ResponseStatusException(HttpStatus.CONFLICT, "Battle changed");
    }

    @Transactional
    public Map<String, Object> save(String owner, Map<String, Object> battle) {
        String payload = encode(battle);
        long expected = ((Number) battle.get("revision")).longValue();
        long next = reserve(owner, 1);
        if (expected == 0) {
            check(db.update("""
                    INSERT INTO battle_log_entry VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING
                    """, owner, battle.get("id"), next, payload));
        } else {
            replace(owner, (String) battle.get("id"), expected, next, payload);
        }
        var saved = new LinkedHashMap<>(battle);
        saved.put("revision", next);
        return saved;
    }

    // A null payload removes the private snapshot and propagates the deletion.
    private void replace(String owner, String id, long expected, long next, String payload) {
        check(db.update("""
                UPDATE battle_log_entry SET payload = ?, revision = ?
                WHERE owner_uid = ? AND battle_id = ? AND revision = ? AND payload IS NOT NULL
                """, payload, next, owner, id, expected));
    }

    @Transactional
    public void delete(String owner, String id, long revision) {
        require(id != null && !id.isEmpty() && id.length() <= 64 && revision > 0);
        replace(owner, id, revision, reserve(owner, 1), null);
    }

    @Transactional
    public int merge(String owner, List<Map<String, Object>> records, boolean restoreDeleted) {
        require(records != null && !records.isEmpty() && records.size() <= 50);
        List<String> payloads = new ArrayList<>();
        for (var b : records) {
            payloads.add(encode(b));
            require(((Number) b.get("revision")).longValue() > 0);
        }
        long revision = reserve(owner, records.size()) - records.size();
        int added = 0;
        for (int i = 0; i < records.size(); i++) {
            // A repeat device import must not resurrect a deleted battle. An
            // explicit JSON backup restore can recover it with a fresh revision.
            added += db.update("""
                    INSERT INTO battle_log_entry VALUES (?, ?, ?, ?)
                    ON CONFLICT (owner_uid, battle_id) DO UPDATE
                    SET revision = EXCLUDED.revision, payload = EXCLUDED.payload
                    WHERE battle_log_entry.payload IS NULL AND ?
                    """, owner, records.get(i).get("id"), ++revision, payloads.get(i), restoreDeleted);
        }
        return added;
    }
}
