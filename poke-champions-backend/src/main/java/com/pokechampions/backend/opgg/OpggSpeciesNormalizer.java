package com.pokechampions.backend.opgg;

import com.pokechampions.backend.entity.Pokemon;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 將 OP.GG pokemon key 對應到本站 speciesId（以 PokeAPI / apiName slug 為準）。
 */
public final class OpggSpeciesNormalizer {

    private static final Map<String, String> ALIASES = Map.ofEntries(
            Map.entry("aegislash", "aegislash-shield"),
            Map.entry("lycanroc", "lycanroc-midday"),
            Map.entry("mimikyu", "mimikyu-disguised"),
            Map.entry("basculin", "basculin-red-striped"),
            Map.entry("darmanitan", "darmanitan-standard"),
            Map.entry("gourgeist", "gourgeist-average"),
            Map.entry("maushold", "maushold-family-of-four"),
            Map.entry("tauros-paldean-combat", "tauros-paldea-combat-breed"),
            Map.entry("tauros-paldean-blaze", "tauros-paldea-blaze-breed"),
            Map.entry("tauros-paldean-aqua", "tauros-paldea-aqua-breed")
    );

    private final Map<String, String> apiNameIndex = new LinkedHashMap<>();

    public void reload(List<Pokemon> pokemon) {
        apiNameIndex.clear();
        if (pokemon == null) {
            return;
        }
        for (Pokemon p : pokemon) {
            if (p == null || p.getApiName() == null || p.getApiName().isBlank()) {
                continue;
            }
            String slug = normalizeToken(p.getApiName());
            apiNameIndex.putIfAbsent(slug, slug);
        }
    }

    public NormalizeResult normalize(String sourceKey) {
        String original = normalizeToken(sourceKey);
        if (original.isBlank()) {
            return new NormalizeResult("", original, true);
        }
        for (String candidate : candidates(original)) {
            if (apiNameIndex.containsKey(candidate)) {
                return new NormalizeResult(apiNameIndex.get(candidate), original, false);
            }
        }
        String rewritten = candidates(original).get(0);
        boolean unknown = !apiNameIndex.isEmpty();
        return new NormalizeResult(rewritten, original, unknown);
    }

    public List<String> candidates(String sourceKey) {
        String original = normalizeToken(sourceKey);
        List<String> out = new java.util.ArrayList<>();
        add(out, original);
        add(out, ALIASES.get(original));
        add(out, rewriteRegional(original));
        add(out, rewritePaldean(original));
        return List.copyOf(out);
    }

    private static void add(List<String> out, String value) {
        if (value == null || value.isBlank()) {
            return;
        }
        String v = normalizeToken(value);
        if (!v.isBlank() && !out.contains(v)) {
            out.add(v);
        }
    }

    static String rewriteRegional(String slug) {
        if (slug.endsWith("-alolan")) {
            return slug.substring(0, slug.length() - "-alolan".length()) + "-alola";
        }
        if (slug.endsWith("-galarian")) {
            return slug.substring(0, slug.length() - "-galarian".length()) + "-galar";
        }
        if (slug.endsWith("-hisuian")) {
            return slug.substring(0, slug.length() - "-hisuian".length()) + "-hisui";
        }
        return slug.replace("-alolan-", "-alola-")
                .replace("-galarian-", "-galar-")
                .replace("-hisuian-", "-hisui-");
    }

    static String rewritePaldean(String slug) {
        if (!slug.contains("paldean")) {
            return slug;
        }
        String rewritten = slug.replace("-paldean-", "-paldea-").replace("paldean-", "paldea-");
        if (rewritten.startsWith("tauros-paldea-") && !rewritten.endsWith("-breed")) {
            return rewritten + "-breed";
        }
        return rewritten;
    }

    public static String normalizeToken(String raw) {
        if (raw == null) {
            return "";
        }
        return raw.trim().toLowerCase(Locale.ROOT).replace('_', '-').replace(' ', '-');
    }

    public record NormalizeResult(String speciesId, String sourceKey, boolean unknown) {
        public Set<String> warningKeys() {
            return unknown ? Set.of(sourceKey) : Set.of();
        }
    }
}
