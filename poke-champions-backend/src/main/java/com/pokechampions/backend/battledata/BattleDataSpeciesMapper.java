package com.pokechampions.backend.battledata;

import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.opgg.OpggSpeciesNormalizer;

import java.util.*;

/**
 * 將 Battle Data 的 slug（Showdown 風格，如 indeedee-f、greninja-bond、tauros-paldea-aqua）
 * 對應到本站 Pokemon.apiName（PokeAPI 風格）。
 */
public final class BattleDataSpeciesMapper {

    private static final Map<String, String> ALIASES = Map.ofEntries(
            // Showdown 不帶形態後綴＝預設形態
            Map.entry("tatsugiri", "tatsugiri-curly"),
            Map.entry("squawkabilly", "squawkabilly-green-plumage"),
            // 彩粉蝶花紋只是外觀差異，本站名冊只有一筆
            Map.entry("vivillon-fancy", "vivillon"),
            Map.entry("palafin", "palafin-hero"),
            Map.entry("sirfetch-d", "sirfetchd"),
            Map.entry("toxtricity", "toxtricity-amped")
    );

    private final OpggSpeciesNormalizer opggNormalizer = new OpggSpeciesNormalizer();
    private final Set<String> apiNames = new LinkedHashSet<>();

    public void reload(List<Pokemon> pokemon) {
        opggNormalizer.reload(pokemon);
        apiNames.clear();
        for (Pokemon p : pokemon) {
            if (p != null && !p.isMega() && p.getApiName() != null) {
                apiNames.add(OpggSpeciesNormalizer.normalizeToken(p.getApiName()));
            }
        }
    }

    /** @return 對應到的 apiName；找不到時回傳 null。 */
    public String map(String slug) {
        String s = OpggSpeciesNormalizer.normalizeToken(slug);
        if (s.isEmpty()) return null;
        for (String candidate : candidates(s)) {
            if (apiNames.contains(candidate)) return candidate;
        }
        OpggSpeciesNormalizer.NormalizeResult viaOpgg = opggNormalizer.normalize(s);
        if (!viaOpgg.unknown() && apiNames.contains(viaOpgg.speciesId())) return viaOpgg.speciesId();
        // 只有一個形態時（pyroar → pyroar-male、morpeko → morpeko-full-belly）
        List<String> prefixed = apiNames.stream().filter(n -> n.startsWith(s + "-")).toList();
        return prefixed.size() == 1 ? prefixed.get(0) : null;
    }

    static List<String> candidates(String s) {
        List<String> out = new ArrayList<>();
        out.add(s);
        if (ALIASES.containsKey(s)) out.add(ALIASES.get(s));
        if (s.endsWith("-f")) out.add(s.substring(0, s.length() - 2) + "-female");
        if (s.endsWith("-bond")) out.add(s.substring(0, s.length() - 5) + "-battle-bond");
        if (s.endsWith("-four")) {
            // 一家鼠三隻／四隻家族只有外觀差異，本站名冊可能只收其中一種
            String base = s.substring(0, s.length() - 5);
            out.add(base + "-family-of-four");
            out.add(base + "-family-of-three");
        }
        if (s.startsWith("tauros-paldea-") && !s.endsWith("-breed")) out.add(s + "-breed");
        if (s.startsWith("squawkabilly-") && !s.endsWith("-plumage")) out.add(s + "-plumage");
        out.add(s + "-male");
        return out;
    }
}
