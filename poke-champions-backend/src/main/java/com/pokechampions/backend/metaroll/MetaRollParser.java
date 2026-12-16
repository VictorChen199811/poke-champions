package com.pokechampions.backend.metaroll;

import com.fasterxml.jackson.databind.JsonNode;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 解析 MetaRoll v1 回應（index.json 的共同欄位 + entries）。 */
public final class MetaRollParser {

    private MetaRollParser() {
    }

    public record NamedPercent(String name, Double percent) {}

    public record Spread(Map<String, Integer> statPoints, Double percent) {}

    /** 打贏／輸給的對手（名稱＋場數；場數可能為 null）。 */
    public record Opponent(String name, Integer games) {}

    public record Matchups(List<Opponent> beats, List<Opponent> losesTo,
                           List<NamedPercent> beatsWith, List<NamedPercent> beatenBy) {

        public boolean isEmpty() {
            return beats.isEmpty() && losesTo.isEmpty() && beatsWith.isEmpty() && beatenBy.isEmpty();
        }
    }

    public record Entry(String id, String name, int rank, Integer previousRank,
                       List<NamedPercent> natures, List<Spread> spreads, Matchups matchups) {}

    public record Snapshot(String format, String season, Instant capturedAt, int count, List<Entry> entries) {}

    private static final List<String> STATS = List.of("hp", "atk", "def", "spa", "spd", "spe");

    public static Snapshot parseAll(JsonNode root, int maxSpreads) {
        List<Entry> entries = new ArrayList<>();
        for (JsonNode n : root.path("entries")) {
            String id = n.path("id").asText("").trim();
            if (id.isEmpty() || !n.path("rank").canConvertToInt()) continue;
            entries.add(new Entry(
                    id,
                    n.path("name").asText(id),
                    n.path("rank").asInt(),
                    n.hasNonNull("previousRank") ? n.path("previousRank").asInt() : null,
                    namedPercents(n.path("natures")),
                    spreads(n.path("spreads"), maxSpreads),
                    matchups(n.path("matchups"))));
        }
        return new Snapshot(
                root.path("format").asText("doubles"),
                root.path("season").asText(null),
                parseInstant(root.path("capturedAt").asText(null)),
                root.path("count").asInt(entries.size()),
                entries);
    }

    /**
     * MetaRoll 的 id 規則：小寫、連續非英數字元收成一個連字號（Mr. Rime → mr-rime）。
     * 撇號直接拿掉（實際資料是 sirfetchd，不是 sirfetch-d）。
     */
    public static String idFromName(String name) {
        if (name == null) return "";
        String s = name.toLowerCase(Locale.ROOT).replaceAll("['’]", "").replaceAll("[^a-z0-9]+", "-");
        return s.replaceAll("^-+|-+$", "");
    }

    static List<NamedPercent> namedPercents(JsonNode arr) {
        List<NamedPercent> out = new ArrayList<>();
        for (JsonNode n : arr) {
            String name = n.path("name").asText("").trim();
            if (name.isEmpty()) continue;
            out.add(new NamedPercent(name, n.path("percent").isNumber() ? n.path("percent").asDouble() : null));
        }
        return out;
    }

    static List<Spread> spreads(JsonNode arr, int max) {
        List<Spread> out = new ArrayList<>();
        for (JsonNode n : arr) {
            if (out.size() >= max) break;
            JsonNode sp = n.path("statPoints");
            if (!sp.isObject()) continue;
            Map<String, Integer> points = new LinkedHashMap<>();
            for (String stat : STATS) points.put(stat, sp.path(stat).asInt(0));
            out.add(new Spread(points, n.path("percent").isNumber() ? n.path("percent").asDouble() : null));
        }
        return out;
    }

    static Matchups matchups(JsonNode m) {
        return new Matchups(
                opponents(m.path("beats"), m.path("beatsGames")),
                opponents(m.path("losesTo"), m.path("losesToGames")),
                namedPercents(m.path("beatsWith")),
                namedPercents(m.path("beatenBy")));
    }

    private static List<Opponent> opponents(JsonNode names, JsonNode games) {
        List<Opponent> out = new ArrayList<>();
        for (int i = 0; i < names.size(); i++) {
            String name = names.get(i).asText("").trim();
            if (name.isEmpty()) continue;
            JsonNode g = games.isArray() && i < games.size() ? games.get(i) : null;
            out.add(new Opponent(name, g != null && g.isNumber() ? g.asInt() : null));
        }
        return out;
    }

    private static Instant parseInstant(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
