package com.pokechampions.backend.service;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static com.pokechampions.backend.service.ReplaySnapshot.check;

@Service
public class ReplayService {
    public record Draft(String id, String title, long createdAt, JsonNode replay) {}
    public record Summary(String id, long revision, String title, long createdAt, int turns,
                          String battleId, String shareCode, JsonNode leads, JsonNode alive) {}
    private final JdbcTemplate db;
    private final ObjectMapper json;

    public ReplayService(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    @PostConstruct
    void schema() {
        // Reimporting a deleted local copy must not revive an old device's edit token.
        db.execute("CREATE SEQUENCE IF NOT EXISTS tactic_replay_revision");
        db.execute("""
                CREATE TABLE IF NOT EXISTS tactic_replay (
                  owner_uid varchar(128) NOT NULL, replay_id varchar(64) NOT NULL,
                  revision bigint NOT NULL, title varchar(80) NOT NULL, created_at bigint NOT NULL,
                  turns int NOT NULL, battle_id varchar(64), share_code varchar(36) UNIQUE,
                  leads text NOT NULL, alive text NOT NULL, trace text NOT NULL,
                  PRIMARY KEY(owner_uid, replay_id)
                )""");
    }

    private JsonNode read(String text) {
        try { return json.readTree(text); }
        catch (JacksonException e) { throw new IllegalStateException("Unreadable replay"); }
    }

    // Devices refresh only the lightweight index. Full traces are loaded on demand.
    public List<Summary> list(String owner) {
        return db.query("""
                SELECT replay_id,revision,title,created_at,turns,battle_id,share_code,leads,alive
                FROM tactic_replay WHERE owner_uid=? ORDER BY created_at DESC,replay_id
                """, (rs,i) -> new Summary(rs.getString(1),rs.getLong(2),rs.getString(3),rs.getLong(4),
                    rs.getInt(5),rs.getString(6),rs.getString(7),read(rs.getString(8)),read(rs.getString(9))),owner);
    }

    private JsonNode requireTrace(List<String> rows) {
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return read(rows.getFirst());
    }

    public JsonNode load(String owner, String id) {
        return requireTrace(db.queryForList("SELECT trace FROM tactic_replay WHERE owner_uid=? AND replay_id=?",
                String.class,owner,id));
    }

    // A capability grants access only to the trace. Never include private metadata.
    public JsonNode shared(String code) {
        check(code != null && code.matches("[a-f0-9-]{36}"));
        var stored = requireTrace(db.queryForList("SELECT trace FROM tactic_replay WHERE share_code=?",String.class,code));
        // Share only the immutable, display-only route. The alternate decisions,
        // builds and unplayed moves are private even when sharing is enabled.
        var visible = json.createObjectNode();
        for (String key : List.of("v","roster","turns")) visible.set(key,stored.get(key));
        return visible;
    }

    private void changed(int count) {
        if (count!=1) throw new ResponseStatusException(HttpStatus.CONFLICT,"Replay changed");
    }

    public void create(String owner, Draft d) {
        check(d!=null && d.id()!=null && d.id().matches("[A-Za-z0-9_-]{1,64}"));
        check(d.title()!=null && !d.title().isBlank() && d.title().length()<=80 && d.title().indexOf(0)<0);
        check(d.createdAt()>0 && d.createdAt()<=253402300799999L);
        ReplaySnapshot.validate(d.replay());
        String trace = d.replay().toString();
        check(trace.getBytes(StandardCharsets.UTF_8).length <= 524288);
        var turns = d.replay().get("turns");
        var leads = json.createArrayNode();
        turns.get(0).get("start").forEach(id->leads.add(d.replay().get("roster").get(id.intValue())));
        changed(db.update("""
                INSERT INTO tactic_replay(owner_uid,replay_id,revision,title,created_at,turns,leads,alive,trace)
                VALUES(?,?,nextval('tactic_replay_revision'),?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """,owner,d.id(),d.title(),d.createdAt(),turns.size(),leads.toString(),
                turns.get(turns.size()-1).get("alive").toString(),trace));
    }

    @Transactional
    public void link(String owner, String id, long revision, String battleId) {
        if (battleId!=null) {
            check(battleId.length()<=64 && !battleId.isBlank());
            var matches = db.queryForList("""
                    SELECT payload FROM battle_log_entry WHERE owner_uid=? AND battle_id=? AND payload IS NOT NULL FOR SHARE
                    """,String.class,owner,battleId);
            check(!matches.isEmpty() && "doubles".equals(read(matches.getFirst()).path("format").asString()));
        }
        changed(db.update("""
                UPDATE tactic_replay SET battle_id=?, revision=nextval('tactic_replay_revision')
                WHERE owner_uid=? AND replay_id=? AND revision=?
                """,battleId,owner,id,revision));
    }

    public void share(String owner, String id, long revision, boolean enable) {
        changed(db.update("""
                UPDATE tactic_replay SET share_code=?,revision=nextval('tactic_replay_revision')
                WHERE owner_uid=? AND replay_id=? AND revision=?
                """,enable ? UUID.randomUUID().toString() : null,owner,id,revision));
    }

    public void delete(String owner, String id, long revision) {
        changed(db.update("DELETE FROM tactic_replay WHERE owner_uid=? AND replay_id=? AND revision=?",owner,id,revision));
    }
}
