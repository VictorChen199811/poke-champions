package com.pokechampions.backend.service;

import com.pokechampions.backend.util.LimitlessSpeciesSlug;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.MetaTrendDigest;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonTypeSlot;
import com.pokechampions.backend.entity.TypeEffectiveness;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.MetaTrendDigestRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.TypeEffectivenessRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class MetaTrendService {

    private final LimitlessStandingRepository standingRepository;
    private final MetaTrendDigestRepository digestRepository;
    private final PokemonRepository pokemonRepository;
    private final TypeEffectivenessRepository typeEffectivenessRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${limitless.active-vgc-format:M-D}")
    private String defaultFormat;

    @Value("${meta.trend.window-days:7}")
    private int trendWindowDays;

    @Value("${meta.trend.history-weeks:4}")
    private int historyWeeks;

    @Value("${meta.trend.chart-species-limit:8}")
    private int chartSpeciesLimit;

    public MetaTrendService(LimitlessStandingRepository standingRepository,
                            MetaTrendDigestRepository digestRepository,
                            PokemonRepository pokemonRepository,
                            TypeEffectivenessRepository typeEffectivenessRepository) {
        this.standingRepository = standingRepository;
        this.digestRepository = digestRepository;
        this.pokemonRepository = pokemonRepository;
        this.typeEffectivenessRepository = typeEffectivenessRepository;
    }

    @Transactional(readOnly = true)
    public Optional<MetaTrendDigest> latest(String format) {
        String f = normalizeFormat(format);
        return digestRepository.findFirstByFormatOrderByGeneratedAtDesc(f);
    }

    @Transactional
    public MetaTrendDigest recompute(String format) {
        String f = normalizeFormat(format);
        int windowDays = Math.max(3, trendWindowDays);

        Instant currentEnd = Instant.now();
        Instant currentStart = currentEnd.minus(windowDays, ChronoUnit.DAYS);
        Instant previousEnd = currentStart;
        Instant previousStart = previousEnd.minus(windowDays, ChronoUnit.DAYS);

        WindowStats current = calculateWindowStats(f, currentStart, currentEnd);
        WindowStats previous = calculateWindowStats(f, previousStart, previousEnd);

        List<Map<String, Object>> speciesDelta = computeDiff(current.speciesRate(), previous.speciesRate(), 20);

        MetaTrendDigest digest = new MetaTrendDigest();
        digest.setFormat(f);
        digest.setWindowDays(windowDays);
        digest.setCurrentWindowStart(currentStart);
        digest.setCurrentWindowEnd(currentEnd);
        digest.setPreviousWindowStart(previousStart);
        digest.setPreviousWindowEnd(previousEnd);
        digest.setGeneratedAt(Instant.now());
        digest.setTopSpeciesDeltaJson(toJson(speciesDelta));
        digest.setSpeciesHistoryJson(toJson(computeSpeciesHistory(f, windowDays, current.speciesRate(), speciesDelta)));
        digest.setMoveTrendJson(toJson(computeDiff(current.moveRate(), previous.moveRate(), 20)));
        digest.setWeaknessTrendJson(toJson(computeDiff(current.weaknessRate(), previous.weaknessRate(), 18)));
        digest.setSpeedBucketTrendJson(toJson(computeSpeedBucketDiff(current.speedBucketRate(), previous.speedBucketRate())));
        return digestRepository.save(digest);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> toResponse(MetaTrendDigest digest) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("format", digest.getFormat());
        out.put("windowDays", digest.getWindowDays());
        out.put("currentWindowStart", digest.getCurrentWindowStart());
        out.put("currentWindowEnd", digest.getCurrentWindowEnd());
        out.put("previousWindowStart", digest.getPreviousWindowStart());
        out.put("previousWindowEnd", digest.getPreviousWindowEnd());
        out.put("generatedAt", digest.getGeneratedAt());
        out.put("speciesTrend", parseJson(digest.getTopSpeciesDeltaJson()));
        out.put("speciesHistory", parseSpeciesHistory(digest.getSpeciesHistoryJson()));
        out.put("moveTrend", parseJson(digest.getMoveTrendJson()));
        out.put("weaknessTrend", parseJson(digest.getWeaknessTrendJson()));
        out.put("speedBucketTrend", parseJson(digest.getSpeedBucketTrendJson()));
        return out;
    }

    private WindowStats calculateWindowStats(String format, Instant start, Instant end) {
        var rows = standingRepository.findForAggregationWindow(format, start, end);
        if (rows.isEmpty()) {
            return new WindowStats(0, Map.of(), Map.of(), Map.of(), Map.of());
        }

        Map<String, Integer> speciesTeams = new HashMap<>();
        Map<String, Integer> moveTeams = new HashMap<>();
        Map<String, Integer> weakTypes = new HashMap<>();

        Map<String, Pokemon> pokemonCache = new HashMap<>();
        Map<String, Set<String>> weakTypeCache = new HashMap<>();
        Map<String, Map<String, Double>> atkVsDef = buildTypeMap();

        int totalTeams = 0;
        for (var standing : rows) {
            String json = standing.getDecklistJson();
            if (json == null || json.isBlank()) continue;
            JsonNode teamArr;
            try {
                teamArr = objectMapper.readTree(json);
            } catch (Exception e) {
                continue;
            }
            if (!teamArr.isArray() || teamArr.isEmpty()) continue;
            totalTeams++;

            Set<String> teamSpecies = new LinkedHashSet<>();
            Set<String> teamMoves = new LinkedHashSet<>();
            for (JsonNode mon : teamArr) {
                String speciesId = mon.path("id").asText("").trim();
                if (speciesId.isEmpty()) continue;
                teamSpecies.add(speciesId);

                JsonNode attacks = mon.path("attacks");
                if (attacks.isArray()) {
                    for (JsonNode moveNode : attacks) {
                        String move = moveNode.asText("").trim();
                        if (!move.isEmpty()) teamMoves.add(move);
                    }
                }
            }

            for (String sid : teamSpecies) {
                speciesTeams.put(sid, speciesTeams.getOrDefault(sid, 0) + 1);
                Set<String> weakSet = weakTypeCache.computeIfAbsent(sid, key -> {
                    Pokemon pokemon = pokemonCache.computeIfAbsent(key, this::findPokemonBySpeciesId);
                    return pokemon == null ? Set.of() : computeWeakTypes(pokemon, atkVsDef);
                });
                for (String weakType : weakSet) {
                    weakTypes.put(weakType, weakTypes.getOrDefault(weakType, 0) + 1);
                }
            }
            for (String move : teamMoves) {
                moveTeams.put(move, moveTeams.getOrDefault(move, 0) + 1);
            }
        }

        if (totalTeams <= 0) {
            return new WindowStats(0, Map.of(), Map.of(), Map.of(), Map.of());
        }

        Map<String, Double> speciesRate = toRate(speciesTeams, totalTeams);
        Map<String, Double> moveRate = toRate(moveTeams, totalTeams);
        Map<String, Double> weaknessRate = toRate(weakTypes, totalTeams);
        Map<String, Double> speedBucketRate = computeSpeedBucketRate(speciesTeams, totalTeams, pokemonCache);
        return new WindowStats(totalTeams, speciesRate, moveRate, weaknessRate, speedBucketRate);
    }

    private String normalizeFormat(String format) {
        if (format == null || format.isBlank()) return defaultFormat;
        return format.trim();
    }

    private Pokemon findPokemonBySpeciesId(String speciesId) {
        Pokemon hit = firstByApiName(speciesId);
        if (hit != null) {
            return hit;
        }
        String normalized = speciesId.replace('_', '-');
        if (!normalized.equals(speciesId)) {
            hit = firstByApiName(normalized);
            if (hit != null) {
                return hit;
            }
        }
        // 舊資料可能存的是 Limitless 原始 id（indeedee-f）
        String expanded = LimitlessSpeciesSlug.expandGenderSuffix(normalized);
        return expanded == null ? null : firstByApiName(expanded);
    }

    /**
     * {@code apiName} 不是唯一鍵（唯一約束是 apiName+formId），一家鼠等型態可能共用 slug。
     * 趨勢只需要種族值／屬性，取第一筆即可，避免 NonUniqueResultException。
     */
    private Pokemon firstByApiName(String apiName) {
        return pokemonRepository.findFirstByApiNameOrderByIdAsc(apiName).orElse(null);
    }

    private Map<String, Map<String, Double>> buildTypeMap() {
        Map<String, Map<String, Double>> map = new HashMap<>();
        for (TypeEffectiveness row : typeEffectivenessRepository.findAll()) {
            String atk = row.getAttackingType().getName().toLowerCase();
            String def = row.getDefendingType().getName().toLowerCase();
            map.computeIfAbsent(atk, k -> new HashMap<>()).put(def, row.getMultiplier());
        }
        return map;
    }

    private Set<String> computeWeakTypes(Pokemon pokemon, Map<String, Map<String, Double>> atkVsDef) {
        List<String> defendingTypes = pokemon.getTypeSlots().stream()
                .map(PokemonTypeSlot::getType)
                .filter(Objects::nonNull)
                .map(type -> type.getName().toLowerCase())
                .toList();
        if (defendingTypes.isEmpty()) return Set.of();

        Set<String> weak = new HashSet<>();
        for (var atkEntry : atkVsDef.entrySet()) {
            double total = 1d;
            Map<String, Double> vsMap = atkEntry.getValue();
            for (String defType : defendingTypes) {
                total *= vsMap.getOrDefault(defType, 1d);
            }
            if (total > 1d) weak.add(atkEntry.getKey());
        }
        return weak;
    }

    private Map<String, Double> computeSpeedBucketRate(Map<String, Integer> speciesTeams,
                                                       int totalTeams,
                                                       Map<String, Pokemon> pokemonCache) {
        Map<String, Double> buckets = new LinkedHashMap<>();
        for (var e : speciesTeams.entrySet()) {
            Pokemon pokemon = pokemonCache.computeIfAbsent(e.getKey(), this::findPokemonBySpeciesId);
            if (pokemon == null || !pokemon.isStatsSynced()) continue;
            String bucket = speedBucket(pokemon.getSpeed());
            double rate = (double) e.getValue() / totalTeams;
            buckets.put(bucket, buckets.getOrDefault(bucket, 0d) + rate);
        }
        return buckets;
    }

    private String speedBucket(int baseSpeed) {
        if (baseSpeed >= 120) return "t120";
        if (baseSpeed >= 110) return "t110_119";
        if (baseSpeed >= 100) return "t100_109";
        if (baseSpeed >= 90) return "t90_99";
        if (baseSpeed >= 80) return "t80_89";
        if (baseSpeed >= 70) return "t70_79";
        if (baseSpeed >= 60) return "t60_69";
        if (baseSpeed >= 42) return "t42_59";
        return "t0_41";
    }

    private Map<String, Double> toRate(Map<String, Integer> raw, int totalTeams) {
        return raw.entrySet().stream().collect(Collectors.toMap(
                Map.Entry::getKey,
                e -> (double) e.getValue() / totalTeams
        ));
    }

    private Map<String, Object> computeSpeciesHistory(String format,
                                                      int windowDays,
                                                      Map<String, Double> currentRates,
                                                      List<Map<String, Object>> deltaRows) {
        int weeks = Math.max(2, Math.min(12, historyWeeks));
        int limit = Math.max(3, Math.min(12, chartSpeciesLimit));
        List<String> species = pickChartSpecies(currentRates, deltaRows, limit);

        List<Map<String, Object>> weekRows = new ArrayList<>();
        Instant anchor = Instant.now();
        for (int i = weeks - 1; i >= 0; i--) {
            Instant end = anchor.minus((long) i * windowDays, ChronoUnit.DAYS);
            Instant start = end.minus(windowDays, ChronoUnit.DAYS);
            WindowStats stats = calculateWindowStats(format, start, end);
            Map<String, Double> rates = new LinkedHashMap<>();
            for (String sid : species) {
                rates.put(sid, stats.speciesRate().getOrDefault(sid, 0d));
            }
            Map<String, Object> week = new LinkedHashMap<>();
            week.put("start", start.toString());
            week.put("end", end.toString());
            week.put("rates", rates);
            weekRows.add(week);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("species", species);
        out.put("weeks", weekRows);
        return out;
    }

    private List<String> pickChartSpecies(Map<String, Double> currentRates,
                                          List<Map<String, Object>> deltaRows,
                                          int limit) {
        LinkedHashSet<String> keys = new LinkedHashSet<>();
        currentRates.entrySet().stream()
                .sorted((a, b) -> Double.compare(b.getValue(), a.getValue()))
                .limit(Math.max(1, limit / 2 + 1))
                .forEach(e -> keys.add(e.getKey()));
        deltaRows.stream()
                .sorted((a, b) -> Double.compare(
                        Math.abs(((Number) b.getOrDefault("delta", 0d)).doubleValue()),
                        Math.abs(((Number) a.getOrDefault("delta", 0d)).doubleValue())))
                .limit(limit)
                .forEach(row -> keys.add(String.valueOf(row.get("key"))));
        return keys.stream().limit(limit).toList();
    }

    private List<Map<String, Object>> computeDiff(Map<String, Double> current, Map<String, Double> previous, int limit) {
        Set<String> keys = new HashSet<>();
        keys.addAll(current.keySet());
        keys.addAll(previous.keySet());
        return keys.stream()
                .map(key -> {
                    double cur = current.getOrDefault(key, 0d);
                    double prev = previous.getOrDefault(key, 0d);
                    double delta = cur - prev;
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("key", key);
                    row.put("currentRate", cur);
                    row.put("previousRate", prev);
                    row.put("delta", delta);
                    return row;
                })
                .sorted((a, b) -> Double.compare((double) b.get("delta"), (double) a.get("delta")))
                .limit(limit)
                .toList();
    }

    private List<Map<String, Object>> computeSpeedBucketDiff(Map<String, Double> current, Map<String, Double> previous) {
        List<String> order = List.of("t120", "t110_119", "t100_109", "t90_99", "t80_89", "t70_79", "t60_69", "t42_59", "t0_41");
        List<Map<String, Object>> out = new ArrayList<>();
        for (String key : order) {
            double cur = current.getOrDefault(key, 0d);
            double prev = previous.getOrDefault(key, 0d);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("bucket", key);
            row.put("currentRate", cur);
            row.put("previousRate", prev);
            row.put("delta", cur - prev);
            out.add(row);
        }
        return out;
    }

    private String toJson(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "[]";
        }
    }

    public boolean isSpeciesHistoryMissing(MetaTrendDigest digest) {
        if (digest == null) return true;
        String raw = digest.getSpeciesHistoryJson();
        if (raw == null || raw.isBlank()) return true;
        try {
            var node = objectMapper.readTree(raw);
            if (!node.isObject()) return true;
            var weeks = node.get("weeks");
            // 已算出週期資料即視為完整摘要；species 為空代表該窗口沒有樣本，不應每次請求都重算。
            return weeks == null || !weeks.isArray() || weeks.size() < 2;
        } catch (Exception e) {
            return true;
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> parseSpeciesHistory(String raw) {
        Map<String, Object> empty = new LinkedHashMap<>();
        empty.put("species", List.of());
        empty.put("weeks", List.of());
        if (raw == null || raw.isBlank()) return empty;
        try {
            Object parsed = objectMapper.readValue(raw, Object.class);
            if (parsed instanceof Map<?, ?> map) {
                return (Map<String, Object>) map;
            }
        } catch (Exception ignored) {
        }
        return empty;
    }

    private Object parseJson(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        try {
            return objectMapper.readValue(raw, Object.class);
        } catch (Exception e) {
            return List.of();
        }
    }

    private record WindowStats(
            int totalTeams,
            Map<String, Double> speciesRate,
            Map<String, Double> moveRate,
            Map<String, Double> weaknessRate,
            Map<String, Double> speedBucketRate
    ) {
    }
}
