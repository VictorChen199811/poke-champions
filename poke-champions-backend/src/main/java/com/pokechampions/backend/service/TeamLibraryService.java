package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Only references and private categories are synced. Access to teams is checked on every lookup. */
@Service
public class TeamLibraryService {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    public static final int MAX_SAVED = 300;
    public static final int MAX_COMPARE = 3;

    public TeamLibraryService(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    @PostConstruct
    void schema() {
        db.execute("""
                CREATE TABLE IF NOT EXISTS team_library (
                    owner_uid varchar(128) PRIMARY KEY,
                    revision bigint NOT NULL,
                    payload text NOT NULL
                )""");
    }

    public record Snapshot(long revision, JsonNode book) {}

    public Snapshot read(String owner, long known) {
        require(known >= -1);
        var rows = db.query("""
                SELECT revision, CASE WHEN revision <> ? THEN payload END AS payload
                FROM team_library WHERE owner_uid = ?
                """, (rs, i) -> {
            String data = rs.getString("payload");
            try {
                return new Snapshot(rs.getLong("revision"), data == null ? null : json.readTree(data));
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("Unreadable team library", e);
            }
        }, known, owner);
        if (rows.isEmpty()) {
            var empty = json.createObjectNode();
            for (var key : List.of("folders", "favorites", "compare")) empty.putArray(key);
            return known == 0 ? null : new Snapshot(0, empty);
        }
        return rows.getFirst().revision() == known ? null : rows.getFirst();
    }

    public long save(String owner, JsonNode input) {
        var revision = input.path("revision");
        require(revision.isIntegralNumber() && revision.canConvertToLong() && revision.longValue() >= 0);
        long expected = revision.longValue();
        var book = input.path("book");
        validate(book);
        String data = book.toString();
        int changed = expected == 0
                ? db.update("INSERT INTO team_library(owner_uid,revision,payload) VALUES (?,1,?) ON CONFLICT DO NOTHING", owner, data)
                : db.update("UPDATE team_library SET payload=?,revision=revision+1 WHERE owner_uid=? AND revision=?",
                        data, owner, expected);
        if (changed != 1) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return expected + 1;
    }

    public static boolean validCode(String code) {
        return code != null && code.matches("[A-Za-z0-9_-]{1,12}");
    }

    private static void require(boolean valid) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private static void validate(JsonNode book) {
        require(book.isObject() && book.size() == 3);
        var folders = book.path("folders");
        var favorites = book.path("favorites");
        var compare = book.path("compare");
        require(folders.isArray() && folders.size() <= 30);
        require(favorites.isArray() && favorites.size() <= MAX_SAVED);
        require(compare.isArray() && compare.size() <= MAX_COMPARE);
        Set<String> ids = new HashSet<>();
        Set<String> names = new HashSet<>();
        for (var folder : folders) {
            String id = folder.path("id").textValue();
            String name = folder.path("name").textValue();
            require(folder.size() == 2 && id != null && id.matches("[A-Za-z0-9_-]{1,64}") && ids.add(id));
            require(name != null && !name.isBlank() && name.equals(name.strip()) && name.length() <= 32
                    && name.chars().noneMatch(Character::isISOControl) && names.add(name.toLowerCase(Locale.ROOT)));
        }
        Set<String> saved = new HashSet<>();
        for (var entry : favorites) {
            String code = entry.path("code").textValue();
            String folder = entry.path("folder").textValue();
            require(entry.size() == 2 && validCode(code) && saved.add(code));
            require(folder != null && (folder.isEmpty() || ids.contains(folder)));
        }
        Set<String> selected = new HashSet<>();
        for (var code : compare) require(validCode(code.textValue()) && selected.add(code.textValue()));
    }
}
