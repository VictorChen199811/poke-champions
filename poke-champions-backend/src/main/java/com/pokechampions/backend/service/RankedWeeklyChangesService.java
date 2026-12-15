package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.OpggRankedSnapshot;
import com.pokechampions.backend.entity.OpggRankedSpecies;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.opgg.OpggBattleMode;
import com.pokechampions.backend.opgg.OpggUsageEntry;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.OpggRankedSnapshotRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * 比較兩個 Battle Data 排位快照（預設：最新 vs 約 7 天前），列出 TOP N 寶可夢的
 * 招式／道具採用率變化與道具第 1 名更替。給每週「型的變化」資訊圖使用。
 *
 * <p>快照只保留 {@code battle-data.retention-days}（預設 14 天，API 規則不允許永久封存），
 * 所以最多只能往回比較約兩週。</p>
 */
@Service
public class RankedWeeklyChangesService {

    /** 找基準快照時允許的誤差：同步時間每天略有差異。 */
    private static final Duration BASE_TOLERANCE = Duration.ofHours(12);

    private final OpggRankedSnapshotRepository snapshotRepository;
    private final PokemonRepository pokemonRepository;
    private final MoveRepository moveRepository;
    private final HeldItemRepository itemRepository;
    private final ObjectMapper objectMapper;

    public RankedWeeklyChangesService(OpggRankedSnapshotRepository snapshotRepository,
                                      PokemonRepository pokemonRepository,
                                      MoveRepository moveRepository,
                                      HeldItemRepository itemRepository,
                                      ObjectMapper objectMapper) {
        this.snapshotRepository = snapshotRepository;
        this.pokemonRepository = pokemonRepository;
        this.moveRepository = moveRepository;
        this.itemRepository = itemRepository;
        this.objectMapper = objectMapper;
    }

    public record Options(int days, int top, double thresholdPoints, int limit) {
        public static Options sanitize(Integer days, Integer top, Double threshold, Integer limit) {
            return new Options(
                    clamp(days == null ? 7 : days, 1, 13),
                    clamp(top == null ? 30 : top, 1, 50),
                    threshold == null || threshold <= 0 ? 5d : Math.min(threshold, 50d),
                    clamp(limit == null ? 6 : limit, 1, 20));
        }

        private static int clamp(int v, int min, int max) {
            return Math.max(min, Math.min(max, v));
        }
    }

    @Transactional(readOnly = true)
    public Optional<Map<String, Object>> compute(OpggBattleMode mode, Options opt) {
        Optional<OpggRankedSnapshot> currentOpt = snapshotRepository
                .findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(mode.apiValue());
        if (currentOpt.isEmpty() || !BattleDataSyncService.SOURCE.equals(currentOpt.get().getSource())) {
            return Optional.empty();
        }
        OpggRankedSnapshot current = currentOpt.get();
        Instant target = current.getComputedAt().minus(Duration.ofDays(opt.days()));
        Optional<OpggRankedSnapshot> base = snapshotRepository
                .findFirstByBattleModeAndSourceAndComputedAtLessThanEqualOrderByComputedAtDesc(
                        mode.apiValue(), BattleDataSyncService.SOURCE, target.plus(BASE_TOLERANCE));
        if (base.isEmpty() || base.get().getId().equals(current.getId())) {
            return Optional.empty();
        }
        return Optional.of(diff(current, base.get(), opt, new Names(
                pokemonRepository.findAll(), moveRepository.findAll(), itemRepository.findAll())));
    }

    /** 名稱對照（英文名／slug → 本站中日文名）。 */
    static final class Names {
        final Map<String, Pokemon> pokemon = new HashMap<>();
        final Map<String, Move> moves = new HashMap<>();
        final Map<String, HeldItem> items = new HashMap<>();

        Names(List<Pokemon> pokemon, List<Move> moves, List<HeldItem> items) {
            for (Pokemon p : pokemon) {
                if (p.getApiName() != null) this.pokemon.putIfAbsent(p.getApiName().toLowerCase(Locale.ROOT), p);
            }
            for (Move m : moves) {
                key(this.moves, m.getName(), m);
                key(this.moves, m.getDisplayName(), m);
            }
            for (HeldItem it : items) {
                key(this.items, it.getName(), it);
                key(this.items, it.getDisplayName(), it);
            }
        }

        private static <T> void key(Map<String, T> map, String raw, T value) {
            String k = slug(raw);
            if (!k.isEmpty()) map.putIfAbsent(k, value);
        }

        Map<String, Object> move(String name) {
            Move m = moves.get(slug(name));
            return label(name, m == null ? null : m.getName(), m == null ? null : m.getChineseName(),
                    m == null ? null : m.getJapaneseName());
        }

        Map<String, Object> item(String name) {
            HeldItem it = items.get(slug(name));
            return label(name, it == null ? null : it.getName(), it == null ? null : it.getChineseName(),
                    it == null ? null : it.getJapaneseName());
        }

        private static Map<String, Object> label(String en, String id, String zh, String ja) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id != null ? id : slug(en));
            m.put("en", en);
            m.put("zh", zh);
            m.put("ja", ja);
            return m;
        }
    }

    static String slug(String raw) {
        if (raw == null) return "";
        return raw.toLowerCase(Locale.ROOT)
                .replaceAll("['’‘]", "")
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-|-$", "");
    }

    Map<String, Object> diff(OpggRankedSnapshot current, OpggRankedSnapshot base, Options opt, Names names) {
        Map<String, OpggRankedSpecies> baseBySource = new HashMap<>();
        for (OpggRankedSpecies row : base.getSpecies()) baseBySource.put(row.getSourceKey(), row);

        List<OpggRankedSpecies> top = current.getSpecies().stream()
                .sorted(Comparator.comparingInt(OpggRankedSpecies::getRank))
                .limit(opt.top())
                .toList();

        List<Map<String, Object>> topItemChanges = new ArrayList<>();
        List<Map<String, Object>> moveChanges = new ArrayList<>();
        List<Map<String, Object>> itemChanges = new ArrayList<>();
        List<Map<String, Object>> speciesOut = new ArrayList<>();
        int compared = 0;

        for (OpggRankedSpecies now : top) {
            Map<String, Object> species = species(now, baseBySource.get(now.getSourceKey()), names);
            speciesOut.add(species);
            OpggRankedSpecies prev = baseBySource.get(now.getSourceKey());
            List<OpggUsageEntry> nowMoves = read(now.getMovesJson());
            List<OpggUsageEntry> nowItems = read(now.getItemsJson());
            if (prev == null || nowMoves.isEmpty()) continue;
            List<OpggUsageEntry> prevMoves = read(prev.getMovesJson());
            List<OpggUsageEntry> prevItems = read(prev.getItemsJson());
            if (prevMoves.isEmpty()) continue;
            compared++;

            collect(species, prevMoves, nowMoves, opt.thresholdPoints(), moveChanges, names::move, "move");
            collect(species, prevItems, nowItems, opt.thresholdPoints(), itemChanges, names::item, "item");

            OpggUsageEntry prevTop = first(prevItems);
            OpggUsageEntry nowTop = first(nowItems);
            if (prevTop != null && nowTop != null && !slug(prevTop.name()).equals(slug(nowTop.name()))) {
                Map<String, Object> c = new LinkedHashMap<>();
                c.put("species", species);
                c.put("before", names.item(prevTop.name()));
                c.put("beforeRate", pct(prevTop.rate()));
                c.put("after", names.item(nowTop.name()));
                c.put("afterRate", pct(nowTop.rate()));
                topItemChanges.add(c);
            }
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("source", BattleDataSyncService.SOURCE);
        body.put("sourceLabel", "Pokémon Champions Battle Data");
        body.put("sourceUrl", "https://championsbattledata.com/");
        body.put("battleMode", current.getBattleMode());
        body.put("current", meta(current));
        body.put("base", meta(base));
        body.put("top", opt.top());
        body.put("thresholdPoints", opt.thresholdPoints());
        body.put("comparedSpecies", compared);
        body.put("topItemChanges", topItemChanges);
        body.put("moves", split(moveChanges, opt.limit()));
        body.put("items", split(itemChanges, opt.limit()));
        body.put("species", speciesOut);
        return body;
    }

    private Map<String, Object> species(OpggRankedSpecies now, OpggRankedSpecies prev, Names names) {
        Map<String, Object> m = new LinkedHashMap<>();
        Pokemon p = names.pokemon.get(now.getSpeciesId().toLowerCase(Locale.ROOT));
        m.put("speciesId", now.getSpeciesId());
        m.put("rank", now.getRank());
        m.put("baseRank", prev == null ? null : prev.getRank());
        m.put("en", p == null ? now.getSourceKey() : p.getDisplayName());
        m.put("zh", p == null ? null : p.getChineseName());
        m.put("ja", p == null ? null : p.getJapaneseName());
        m.put("nationalDexNumber", p == null ? null : p.getNationalDexNumber());
        m.put("formId", p == null ? null : p.getFormId());
        m.put("mega", p != null && p.isMega());
        return m;
    }

    private interface Labeler {
        Map<String, Object> label(String name);
    }

    /** 兩個快照都有列到的條目照實比較；只出現在一邊的，另一邊視為 0（rank 外）。 */
    private static void collect(Map<String, Object> species, List<OpggUsageEntry> prev, List<OpggUsageEntry> now,
                                double threshold, List<Map<String, Object>> out, Labeler labeler, String kind) {
        Map<String, OpggUsageEntry> prevBy = new LinkedHashMap<>();
        for (OpggUsageEntry e : prev) prevBy.putIfAbsent(slug(e.name()), e);
        Map<String, OpggUsageEntry> nowBy = new LinkedHashMap<>();
        for (OpggUsageEntry e : now) nowBy.putIfAbsent(slug(e.name()), e);
        Set<String> keys = new LinkedHashSet<>(nowBy.keySet());
        keys.addAll(prevBy.keySet());
        for (String k : keys) {
            if (k.isEmpty() || "none".equals(k)) continue;
            OpggUsageEntry a = prevBy.get(k);
            OpggUsageEntry b = nowBy.get(k);
            Double before = a == null ? null : pct(a.rate());
            Double after = b == null ? null : pct(b.rate());
            double delta = round1((after == null ? 0 : after) - (before == null ? 0 : before));
            if (Math.abs(delta) < threshold) continue;
            Map<String, Object> c = new LinkedHashMap<>();
            c.put("species", species);
            c.put(kind, labeler.label((b != null ? b : a).name()));
            c.put("before", before);
            c.put("after", after);
            c.put("delta", delta);
            out.add(c);
        }
    }

    private static Map<String, Object> split(List<Map<String, Object>> changes, int limit) {
        Comparator<Map<String, Object>> byAbs = Comparator.comparingDouble(c -> -Math.abs((double) c.get("delta")));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("up", changes.stream().filter(c -> (double) c.get("delta") > 0).sorted(byAbs).limit(limit).toList());
        m.put("down", changes.stream().filter(c -> (double) c.get("delta") < 0).sorted(byAbs).limit(limit).toList());
        m.put("totalUp", changes.stream().filter(c -> (double) c.get("delta") > 0).count());
        m.put("totalDown", changes.stream().filter(c -> (double) c.get("delta") < 0).count());
        return m;
    }

    private static Map<String, Object> meta(OpggRankedSnapshot s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("season", s.getSeason());
        m.put("computedAt", s.getComputedAt());
        m.put("sourceUpdatedAt", s.getSourceUpdatedAt());
        return m;
    }

    private static OpggUsageEntry first(List<OpggUsageEntry> rows) {
        return rows.stream().filter(e -> e.rate() != null && !"none".equals(slug(e.name())))
                .max(Comparator.comparingDouble(OpggUsageEntry::rate)).orElse(null);
    }

    private static Double pct(Double rate) {
        return rate == null ? null : round1(rate * 100d);
    }

    private static double round1(double v) {
        return Math.round(v * 10d) / 10d;
    }

    private List<OpggUsageEntry> read(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json,
                    objectMapper.getTypeFactory().constructCollectionType(List.class, OpggUsageEntry.class));
        } catch (Exception e) {
            return List.of();
        }
    }
}
