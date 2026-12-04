package com.pokechampions.backend.battledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.pokechampions.backend.opgg.OpggUsageEntry;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** 解析 Battle Data API 的 JSON 回應。 */
public final class BattleDataParser {

    public static final String CURRENT_SEASON = "Current";

    private BattleDataParser() {
    }

    public record RankingRow(int position, String name, String slug) {}

    public record Rankings(String season, List<String> seasons, Instant generatedAt, int total, List<RankingRow> rows) {

        /** "Current" 對應季別清單中的第一個具名賽季（例如 M9）。 */
        public String seasonLabel() {
            if (!CURRENT_SEASON.equals(season)) return season;
            return seasons.stream().filter(s -> !CURRENT_SEASON.equals(s)).findFirst().orElse(season);
        }

        /** 用來計算排名變化的上一季（例如 M8）。 */
        public String previousSeason() {
            String label = seasonLabel();
            int idx = seasons.indexOf(label);
            return idx >= 0 && idx + 1 < seasons.size() ? seasons.get(idx + 1) : null;
        }
    }

    public record SpeciesUsage(List<OpggUsageEntry> moves, List<OpggUsageEntry> items,
                               List<OpggUsageEntry> abilities, List<String> teammateNames) {

        public boolean hasDistributions() {
            return !moves.isEmpty() || !items.isEmpty() || !abilities.isEmpty();
        }
    }

    public static Rankings parseRankings(JsonNode root) {
        List<String> seasons = new ArrayList<>();
        root.path("seasons").forEach(n -> seasons.add(n.asText()));
        List<RankingRow> rows = new ArrayList<>();
        for (JsonNode n : root.path("rankings")) {
            String slug = n.path("slug").asText("");
            if (slug.isBlank()) continue;
            rows.add(new RankingRow(n.path("position").asInt(), n.path("name").asText(slug), slug));
        }
        rows.sort(Comparator.comparingInt(RankingRow::position));
        return new Rankings(root.path("season").asText(CURRENT_SEASON), seasons,
                parseInstant(root.path("generatedAt").asText(null)),
                root.path("total").asInt(rows.size()), rows);
    }

    /** rows[].category：move / held_item / ability / teammate（stat_alignment、stat_points 目前不儲存）。 */
    public static SpeciesUsage parseBattle(JsonNode root) {
        List<OpggUsageEntry> moves = new ArrayList<>();
        List<OpggUsageEntry> items = new ArrayList<>();
        List<OpggUsageEntry> abilities = new ArrayList<>();
        List<String> teammates = new ArrayList<>();
        List<JsonNode> rows = new ArrayList<>();
        root.path("rows").forEach(rows::add);
        rows.sort(Comparator.comparingInt(n -> n.path("rank").asInt(Integer.MAX_VALUE)));
        for (JsonNode row : rows) {
            String name = row.path("name").asText("").trim();
            if (name.isEmpty()) continue;
            Double rate = percentToRate(row.path("percentage_value"));
            switch (row.path("category").asText()) {
                case "move" -> moves.add(new OpggUsageEntry(name, rate));
                case "held_item" -> items.add(new OpggUsageEntry(name, rate));
                case "ability" -> abilities.add(new OpggUsageEntry(name, rate));
                case "teammate" -> teammates.add(name);
                default -> { }
            }
        }
        return new SpeciesUsage(moves, items, abilities, teammates);
    }

    /** API 百分比為 0–100，與 OP.GG 快照一致轉為 0–1。 */
    static Double percentToRate(JsonNode node) {
        if (node == null || !node.isNumber()) return null;
        return node.asDouble() / 100d;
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
