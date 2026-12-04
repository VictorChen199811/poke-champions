package com.pokechampions.backend.util;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 解析 Pokémon Showdown（MIT）{@code data/mods/champions} 的 TypeScript 資料檔，
 * 以及 Champions 的 PP 規則（{@code scripts.ts}：基礎 PP 上限 20，實際 PP = (pp / 5 + 1) * 4）。
 */
public final class ShowdownChampionsData {

    private static final Pattern SPECIES_LINE = Pattern.compile("^\\t([a-z0-9]+): \\{");
    private static final Pattern LEARNSET_MOVE_LINE = Pattern.compile("^\\t\\t\\t([a-z0-9]+): \\[");
    private static final Pattern FIELD_LINE = Pattern.compile("^\\t\\t([A-Za-z]+): (.+?),?\\s*(//.*)?$");

    private ShowdownChampionsData() {
    }

    /** Showdown ID：小寫、只保留英數字（"Will-O-Wisp" → "willowisp"）。 */
    public static String toId(String name) {
        return name == null ? "" : name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    /** learnsets.ts → speciesId → moveIds。 */
    public static Map<String, Set<String>> parseLearnsets(String source) {
        Map<String, Set<String>> result = new LinkedHashMap<>();
        String current = null;
        for (String line : source.split("\n")) {
            Matcher species = SPECIES_LINE.matcher(line);
            if (species.find()) {
                current = species.group(1);
                result.put(current, new LinkedHashSet<>());
                continue;
            }
            Matcher move = LEARNSET_MOVE_LINE.matcher(line);
            if (current != null && move.find()) {
                result.get(current).add(move.group(1));
            }
        }
        result.values().removeIf(Set::isEmpty);
        return result;
    }

    /** moves.ts → moveId → Champions 對主系列數值的覆寫。 */
    public static Map<String, MoveOverride> parseMoveOverrides(String source) {
        Map<String, MoveOverride> result = new LinkedHashMap<>();
        String current = null;
        Map<String, String> fields = new HashMap<>();
        for (String line : source.split("\n")) {
            Matcher species = SPECIES_LINE.matcher(line);
            if (species.find()) {
                if (current != null) result.put(current, MoveOverride.from(fields));
                current = species.group(1);
                fields = new HashMap<>();
                continue;
            }
            Matcher field = FIELD_LINE.matcher(line);
            if (current != null && field.find()) {
                fields.put(field.group(1), field.group(2).replace("\"", "").trim());
            }
        }
        if (current != null) result.put(current, MoveOverride.from(fields));
        return result;
    }

    /** Champions 實際 PP：基礎 PP 上限 20，再套用 (pp / 5 + 1) * 4；PP 為 1 的招式（掙扎、復生祈禱）不適用。 */
    public static int championsPp(int basePp) {
        if (basePp <= 1) return basePp;
        int capped = Math.min(basePp, 20);
        return (capped / 5 + 1) * 4;
    }

    /**
     * 將本專案 apiName 對應到 Showdown learnset 的 species ID。
     * 先試完整 ID，再逐段去掉尾端（"tauros-paldea-aqua-breed" → "taurospaldeaaqua"；
     * "charizard-mega-x" → "charizard"；"maushold-family-of-four" → "maushold"）。
     */
    public static String resolveSpeciesKey(String apiName, Set<String> knownKeys) {
        if (apiName == null) return null;
        // Showdown 的形態命名：雌性 "f"（indeedeef、meowsticf、basculegionf）、牽絆變身 "bond"（greninjabond）
        String normalized = apiName.toLowerCase(Locale.ROOT)
                .replaceFirst("-female$", "-f")
                .replaceFirst("-battle-bond$", "-bond");
        String[] parts = normalized.split("-");
        for (int end = parts.length; end >= 1; end--) {
            String key = String.join("", Arrays.copyOfRange(parts, 0, end));
            if (knownKeys.contains(key)) return key;
        }
        return null;
    }

    public record MoveOverride(Integer basePower, Integer accuracy, boolean alwaysHits,
                               Integer pp, String type, String category, String isNonstandard) {

        static MoveOverride from(Map<String, String> f) {
            String acc = f.get("accuracy");
            return new MoveOverride(
                    intOrNull(f.get("basePower")),
                    intOrNull(acc),
                    "true".equals(acc),
                    intOrNull(f.get("pp")),
                    f.get("type"),
                    f.get("category"),
                    f.get("isNonstandard"));
        }

        /** 是否調整了數值（而不只是標記 Past 等非標準狀態）。 */
        public boolean changesStats() {
            return basePower != null || accuracy != null || alwaysHits || pp != null
                    || type != null || category != null;
        }

        private static Integer intOrNull(String raw) {
            if (raw == null) return null;
            try {
                return Integer.parseInt(raw.trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
    }
}
