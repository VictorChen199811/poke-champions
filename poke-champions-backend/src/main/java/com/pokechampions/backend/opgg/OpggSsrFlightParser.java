package com.pokechampions.backend.opgg;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 解析 OP.GG Pokémon Champions 公開 SSR 的 Next.js Flight payload。
 * 不依賴 Server Action ID。
 */
public final class OpggSsrFlightParser {

    /** 以手動掃描取代 regex：大型頁面（例如 leaderboards）的長字串會讓 regex 交替迴圈 StackOverflow。 */
    private static final String FLIGHT_PREFIX = "self.__next_f.push([1,\"";
    private static final DateTimeFormatter SOURCE_TIME =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final ZoneOffset SOURCE_ZONE = ZoneOffset.UTC;

    private final ObjectMapper objectMapper;

    public OpggSsrFlightParser(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public String extractFlightText(String html) {
        if (html == null || html.isBlank()) {
            return "";
        }
        StringBuilder out = new StringBuilder();
        int from = 0;
        while (true) {
            int start = html.indexOf(FLIGHT_PREFIX, from);
            if (start < 0) {
                break;
            }
            int i = start + FLIGHT_PREFIX.length();
            int end = -1;
            while (i < html.length()) {
                char c = html.charAt(i);
                if (c == '\\') {
                    i += 2;
                    continue;
                }
                if (c == '"') {
                    end = i;
                    break;
                }
                i++;
            }
            if (end < 0 || !html.startsWith("])", end + 1)) {
                from = start + FLIGHT_PREFIX.length();
                continue;
            }
            from = end + 3;
            String raw = html.substring(start + FLIGHT_PREFIX.length(), end);
            try {
                String decoded = objectMapper.readValue("\"" + raw + "\"", String.class);
                out.append(decoded);
            } catch (Exception ignored) {
                out.append(raw);
            }
        }
        return out.toString();
    }

    public OpggTierPage parseTier(String html, OpggBattleMode requestedMode) {
        String text = extractFlightText(html);
        if (text.isBlank()) {
            throw new IllegalArgumentException("OP.GG tier SSR 缺少 Flight payload");
        }
        JsonNode seasons = readJsonValue(text, "seasons");
        if (seasons == null || !seasons.isArray() || seasons.isEmpty()) {
            throw new IllegalArgumentException("OP.GG tier SSR 缺少 seasons");
        }
        JsonNode season = seasons.get(0);
        String seasonId = textOrEmpty(season.path("id"));
        String comparison = textOrEmpty(season.path("comparisonLabel"));
        JsonNode formats = season.path("formats");
        if (!formats.isArray() || formats.isEmpty()) {
            throw new IllegalArgumentException("OP.GG tier SSR 缺少 formats");
        }
        JsonNode format = formats.get(0);
        OpggBattleMode mode = OpggBattleMode.from(textOrEmpty(format.path("id")));
        if (requestedMode != null && mode != requestedMode) {
            throw new IllegalArgumentException(
                    "OP.GG tier 模式不符：預期 " + requestedMode.apiValue() + " 實際 " + mode.apiValue());
        }
        Instant updatedAt = parseSourceTime(textOrEmpty(format.path("createdAt")));
        JsonNode rankingsNode = format.path("rankings");
        if (!rankingsNode.isArray() || rankingsNode.isEmpty()) {
            throw new IllegalArgumentException("OP.GG tier SSR 缺少 rankings");
        }
        int rankedCount = rankingsNode.size();
        List<OpggRankingRow> rankings = new ArrayList<>(rankedCount);
        for (JsonNode row : rankingsNode) {
            int rank = row.path("rank").asInt(0);
            String key = firstNonBlank(
                    textOrEmpty(row.path("key")),
                    textOrEmpty(row.path("pokemon").path("key"))
            );
            if (rank <= 0 || key.isBlank()) {
                continue;
            }
            String name = firstNonBlank(
                    textOrEmpty(row.path("name")),
                    textOrEmpty(row.path("pokemon").path("name")),
                    key
            );
            Integer rankChange = row.hasNonNull("rankChange") && row.path("rankChange").isNumber()
                    ? row.path("rankChange").asInt()
                    : null;
            boolean isNew = boolish(row.path("pokemon").path("isNew")) || boolish(row.path("isNew"));
            double rankScore = rankedCount <= 0 ? 0d : (rankedCount - rank + 1d) / rankedCount;
            rankings.add(new OpggRankingRow(rank, key, name, rankChange, isNew, rankScore));
        }
        if (rankings.isEmpty()) {
            throw new IllegalArgumentException("OP.GG tier rankings 解析為空");
        }
        return new OpggTierPage(mode, seasonId, comparison, updatedAt, List.copyOf(rankings));
    }

    /**
     * 解析最強訓練家頁（/pokemon-champions/leaderboards?format=single|double）的分數線。
     * 頁面帶有 cutoffScores（前300／前1000）與 seasonRankings（第一頁排名，取第1名分數與更新時間）。
     */
    public OpggLeaderboardCutoffs parseLeaderboardCutoffs(String html, OpggBattleMode requestedMode) {
        String text = extractFlightText(html);
        if (text.isBlank()) {
            throw new IllegalArgumentException("OP.GG leaderboard SSR 缺少 Flight payload");
        }
        JsonNode query = readJsonValue(text, "query");
        if (query != null && requestedMode != null) {
            String format = textOrEmpty(query.path("format"));
            if (!format.isBlank() && OpggBattleMode.from(format) != requestedMode) {
                throw new IllegalArgumentException(
                        "OP.GG leaderboard 模式不符：預期 " + requestedMode.apiValue() + " 實際 " + format);
            }
        }
        JsonNode cutoffs = readJsonValue(text, "cutoffScores");
        if (cutoffs == null || !cutoffs.isObject() || cutoffs.isEmpty()) {
            throw new IllegalArgumentException("OP.GG leaderboard SSR 缺少 cutoffScores");
        }
        JsonNode seasonRankings = readJsonValue(text, "seasonRankings");
        String season = null;
        if (seasonRankings != null && seasonRankings.isObject()) {
            var names = seasonRankings.fieldNames();
            while (names.hasNext()) {
                String name = names.next();
                if (cutoffs.has(name)) {
                    season = name;
                    break;
                }
            }
        }
        if (season == null) {
            season = cutoffs.fieldNames().next();
        }
        JsonNode cut = cutoffs.path(season);
        Long top300 = positiveLong(cut.path("top300"));
        Long top1000 = positiveLong(cut.path("top1000"));
        if (top300 == null && top1000 == null) {
            throw new IllegalArgumentException("OP.GG leaderboard cutoffScores 為空 season=" + season);
        }
        JsonNode ranking = seasonRankings == null ? null : seasonRankings.path(season);
        Long topScore = null;
        Integer rankedCount = null;
        Instant updatedAt = null;
        if (ranking != null && ranking.isObject()) {
            JsonNode trainers = ranking.path("trainers");
            if (trainers.isArray()) {
                for (JsonNode t : trainers) {
                    if (t.path("position").asInt(0) == 1) {
                        topScore = positiveLong(t.path("score"));
                        break;
                    }
                }
            }
            if (ranking.path("totalCount").isNumber()) {
                rankedCount = ranking.path("totalCount").asInt();
            }
            String createdAt = textOrEmpty(ranking.path("createdAt"));
            if (!createdAt.isBlank()) {
                updatedAt = parseSourceTime(createdAt);
            }
        }
        OpggBattleMode mode = requestedMode == null ? OpggBattleMode.DOUBLE : requestedMode;
        return new OpggLeaderboardCutoffs(mode, season, topScore, top300, top1000, rankedCount, updatedAt);
    }

    private static Long positiveLong(JsonNode node) {
        if (node == null || !node.isNumber()) {
            return null;
        }
        long v = node.asLong();
        return v > 0 ? v : null;
    }

    public OpggPokedexPage parsePokedex(String html, String fallbackKey) {
        String text = extractFlightText(html);
        if (text.isBlank()) {
            throw new IllegalArgumentException("OP.GG pokedex SSR 缺少 Flight payload");
        }
        JsonNode lookup = readJsonValue(text, "lookupData");
        Map<Integer, String> moveNames = indexLookup(lookup, "moves");
        Map<Integer, String> itemNames = indexLookup(lookup, "items");
        Map<Integer, String> abilityNames = indexLookup(lookup, "abilities");

        JsonNode single = readJsonValue(text, "singleDetail");
        JsonNode dbl = readJsonValue(text, "doubleDetail");
        if (single == null && dbl == null) {
            throw new IllegalArgumentException("OP.GG pokedex SSR 缺少 singleDetail/doubleDetail");
        }
        String sourceKey = firstNonBlank(
                textOrEmpty(single != null ? single.path("pokemon").path("key") : null),
                textOrEmpty(dbl != null ? dbl.path("pokemon").path("key") : null),
                fallbackKey
        );
        Map<OpggBattleMode, OpggSpeciesDetail> details = new LinkedHashMap<>();
        details.put(OpggBattleMode.SINGLE, parseDetail(sourceKey, single, moveNames, itemNames, abilityNames));
        details.put(OpggBattleMode.DOUBLE, parseDetail(sourceKey, dbl, moveNames, itemNames, abilityNames));
        return new OpggPokedexPage(sourceKey, Map.copyOf(details));
    }

    private OpggSpeciesDetail parseDetail(
            String sourceKey,
            JsonNode detail,
            Map<Integer, String> moveNames,
            Map<Integer, String> itemNames,
            Map<Integer, String> abilityNames
    ) {
        if (detail == null || detail.isNull() || detail.isMissingNode()) {
            return OpggSpeciesDetail.empty(sourceKey);
        }
        List<OpggUsageEntry> moves = usageList(detail.path("moves"), moveNames);
        List<OpggUsageEntry> items = usageList(detail.path("items"), itemNames);
        List<OpggUsageEntry> abilities = usageList(detail.path("abilities"), abilityNames);
        List<OpggUsageEntry> teammates = teammateList(detail.path("team"));
        return new OpggSpeciesDetail(sourceKey, moves, items, abilities, teammates);
    }

    private List<OpggUsageEntry> usageList(JsonNode arr, Map<Integer, String> names) {
        if (arr == null || !arr.isArray()) {
            return List.of();
        }
        List<OpggUsageEntry> out = new ArrayList<>();
        for (JsonNode node : arr) {
            String name = firstNonBlank(
                    textOrEmpty(node.path("key")),
                    textOrEmpty(node.path("name")),
                    names.get(node.path("id").asInt(Integer.MIN_VALUE))
            );
            if (name == null || name.isBlank()) {
                continue;
            }
            Double rate = percentToRate(node.path("usagePercent"));
            out.add(new OpggUsageEntry(name, rate));
        }
        return List.copyOf(out);
    }

    private List<OpggUsageEntry> teammateList(JsonNode team) {
        if (team == null || team.isMissingNode()) {
            return List.of();
        }
        JsonNode arr = team.path("ttog");
        if (!arr.isArray() || arr.isEmpty()) {
            arr = team.path("btog");
        }
        if (!arr.isArray()) {
            return List.of();
        }
        List<OpggUsageEntry> out = new ArrayList<>();
        for (JsonNode node : arr) {
            String key = firstNonBlank(textOrEmpty(node.path("key")), textOrEmpty(node.path("name")));
            if (key.isBlank()) {
                continue;
            }
            out.add(new OpggUsageEntry(key, null));
        }
        return List.copyOf(out);
    }

    private Map<Integer, String> indexLookup(JsonNode lookup, String field) {
        Map<Integer, String> out = new LinkedHashMap<>();
        if (lookup == null || !lookup.has(field) || !lookup.get(field).isArray()) {
            return out;
        }
        for (JsonNode node : lookup.get(field)) {
            int id = node.path("id").asInt(Integer.MIN_VALUE);
            String name = firstNonBlank(textOrEmpty(node.path("key")), textOrEmpty(node.path("name")));
            if (id != Integer.MIN_VALUE && name != null && !name.isBlank()) {
                out.put(id, name);
            }
        }
        return out;
    }

    JsonNode readJsonValue(String text, String field) {
        String extracted = extractJsonValue(text, field);
        if (extracted == null) {
            return null;
        }
        try {
            return objectMapper.readTree(sanitizeRscJson(extracted));
        } catch (Exception e) {
            throw new IllegalArgumentException("無法解析 OP.GG JSON 欄位 " + field, e);
        }
    }

    static String extractJsonValue(String text, String field) {
        String needle = "\"" + field + "\"";
        int idx = 0;
        while (idx >= 0 && idx < text.length()) {
            idx = text.indexOf(needle, idx);
            if (idx < 0) {
                return null;
            }
            int i = idx + needle.length();
            while (i < text.length() && Character.isWhitespace(text.charAt(i))) {
                i++;
            }
            if (i < text.length() && text.charAt(i) == ':') {
                i++;
                while (i < text.length() && Character.isWhitespace(text.charAt(i))) {
                    i++;
                }
                if (i < text.length()) {
                    char c = text.charAt(i);
                    if (c == '{' || c == '[') {
                        return extractBalanced(text, i);
                    }
                }
            }
            idx = i;
        }
        return null;
    }

    static String extractBalanced(String text, int start) {
        char open = text.charAt(start);
        char close = open == '{' ? '}' : ']';
        int depth = 0;
        boolean inString = false;
        boolean escaped = false;
        for (int i = start; i < text.length(); i++) {
            char c = text.charAt(i);
            if (inString) {
                if (escaped) {
                    escaped = false;
                } else if (c == '\\') {
                    escaped = true;
                } else if (c == '"') {
                    inString = false;
                }
                continue;
            }
            if (c == '"') {
                inString = true;
            } else if (c == open) {
                depth++;
            } else if (c == close) {
                depth--;
                if (depth == 0) {
                    return text.substring(start, i + 1);
                }
            }
        }
        throw new IllegalArgumentException("OP.GG Flight JSON 結構不完整");
    }

    static String sanitizeRscJson(String json) {
        return json
                .replace("\"$undefined\"", "null")
                .replace(":$undefined", ":null")
                .replace(",$undefined", ",null")
                .replace("[$undefined", "[null");
    }

    static Instant parseSourceTime(String raw) {
        if (raw == null || raw.isBlank()) {
            return Instant.now();
        }
        try {
            return LocalDateTime.parse(raw.trim(), SOURCE_TIME).toInstant(SOURCE_ZONE);
        } catch (DateTimeParseException ignored) {
            try {
                return Instant.parse(raw.trim());
            } catch (DateTimeParseException e) {
                return Instant.now();
            }
        }
    }

    static Double percentToRate(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode() || !node.isNumber()) {
            return null;
        }
        return node.asDouble() / 100d;
    }

    static boolean boolish(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return false;
        }
        if (node.isBoolean()) {
            return node.booleanValue();
        }
        if (node.isTextual()) {
            String v = node.asText();
            return "true".equalsIgnoreCase(v) || "1".equals(v);
        }
        return false;
    }

    static String textOrEmpty(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode() || node.isObject() || node.isArray()) {
            return "";
        }
        String v = node.asText("");
        if ("$undefined".equals(v) || "null".equalsIgnoreCase(v)) {
            return "";
        }
        return v.trim();
    }

    static String firstNonBlank(String... values) {
        if (values == null) {
            return "";
        }
        for (String v : values) {
            if (v != null && !v.isBlank()) {
                return v;
            }
        }
        return "";
    }
}
