package com.pokechampions.backend.service;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** The V2 backup schema. Verify indices before a snapshot can reach another device. */
final class BattleSnapshot {
    private BattleSnapshot() {}

    private static final Set<String> FIELDS = Set.of("id", "revision", "playedAt", "result", "format",
            "title", "season", "note", "team", "opponents", "plan", "recommendation", "picks", "seen");

    static void require(boolean condition) {
        if (!condition) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid battle");
    }

    private static boolean text(Object v, int max) {
        return v instanceof String s && s.length() <= max && s.indexOf(0) < 0;
    }

    private static boolean integer(Object v, long min, long max) {
        return v instanceof Number n && n.doubleValue() == n.longValue() && n.longValue() >= min && n.longValue() <= max;
    }

    private static boolean label(Object v) {
        if (!(v instanceof Map<?, ?> m)) return false;
        for (String k : List.of("name", "displayName", "chineseName", "japaneseName")) {
            if (m.get(k) != null && !text(m.get(k), 180)) return false;
        }
        return true;
    }

    private static boolean species(Object v) {
        return v instanceof Map<?, ?> m && label(m)
                && integer(m.get("nationalDexNumber"), 1, Integer.MAX_VALUE)
                && m.get("apiName") instanceof String name && name.matches("[a-zA-Z0-9_-]{1,100}")
                && (m.get("formId") == null || text(m.get("formId"), 64))
                && (m.get("mega") == null || m.get("mega") instanceof Boolean);
    }

    private static boolean member(Object v) {
        return v instanceof Map<?, ?> m && species(m.get("pokemon")) && text(m.get("nature"), 40)
                && (m.get("ability") == null || label(m.get("ability")))
                && (m.get("item") == null || label(m.get("item")))
                && m.get("moves") instanceof List<?> moves && moves.size() <= 4 && moves.stream().allMatch(BattleSnapshot::label)
                && m.get("points") instanceof List<?> points && points.size() == 6
                && points.stream().allMatch(x -> x instanceof Number n && Double.isFinite(n.doubleValue()));
    }

    private static boolean slots(Object v, int size, int count, boolean partial) {
        if (!(v instanceof List<?> list) || list.size() > count || (!partial && list.size() != count)) return false;
        var unique = new HashSet<Integer>();
        return list.stream().allMatch(i -> integer(i, 0, size - 1) && unique.add(((Number) i).intValue()));
    }

    static void validate(Map<String, Object> b) {
        require(b != null && b.keySet().equals(FIELDS));
        require(text(b.get("id"), 64) && !b.get("id").equals("") && integer(b.get("revision"), 0, 9007199254740991L));
        require(integer(b.get("playedAt"), 1, 253402300799999L) && text(b.get("title"), 60)
                && text(b.get("season"), 32) && text(b.get("note"), 1000));
        require(b.get("result") instanceof String result && Set.of("pending", "win", "loss").contains(result));
        require(b.get("plan") instanceof String plan && Set.of("safe", "balanced", "aggressive").contains(plan));
        require("singles".equals(b.get("format")) || "doubles".equals(b.get("format")));
        int n = "singles".equals(b.get("format")) ? 3 : 4;
        require(b.get("team") instanceof List<?> team && team.size() >= n && team.size() <= 6
                && team.stream().allMatch(BattleSnapshot::member)
                && slots(b.get("picks"), team.size(), n, false)
                && slots(b.get("recommendation"), team.size(), n, false));
        require(b.get("opponents") instanceof List<?> rivals && !rivals.isEmpty() && rivals.size() <= 6
                && rivals.stream().allMatch(BattleSnapshot::species) && slots(b.get("seen"), rivals.size(), n, true));
    }
}
