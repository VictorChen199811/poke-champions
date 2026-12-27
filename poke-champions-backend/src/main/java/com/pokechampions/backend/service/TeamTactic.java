package com.pokechampions.backend.service;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Explicit setters and moves present in saved lineups, including tournament imports. */
public enum TeamTactic {
    TAILWIND("tailwind", null, "tailwind"),
    TRICK_ROOM("trick-room", null, "trick-room"),
    SUN("sun", "drought", "sunny-day"),
    RAIN("rain", "drizzle", "rain-dance"),
    SAND("sand", "sand-stream", "sandstorm"),
    SNOW("snow", "snow-warning", "snowscape", "hail", "chilly-reception"),
    SCREENS("screens", null, "reflect", "light-screen", "aurora-veil"),
    REDIRECTION("redirection", null, "follow-me", "rage-powder"),
    HAZARDS("hazards", null, "stealth-rock", "spikes", "toxic-spikes", "sticky-web"),
    PIVOT("pivot", null, "u-turn", "volt-switch", "flip-turn", "parting-shot", "chilly-reception", "teleport");

    private final String key;
    private final String ability;
    private final List<String> moves;

    TeamTactic(String key, String ability, String... moves) {
        this.key = key;
        this.ability = ability;
        this.moves = List.of(moves);
    }

    public static TeamTactic fromKey(String key) {
        return Arrays.stream(values()).filter(t -> t.key.equals(key)).findFirst().orElse(null);
    }

    // Only enum constants enter the path. Search input is never a JSONPath expression.
    public String path() {
        Stream<String> conditions = moves.stream().map(move -> "@.moves[*].name == \"" + move + "\"");
        if (ability != null) {
            conditions = Stream.concat(conditions, Stream.of("@.ability.name == \"" + ability + "\""));
        }
        return "$[*] ? (@.pokemon.apiName != null && (" + conditions.collect(Collectors.joining(" || ")) + "))";
    }

    public static List<String> detect(Object snapshot) {
        if (!(snapshot instanceof List<?> slots)) return List.of();
        Set<String> abilities = new HashSet<>();
        Set<String> attacks = new HashSet<>();
        for (Object slot : slots) {
            if (!(slot instanceof Map<?, ?> member) || !(member.get("pokemon") instanceof Map<?, ?> mon)
                    || mon.get("apiName") == null) continue;
            if (member.get("ability") instanceof Map<?, ?> a && a.get("name") instanceof String name) {
                abilities.add(name);
            }
            if (member.get("moves") instanceof List<?> list) {
                for (Object move : list) {
                    if (move instanceof Map<?, ?> m && m.get("name") instanceof String name) attacks.add(name);
                }
            }
        }
        return Arrays.stream(values())
                .filter(t -> abilities.contains(t.ability) || t.moves.stream().anyMatch(attacks::contains))
                .map(t -> t.key).toList();
    }
}
