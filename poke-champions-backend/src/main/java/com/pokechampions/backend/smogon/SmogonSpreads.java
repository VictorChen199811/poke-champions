package com.pokechampions.backend.smogon;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;

import java.io.IOException;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** Champions 的 Spreads 使用能力點數，欄位順序為 HP / Atk / Def / SpA / SpD / Spe。 */
public final class SmogonSpreads {
    private static final List<String> STATS = List.of("hp", "atk", "def", "spa", "spd", "spe");
    private static final Pattern SPREAD = Pattern.compile("[^:]+:(\\d{1,2}(?:/\\d{1,2}){5})");

    private SmogonSpreads() {}

    public record Spread(Map<String, Integer> statPoints, double percent) {}

    // 每隻分開計算。跨性格合併相同配點，未配點的樣本計入分母但不提供套用。
    static List<Spread> read(JsonParser parser) throws IOException {
        Map<Map<String, Integer>, Double> weights = new LinkedHashMap<>();
        double total = 0;
        while (parser.nextToken() == JsonToken.FIELD_NAME) {
            String key = parser.currentName();
            if (!parser.nextToken().isNumeric()) {
                parser.skipChildren();
                continue;
            }
            double weight = parser.getDoubleValue();
            if (!Double.isFinite(weight) || weight <= 0) continue;
            var match = SPREAD.matcher(key);
            if (!match.matches()) continue;
            String[] values = match.group(1).split("/");
            Map<String, Integer> points = new HashMap<>();
            int sum = 0;
            for (int i = 0; i < values.length; i++) {
                int n = Integer.parseInt(values[i]);
                if (n > 32) break;
                points.put(STATS.get(i), n);
                sum += n;
            }
            if (points.size() != STATS.size() || sum > 66) continue;
            total += weight;
            if (sum > 0) weights.merge(points, weight, Double::sum);
        }
        final double denominator = total;
        return weights.entrySet().stream()
                .sorted(Map.Entry.<Map<String, Integer>, Double>comparingByValue().reversed())
                .limit(3)
                .map(e -> new Spread(e.getKey(), 100 * (e.getValue() / denominator)))
                .toList();
    }
}
