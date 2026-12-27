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
import java.util.Set;

@Service
public class PlannerService {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    public PlannerService(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    @PostConstruct
    void schema() {
        db.execute("""
                CREATE TABLE IF NOT EXISTS build_planner (
                  owner_uid varchar(128) PRIMARY KEY,
                  revision bigint NOT NULL,
                  payload text NOT NULL
                )""");
    }

    public record Snapshot(long revision, JsonNode book) {}

    // Polling a known revision never transfers the stored JSON from PostgreSQL.
    public Snapshot read(String owner, long known) {
        require(known >= -1);
        var rows = db.query("""
                SELECT revision, CASE WHEN revision <> ? THEN payload END AS payload
                FROM build_planner WHERE owner_uid = ?
                """, (rs, i) -> {
            var raw = rs.getString("payload");
            try {
                return new Snapshot(rs.getLong("revision"), raw == null ? null : json.readTree(raw));
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("Unreadable planner");
            }
        }, known, owner);
        if (rows.isEmpty()) {
            if (known == 0) return null;
            var book = json.createObjectNode();
            book.putArray("rivals");
            book.putArray("goals");
            return new Snapshot(0, book);
        }
        return rows.get(0).revision() == known ? null : rows.get(0);
    }

    // One conditional statement publishes both collections. A concurrent device
    // cannot overwrite another revision or leave goals pointing at removed rivals.
    public long save(String owner, JsonNode input) {
        var revision = input.path("revision");
        require(revision.isIntegralNumber() && revision.canConvertToLong() && revision.longValue() >= 0);
        long expected = revision.longValue();
        var book = input.path("book");
        validate(book);
        String payload;
        try {
            byte[] bytes = json.writeValueAsBytes(book);
            if (bytes.length > 2_000_000) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            payload = new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
        } catch (JsonProcessingException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        int changed = expected == 0
                ? db.update("INSERT INTO build_planner(owner_uid, revision, payload) VALUES (?, 1, ?) ON CONFLICT DO NOTHING", owner, payload)
                : db.update("UPDATE build_planner SET payload = ?, revision = revision + 1 WHERE owner_uid = ? AND revision = ?",
                        payload, owner, expected);
        if (changed != 1) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return expected + 1;
    }

    private static void require(boolean valid) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid planner");
    }

    private static String id(JsonNode node) {
        require(node.isTextual() && node.asText().matches("[a-zA-Z0-9_-]{1,100}"));
        return node.asText();
    }

    private static void checkSpread(JsonNode side) {
        id(side.path("p"));
        var points = side.path("sp");
        var nature = side.path("n");
        require(points.isArray() && points.size() == 6 && nature.isArray() && nature.size() == 5);
        for (var p : points) require(p.isIntegralNumber() && p.canConvertToInt() && p.asInt() >= 0 && p.asInt() <= 32);
        for (var n : nature) require(n.isIntegralNumber() && n.canConvertToInt() && n.asInt() >= -1 && n.asInt() <= 1);
    }

    static void validate(JsonNode book) {
        var rivals = book.path("rivals");
        var goals = book.path("goals");
        require(book.isObject() && book.size() == 2 && rivals.isArray() && goals.isArray());
        if (rivals.size() > 1000 || goals.size() > 3000) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        Set<String> ids = new HashSet<>();
        for (var r : rivals) {
            require(ids.add(id(r.path("id"))) && r.path("name").isTextual() && r.path("name").asText().length() <= 100);
            checkSpread(r.path("build"));
        }
        var rivalIds = Set.copyOf(ids);
        for (var g : goals) {
            require(ids.add(id(g.path("id"))) && rivalIds.contains(id(g.path("rival"))));
            String actor = id(g.path("actor"));
            String kind = g.path("kind").asText();
            if ("speed".equals(kind)) {
                var rules = g.path("rules");
                require(rules.path("reverse").isBoolean());
                for (var prefix : List.of("my", "foe")) {
                    var rank = rules.path(prefix + "Rank");
                    var mult = rules.path(prefix + "Mult");
                    require(rank.isIntegralNumber() && rank.canConvertToInt() && rank.asInt() >= -6 && rank.asInt() <= 6);
                    require(mult.isNumber() && Set.of(0.5, 1.0, 1.5, 2.0, 3.0, 4.0).contains(mult.doubleValue()));
                }
            } else {
                require("ko".equals(kind) || "survive".equals(kind));
                var sc = g.path("scenario");
                var state = g.path("state");
                checkSpread(state.path("a"));
                checkSpread(state.path("d"));
                require(state.path("v").asInt() == 1 && state.path("m").path("o").isObject());
                require(sc.path("move").path("slug").isTextual() && sc.path("options").isObject() && sc.path("field").isObject());
                require(actor.equals(sc.path("ko".equals(kind) ? "attacker" : "defender").path("apiName").asText()));
                for (var side : List.of("attacker", "defender")) {
                    require(sc.path(side).path("stats").isObject() && sc.path(side).path("types").isArray());
                }
            }
        }
    }
}
