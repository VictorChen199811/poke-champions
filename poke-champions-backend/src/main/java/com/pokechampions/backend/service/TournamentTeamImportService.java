package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.LimitlessStanding;
import com.pokechampions.backend.entity.LimitlessTournament;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.entity.PokemonAbility;
import com.pokechampions.backend.entity.PokemonMove;
import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.repository.AppUserRepository;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import com.pokechampions.backend.repository.PokemonAbilityRepository;
import com.pokechampions.backend.repository.PokemonMoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import com.pokechampions.backend.repository.SharedTeamRepository;
import com.pokechampions.backend.util.LimitlessSpeciesSlug;
import com.pokechampions.backend.util.NatureSlug;
import com.pokechampions.backend.util.RosterDtoMapper;
import com.pokechampions.backend.util.RosterSlugUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * 把 Limitless 賽事前幾名（預設前四名）的隊伍轉成公開分享隊伍，出現在「隊伍探索」。
 *
 * <p>隊伍快照與前端組隊建構器存的格式相同（pokemon 實體、types、ability、moves、heldItem…），
 * 所以詳情頁、匯入組隊建構器、傷害計算等既有功能都能直接使用。
 * 以 {@code source_key} 去重，同一位選手在同一場賽事只會匯入一次。
 */
@Service
public class TournamentTeamImportService {

    private static final Logger log = LoggerFactory.getLogger(TournamentTeamImportService.class);

    /** 自動匯入隊伍的擁有者；不是 Firebase 帳號，沒有人能以此身分登入或修改 */
    static final String SYSTEM_OWNER_UID = "system:limitless-import";
    static final String SYSTEM_OWNER_NAME = "Limitless VGC";

    private static final int TEAM_SIZE = 6;
    private static final int MAX_MOVES = 4;
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    private final SharedTeamRepository sharedTeamRepository;
    private final AppUserRepository appUserRepository;
    private final PokemonRepository pokemonRepository;
    private final PokemonMoveRepository pokemonMoveRepository;
    private final PokemonAbilityRepository pokemonAbilityRepository;
    private final HeldItemRepository heldItemRepository;
    private final LimitlessTournamentRepository tournamentRepository;
    private final LimitlessStandingRepository standingRepository;
    private final TeamShareService teamShareService;
    private final ObjectMapper objectMapper;
    private final int topPlacing;
    /** 經過 Spring 代理的自己，讓 backfill 呼叫 importTopTeams 時 REQUIRES_NEW 交易仍然生效 */
    private final TournamentTeamImportService self;

    public TournamentTeamImportService(
            SharedTeamRepository sharedTeamRepository,
            AppUserRepository appUserRepository,
            PokemonRepository pokemonRepository,
            PokemonMoveRepository pokemonMoveRepository,
            PokemonAbilityRepository pokemonAbilityRepository,
            HeldItemRepository heldItemRepository,
            LimitlessTournamentRepository tournamentRepository,
            LimitlessStandingRepository standingRepository,
            TeamShareService teamShareService,
            ObjectMapper objectMapper,
            @Value("${limitless.import-top-placing:4}") int topPlacing,
            @Lazy TournamentTeamImportService self) {
        this.sharedTeamRepository = sharedTeamRepository;
        this.appUserRepository = appUserRepository;
        this.pokemonRepository = pokemonRepository;
        this.pokemonMoveRepository = pokemonMoveRepository;
        this.pokemonAbilityRepository = pokemonAbilityRepository;
        this.heldItemRepository = heldItemRepository;
        this.tournamentRepository = tournamentRepository;
        this.standingRepository = standingRepository;
        this.teamShareService = teamShareService;
        this.objectMapper = objectMapper;
        this.topPlacing = topPlacing;
        this.self = self;
    }

    /** 匯入時需要的賽事資訊（與 JPA 實體脫鉤，才能在獨立交易中使用） */
    public record TournamentInfo(String tournamentId, String name, Instant date, Integer players) {
        static TournamentInfo of(LimitlessTournament t) {
            return new TournamentInfo(t.getTournamentId(), t.getName(), t.getTournamentDate(), t.getPlayers());
        }
    }

    /** 單一選手的成績與隊伍 */
    public record Entry(String playerName, Integer placing, Integer wins, Integer losses, Integer ties,
                        String decklistJson) {
        static Entry of(LimitlessStanding s) {
            return new Entry(s.getPlayerName(), s.getTournamentPlacing(), s.getWins(), s.getLosses(), s.getTies(),
                    s.getDecklistJson());
        }
    }

    public boolean qualifies(Integer placing) {
        return placing != null && placing >= 1 && placing <= topPlacing;
    }

    /**
     * 在獨立交易中匯入一場賽事的前幾名隊伍。失敗不會影響呼叫端（賽事同步）的交易。
     *
     * @return 新建立的隊伍數
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public int importTopTeams(TournamentInfo tournament, List<Entry> entries) {
        List<Entry> top = entries.stream()
                .filter(e -> qualifies(e.placing()))
                .filter(e -> e.decklistJson() != null && !e.decklistJson().isBlank())
                .sorted(Comparator.comparing(Entry::placing))
                .toList();
        if (top.isEmpty()) {
            return 0;
        }

        RosterIndex roster = null;
        AppUser owner = null;
        int created = 0;
        for (Entry e : top) {
            String sourceKey = sourceKey(tournament.tournamentId(), e.playerName());
            if (sharedTeamRepository.existsBySourceKey(sourceKey)) {
                continue;
            }
            if (roster == null) {
                roster = new RosterIndex(pokemonRepository.findAll());
                owner = systemOwner();
            }
            Optional<SharedTeam> team = buildTeam(tournament, e, sourceKey, roster);
            if (team.isEmpty()) {
                log.info("賽事 {} 選手 {} 的隊伍無法對應圖鑑，略過匯入", tournament.tournamentId(), e.playerName());
                continue;
            }
            teamShareService.create(team.get(), owner);
            created++;
        }
        if (created > 0) {
            log.info("賽事 {} 匯入 {} 支前 {} 名隊伍至隊伍探索", tournament.tournamentId(), created, topPlacing);
        }
        return created;
    }

    /**
     * 補匯入：掃描已同步過的賽事（增量同步會跳過舊賽事，所以功能上線前的賽事需要手動補）。
     *
     * @param format   賽制，如 M-D
     * @param maxCount 最多掃描幾場（依賽事日期由新到舊）
     */
    public BackfillReport backfill(String format, int maxCount) {
        List<LimitlessTournament> tournaments = tournamentRepository
                .findByFormatIgnoreCaseOrderByTournamentDateDesc(format, PageRequest.of(0, Math.max(1, maxCount)))
                .getContent();
        int scanned = 0;
        int created = 0;
        int errors = 0;
        for (LimitlessTournament t : tournaments) {
            scanned++;
            try {
                List<Entry> entries = standingRepository.findStandingsForTournament(t).stream()
                        .filter(s -> qualifies(s.getTournamentPlacing()))
                        .map(Entry::of)
                        .toList();
                created += self.importTopTeams(TournamentInfo.of(t), entries);
            } catch (Exception ex) {
                errors++;
                log.warn("補匯入賽事 {} 隊伍失敗: {}", t.getTournamentId(), ex.getMessage());
            }
        }
        return new BackfillReport(format, scanned, created, errors);
    }

    /**
     * 用重新抓取的 decklist 修正一場賽事已匯入的隊伍（只更新既有隊伍，不建立新隊伍）。
     * 分享碼、標題、瀏覽數都保留；重建結果比現有資料少成員或少道具時不覆蓋。
     *
     * @param dryRun true 時只計算會變動的隊伍，不寫入
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public RefreshCounts refreshImportedTeams(TournamentInfo tournament, List<Entry> entries, boolean dryRun) {
        Map<String, Entry> bySourceKey = new LinkedHashMap<>();
        for (Entry e : entries) {
            if (e.decklistJson() != null && !e.decklistJson().isBlank()) {
                bySourceKey.put(sourceKey(tournament.tournamentId(), e.playerName()), e);
            }
        }
        RefreshCounts counts = new RefreshCounts();
        if (bySourceKey.isEmpty()) {
            return counts;
        }
        List<SharedTeam> existing = sharedTeamRepository.findBySourceKeyIn(bySourceKey.keySet());
        if (existing.isEmpty()) {
            return counts;
        }

        RosterIndex roster = new RosterIndex(pokemonRepository.findAll());
        for (SharedTeam team : existing) {
            counts.teamsChecked++;
            Optional<SharedTeam> rebuilt =
                    buildTeam(tournament, bySourceKey.get(team.getSourceKey()), team.getSourceKey(), roster);
            JsonNode before = readTree(team.getTeamSnapshot());
            JsonNode after = rebuilt.map(t -> readTree(t.getTeamSnapshot())).orElse(null);
            int membersBefore = countFilled(before, "pokemon");
            int itemsBefore = countFilled(before, "heldItem");
            int membersAfter = countFilled(after, "pokemon");
            int itemsAfter = countFilled(after, "heldItem");
            if (membersAfter < membersBefore || itemsAfter < itemsBefore) {
                counts.teamsKept++;
                log.warn("隊伍 {} 重建後資料變少（成員 {}→{}、道具 {}→{}），保留原資料", team.getSourceKey(),
                        membersBefore, membersAfter, itemsBefore, itemsAfter);
                continue;
            }
            if (Objects.equals(before, after)) {
                continue;
            }
            counts.teamsUpdated++;
            if (membersAfter > membersBefore) {
                counts.teamsWithMembersAdded++;
            }
            if (itemsAfter > itemsBefore) {
                counts.teamsWithItemsAdded++;
            }
            if (!dryRun) {
                sharedTeamRepository.updateImportedContent(team.getSourceKey(),
                        rebuilt.get().getTeamSnapshot(), rebuilt.get().getPreviewPokemonIds());
            }
        }
        return counts;
    }

    /** {@link #refreshImportedTeams} 的統計 */
    public static final class RefreshCounts {
        int teamsChecked;
        int teamsUpdated;
        int teamsWithItemsAdded;
        int teamsWithMembersAdded;
        int teamsKept;

        void add(RefreshCounts other) {
            teamsChecked += other.teamsChecked;
            teamsUpdated += other.teamsUpdated;
            teamsWithItemsAdded += other.teamsWithItemsAdded;
            teamsWithMembersAdded += other.teamsWithMembersAdded;
            teamsKept += other.teamsKept;
        }
    }

    private static int countFilled(JsonNode snapshot, String field) {
        int n = 0;
        if (snapshot != null) {
            for (JsonNode member : snapshot) {
                if (member.hasNonNull(field)) {
                    n++;
                }
            }
        }
        return n;
    }

    private JsonNode readTree(String json) {
        try {
            return json == null ? null : objectMapper.readTree(json);
        } catch (Exception ex) {
            return null;
        }
    }

    public record BackfillReport(String format, int tournamentsScanned, int teamsCreated, int errors) {}

    // ── 建立隊伍 ─────────────────────────────────────────

    Optional<SharedTeam> buildTeam(TournamentInfo tournament, Entry entry, String sourceKey, RosterIndex roster) {
        List<Map<String, Object>> deck = parseDecklist(entry.decklistJson());
        List<Map<String, Object>> members = new ArrayList<>();
        List<Map<String, Object>> previews = new ArrayList<>();
        for (Map<String, Object> mon : deck) {
            if (members.size() >= TEAM_SIZE) {
                break;
            }
            Pokemon pokemon = roster.resolve(str(mon.get("id")));
            if (pokemon == null) {
                log.warn("賽事 {} 選手 {} 的 {} 無法對應圖鑑，該成員不匯入",
                        tournament.tournamentId(), entry.playerName(), mon.get("id"));
                continue;
            }
            members.add(buildMember(pokemon, mon, roster));
            previews.add(previewOf(pokemon));
        }
        if (members.isEmpty()) {
            return Optional.empty();
        }
        while (members.size() < TEAM_SIZE) {
            members.add(emptyMember());
        }

        SharedTeam team = new SharedTeam();
        team.setTitle(truncate(title(tournament, entry), 100));
        team.setDescription(truncate(description(tournament, entry), 500));
        team.setTeamSnapshot(toJson(members));
        team.setPreviewPokemonIds(toJson(previews));
        team.setPublic(true);
        team.setBattleFormat("doubles");
        team.setSourceKey(sourceKey);
        if (tournament.date() != null) {
            team.setCreatedAt(LocalDateTime.ofInstant(tournament.date(), ZoneOffset.UTC));
        }
        return Optional.of(team);
    }

    private Map<String, Object> buildMember(Pokemon pokemon, Map<String, Object> mon, RosterIndex roster) {
        List<Map<String, Object>> learnable = pokemonMoveRepository.findByPokemon(pokemon).stream()
                .map(RosterDtoMapper::learnableMove)
                .toList();
        List<Map<String, Object>> abilities = abilitiesOf(pokemon);
        HeldItem item = findItem(mon);

        List<Object> moves = new ArrayList<>();
        if (mon.get("attacks") instanceof List<?> attacks) {
            for (Object a : attacks) {
                if (moves.size() >= MAX_MOVES) {
                    break;
                }
                Map<String, Object> mv = findByName(learnable, str(a));
                if (mv != null && !moves.contains(mv)) {
                    moves.add(mv);
                }
            }
        }
        while (moves.size() < MAX_MOVES) {
            moves.add(null);
        }

        String listedAbility = str(mon.get("ability"));
        Map<String, Object> baseAbility = findByName(abilities, listedAbility);
        Map<String, Object> ability = baseAbility;
        if (ability == null) {
            if (listedAbility == null || listedAbility.isBlank()) {
                // 只有 Limitless 沒填特性時才用唯一特性補；填了卻對不上代表圖鑑缺資料，不能猜
                if (abilities.size() == 1) {
                    ability = abilities.get(0);
                    baseAbility = ability;
                }
            } else {
                // 有些選手填的是 Mega 後的特性；此時原形態的特性未知，baseAbility 留空
                if (item != null && item.getCategory() == HeldItem.ItemCategory.MEGA_STONE) {
                    ability = megaAbility(pokemon, listedAbility, roster);
                }
                if (ability == null) {
                    log.warn("{} 的特性「{}」不在圖鑑中，匯入時留空", pokemon.getApiName(), listedAbility);
                }
            }
        }

        Map<String, Object> member = new LinkedHashMap<>();
        member.put("pokemon", objectMapper.convertValue(pokemon, new TypeReference<Map<String, Object>>() {}));
        member.put("types", pokemon.getTypeNames().stream().map(t -> t.toLowerCase()).toList());
        member.put("ability", ability);
        member.put("baseAbility", baseAbility);
        member.put("statPoints", zeroStatPoints());
        member.put("nature", NatureSlug.fromName(str(mon.get("nature"))));
        member.put("moves", moves);
        member.put("heldItem", item == null ? null
                : objectMapper.convertValue(item, new TypeReference<Map<String, Object>>() {}));
        return member;
    }

    private List<Map<String, Object>> abilitiesOf(Pokemon pokemon) {
        return pokemonAbilityRepository.findByPokemonOrderBySlot(pokemon).stream()
                .map(RosterDtoMapper::pokemonAbility)
                .toList();
    }

    private Map<String, Object> megaAbility(Pokemon base, String listedAbility, RosterIndex roster) {
        for (Pokemon mega : roster.megasOf(base)) {
            Map<String, Object> found = findByName(abilitiesOf(mega), listedAbility);
            if (found != null) {
                return found;
            }
        }
        return null;
    }

    private HeldItem findItem(Map<String, Object> mon) {
        String item = str(mon.get("item"));
        if (item == null || item.isBlank() || "NONE".equalsIgnoreCase(item)) {
            // 同步當時道具表缺這個道具，但保留了原名：道具表補齊後就查得到
            item = RosterSlugUtils.toSlug(str(mon.get(DecklistCanonicalizationService.UNKNOWN_ITEM_KEY)));
        }
        return item == null || item.isBlank() ? null
                : heldItemRepository.findByName(item.toLowerCase()).orElse(null);
    }

    private static Map<String, Object> findByName(List<Map<String, Object>> list, String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String slug = RosterSlugUtils.toSlug(raw);
        for (Map<String, Object> m : list) {
            if (Objects.equals(m.get("name"), slug)
                    || Objects.equals(RosterSlugUtils.toSlug(str(m.get("displayName"))), slug)) {
                return m;
            }
        }
        return null;
    }

    private static Map<String, Object> previewOf(Pokemon p) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("apiName", p.getApiName());
        m.put("nationalDexNumber", p.getNationalDexNumber());
        m.put("formId", p.getFormId());
        m.put("mega", p.isMega());
        return m;
    }

    private static Map<String, Object> emptyMember() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("pokemon", null);
        m.put("types", List.of());
        m.put("ability", null);
        m.put("baseAbility", null);
        m.put("statPoints", zeroStatPoints());
        m.put("nature", NatureSlug.NEUTRAL);
        List<Object> moves = new ArrayList<>();
        for (int i = 0; i < MAX_MOVES; i++) {
            moves.add(null);
        }
        m.put("moves", moves);
        m.put("heldItem", null);
        return m;
    }

    private static Map<String, Object> zeroStatPoints() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String k : List.of("hp", "attack", "defense", "specialAttack", "specialDefense", "speed")) {
            m.put(k, 0);
        }
        return m;
    }

    static String title(TournamentInfo t, Entry e) {
        String name = t.name() == null || t.name().isBlank() ? t.tournamentId() : t.name().trim();
        return "#" + e.placing() + " " + e.playerName() + " · " + name;
    }

    static String description(TournamentInfo t, Entry e) {
        List<String> parts = new ArrayList<>();
        parts.add("Limitless VGC");
        if (t.date() != null) {
            parts.add(DATE_FMT.format(t.date().atZone(ZoneOffset.UTC)));
        }
        if (e.wins() != null && e.losses() != null) {
            parts.add(e.wins() + "-" + e.losses() + "-" + (e.ties() == null ? 0 : e.ties()));
        }
        if (t.players() != null && t.players() > 0) {
            parts.add(t.players() + " players");
        }
        return String.join(" · ", parts);
    }

    static String sourceKey(String tournamentId, String playerName) {
        return truncate("limitless:" + tournamentId + ":" + playerName, 200);
    }

    private AppUser systemOwner() {
        return appUserRepository.findByFirebaseUid(SYSTEM_OWNER_UID).orElseGet(() -> {
            AppUser u = new AppUser();
            u.setFirebaseUid(SYSTEM_OWNER_UID);
            u.setDisplayName(SYSTEM_OWNER_NAME);
            return appUserRepository.save(u);
        });
    }

    private List<Map<String, Object>> parseDecklist(String json) {
        try {
            List<Object> raw = objectMapper.readValue(json, new TypeReference<List<Object>>() {});
            List<Map<String, Object>> out = new ArrayList<>();
            for (Object o : raw) {
                if (o instanceof Map<?, ?> m) {
                    Map<String, Object> copy = new HashMap<>();
                    m.forEach((k, v) -> copy.put(String.valueOf(k), v));
                    out.add(copy);
                }
            }
            return out;
        } catch (Exception ex) {
            return List.of();
        }
    }

    private String toJson(Object o) {
        try {
            return objectMapper.writeValueAsString(o);
        } catch (Exception ex) {
            throw new IllegalStateException("隊伍快照序列化失敗", ex);
        }
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static String truncate(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }

    /**
     * Limitless 物種 id → 組隊建構器用的寶可夢。
     * 組隊建構器只放非 Mega 形態（Mega 由持有的 Mega 石決定），所以 Mega id 會對應回原形態。
     */
    static final class RosterIndex {
        private final Map<String, Pokemon> bySlug = new HashMap<>();
        private final Map<String, Pokemon> baseByApiName = new HashMap<>();
        private final Map<Integer, Pokemon> baseByDex = new HashMap<>();
        private final Map<Integer, List<Pokemon>> megasByDex = new HashMap<>();

        RosterIndex(List<Pokemon> all) {
            List<Pokemon> sorted = new ArrayList<>(all);
            sorted.sort(Comparator.comparing(Pokemon::getFormId, Comparator.nullsLast(Comparator.naturalOrder())));
            for (Pokemon p : sorted) {
                String slug = LimitlessSpeciesSlug.fromPokemon(p);
                if (!slug.isBlank()) {
                    bySlug.putIfAbsent(slug, p);
                }
                if (!p.isMega()) {
                    baseByApiName.putIfAbsent(p.getApiName().toLowerCase(), p);
                    baseByDex.putIfAbsent(p.getNationalDexNumber(), p);
                } else {
                    megasByDex.computeIfAbsent(p.getNationalDexNumber(), k -> new ArrayList<>()).add(p);
                }
            }
        }

        List<Pokemon> megasOf(Pokemon base) {
            return megasByDex.getOrDefault(base.getNationalDexNumber(), List.of());
        }

        Pokemon resolve(String id) {
            if (id == null || id.isBlank()) {
                return null;
            }
            String slug = id.toLowerCase().trim();
            Pokemon p = bySlug.get(slug);
            if (p == null) {
                p = baseByApiName.get(slug);
            }
            if (p == null) {
                String expanded = LimitlessSpeciesSlug.expandGenderSuffix(slug);
                if (expanded != null) {
                    p = bySlug.get(expanded);
                }
            }
            if (p == null || !p.isMega()) {
                return p;
            }
            String baseSlug = slug.replaceAll("-mega(-[xy])?$", "");
            Pokemon base = baseByApiName.get(baseSlug);
            if (base == null) {
                base = baseByApiName.get(p.getApiName().toLowerCase().replaceAll("-mega(-[xy])?$", ""));
            }
            return base != null ? base : baseByDex.get(p.getNationalDexNumber());
        }
    }
}
