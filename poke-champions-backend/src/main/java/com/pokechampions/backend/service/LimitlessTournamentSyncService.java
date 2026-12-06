package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.LimitlessStanding;
import com.pokechampions.backend.entity.LimitlessTournament;
import com.pokechampions.backend.limitless.LimitlessClient;
import com.pokechampions.backend.limitless.RegulationNameMatcher;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 從 Limitless Play 同步 VGC 賽事列表、詳情與 standings（隊伍 JSON）。
 */
@Service
public class LimitlessTournamentSyncService {

    private static final Logger log = LoggerFactory.getLogger(LimitlessTournamentSyncService.class);

    private final LimitlessClient limitlessClient;
    private final LimitlessTournamentRepository tournamentRepository;
    private final LimitlessStandingRepository standingRepository;
    private final DecklistCanonicalizationService decklistCanonicalization;
    private final TournamentTeamImportService teamImportService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    private final int requestDelayMs;
    private final int pageSize;
    private final int maxPages;
    private final String activeVgcFormat;
    private final List<String> fallbackSourceFormats;
    private final Instant fallbackSince;

    public LimitlessTournamentSyncService(
            LimitlessClient limitlessClient,
            LimitlessTournamentRepository tournamentRepository,
            LimitlessStandingRepository standingRepository,
            DecklistCanonicalizationService decklistCanonicalization,
            TournamentTeamImportService teamImportService,
            @Value("${limitless.request-delay-ms:400}") int requestDelayMs,
            @Value("${limitless.page-size:50}") int pageSize,
            @Value("${limitless.max-pages:30}") int maxPages,
            @Value("${limitless.active-vgc-format:M-D}") String activeVgcFormat,
            @Value("${limitless.fallback-source-formats:}") String fallbackSourceFormats,
            @Value("${limitless.fallback-since:}") String fallbackSince) {
        this.limitlessClient = limitlessClient;
        this.tournamentRepository = tournamentRepository;
        this.standingRepository = standingRepository;
        this.decklistCanonicalization = decklistCanonicalization;
        this.teamImportService = teamImportService;
        this.requestDelayMs = requestDelayMs;
        this.pageSize = pageSize;
        this.maxPages = maxPages;
        this.activeVgcFormat = activeVgcFormat;
        this.fallbackSourceFormats = Arrays.stream(fallbackSourceFormats.split(","))
                .map(String::trim)
                .filter(f -> !f.isEmpty())
                .toList();
        this.fallbackSince = fallbackSince == null || fallbackSince.isBlank()
                ? null
                : LocalDate.parse(fallbackSince.trim()).atStartOfDay(ZoneOffset.UTC).toInstant();
    }

    /** 增量同步（預設）：已同步過 standings 的賽事跳過，只處理新賽事。 */
    @Transactional
    public SyncReport syncActiveFormat() {
        return syncFormat("VGC", activeVgcFormat, false);
    }

    /** @param forceResync true 時強制重新同步所有賽事的 standings（用於資料修正）。 */
    @Transactional
    public SyncReport syncFormat(String game, String format) {
        return syncFormat(game, format, false);
    }

    @Transactional
    public SyncReport syncFormat(String game, String format, boolean forceResync) {
        decklistCanonicalization.reloadAliasMaps();
        Counters c = new Counters();

        log.info("Limitless 開始同步: game={} format={} forceResync={}", game, format, forceResync);

        syncListing(game, format, format, false, forceResync, c);

        if (usesFallback(format)) {
            for (String source : fallbackSourceFormats) {
                if (!source.equalsIgnoreCase(format)) {
                    syncListing(game, source, format, true, forceResync, c);
                }
            }
        }

        log.info("Limitless 同步完成: game={} format={} pages={} new={} skipped={} relabeled={} standingsRows={} teamsImported={} errors={}",
                game, format, c.pagesFetched, c.tournamentsTouched, c.skipped, c.relabeled, c.standingsRows,
                c.teamsImported, c.errors);
        return new SyncReport(game, format, c.pagesFetched, c.tournamentsTouched, c.skipped, c.standingsRows,
                c.teamsImported, c.errors);
    }

    /**
     * Limitless 尚未提供 {@code format} 這個格式時，是否要從其他格式（舊格式 / CUSTOM）補抓。
     * 只對目前的 active format 生效，避免手動同步舊格式時誤收新賽事。
     */
    private boolean usesFallback(String format) {
        return format != null && format.equalsIgnoreCase(activeVgcFormat)
                && !fallbackSourceFormats.isEmpty() && fallbackSince != null;
    }

    /**
     * 分頁抓 {@code listFormat} 的賽事列表並同步，存成 {@code storeFormat}。
     * {@code fallback} 為 true 時以 {@link RegulationNameMatcher} 過濾，並在列表早於 fallbackSince 時停止分頁。
     */
    private void syncListing(String game, String listFormat, String storeFormat, boolean fallback,
                             boolean forceResync, Counters c) {
        for (int page = 1; page <= maxPages; page++) {
            sleep();
            List<Map<String, Object>> batch;
            try {
                batch = limitlessClient.listTournaments(game, listFormat, pageSize, page);
            } catch (Exception e) {
                log.warn("Limitless 列表 {} page {} 失敗: {}", listFormat, page, e.getMessage());
                c.errors++;
                break;
            }
            c.pagesFetched++;
            if (batch.isEmpty()) {
                log.info("Limitless 列表 {} page {} 無資料，結束分頁", listFormat, page);
                break;
            }

            boolean reachedOlderThanSince = false;
            for (Map<String, Object> row : batch) {
                String tid = stringVal(row.get("id"));
                if (tid == null || tid.isBlank()) {
                    continue;
                }
                if (fallback) {
                    Instant date = parseInstant(row.get("date"));
                    if (date != null && date.isBefore(fallbackSince)) {
                        reachedOlderThanSince = true;
                    }
                    if (!RegulationNameMatcher.belongsToTarget(
                            storeFormat, listFormat, stringVal(row.get("name")), date, fallbackSince)) {
                        continue;
                    }
                }
                // 增量同步：已有 syncedStandingsAt 的舊賽事跳過（除非強制重算）
                if (!forceResync) {
                    Optional<LimitlessTournament> existing = tournamentRepository.findByTournamentId(tid);
                    if (existing.isPresent() && existing.get().getSyncedStandingsAt() != null) {
                        LimitlessTournament t = existing.get();
                        if (fallback && !storeFormat.equals(t.getFormat())) {
                            // 之前以舊格式標籤同步過，改歸到目標格式
                            t.setFormat(storeFormat);
                            t.setUpdatedAt(Instant.now());
                            tournamentRepository.save(t);
                            c.relabeled++;
                        }
                        c.skipped++;
                        continue;
                    }
                }
                try {
                    int n = syncOneTournament(game, storeFormat, row, fallback, c);
                    c.tournamentsTouched++;
                    c.standingsRows += n;
                } catch (Exception e) {
                    log.warn("同步賽事 {} 失敗: {}", tid, e.getMessage());
                    c.errors++;
                }
            }

            if (batch.size() < pageSize || reachedOlderThanSince) {
                break;
            }
        }
    }

    private static final class Counters {
        int pagesFetched;
        int tournamentsTouched;
        int skipped;
        int relabeled;
        int standingsRows;
        int teamsImported;
        int errors;
    }

    /** @param lockFormat true 時不讓 details 的 format 覆蓋（fallback 賽事在 Limitless 上標的是舊格式）。 */
    private int syncOneTournament(String game, String format, Map<String, Object> listRow, boolean lockFormat,
                                  Counters c) throws JsonProcessingException {
        String tid = stringVal(listRow.get("id"));
        LimitlessTournament t = tournamentRepository.findByTournamentId(tid)
                .orElseGet(LimitlessTournament::new);
        t.setTournamentId(tid);
        t.setGame(game);
        t.setFormat(format);
        applyListRow(t, listRow);
        t.setUpdatedAt(Instant.now());

        sleep();
        Map<String, Object> details = limitlessClient.getTournamentDetails(tid);
        if (!details.isEmpty()) {
            applyDetails(t, details, lockFormat);
        }

        tournamentRepository.save(t);

        if (!Boolean.TRUE.equals(t.getDecklists())) {
            return 0;
        }

        sleep();
        List<Map<String, Object>> standings = limitlessClient.getStandings(tid);
        int n = 0;
        Instant now = Instant.now();
        List<TournamentTeamImportService.Entry> topEntries = new ArrayList<>();
        for (Map<String, Object> st : standings) {
            String player = stringVal(st.get("player"));
            if (player == null || player.isBlank()) {
                continue;
            }
            Object deck = st.get("decklist");
            Object normalizedDeck = deck == null ? null : decklistCanonicalization.normalizeDecklist(deck);
            String deckJson = normalizedDeck == null ? null : objectMapper.writeValueAsString(normalizedDeck);

            Optional<LimitlessStanding> existing = standingRepository.findByTournamentAndPlayerName(t, player);
            LimitlessStanding row = existing.orElseGet(LimitlessStanding::new);
            row.setTournament(t);
            row.setPlayerName(player);
            row.setTournamentPlacing(intVal(st.get("placing")));
            applyRecord(row, st);
            row.setDecklistJson(deckJson);
            row.setIngestedAt(now);
            standingRepository.save(row);
            n++;
            if (teamImportService.qualifies(row.getTournamentPlacing())) {
                topEntries.add(TournamentTeamImportService.Entry.of(row));
            }
        }

        t.setSyncedStandingsAt(now);
        tournamentRepository.save(t);
        importTopTeams(t, topEntries, c);
        return n;
    }

    /** 前幾名隊伍匯入「隊伍探索」；在獨立交易中執行，失敗只記錄，不影響賽事同步本身。 */
    private void importTopTeams(LimitlessTournament t, List<TournamentTeamImportService.Entry> entries, Counters c) {
        if (entries.isEmpty()) {
            return;
        }
        try {
            c.teamsImported += teamImportService.importTopTeams(
                    TournamentTeamImportService.TournamentInfo.of(t), entries);
        } catch (Exception e) {
            log.warn("賽事 {} 前幾名隊伍匯入失敗: {}", t.getTournamentId(), e.getMessage());
        }
    }

    private void applyListRow(LimitlessTournament t, Map<String, Object> row) {
        t.setName(Optional.ofNullable(stringVal(row.get("name"))).orElse(""));
        t.setPlayers(intVal(row.get("players")));
        t.setOrganizerId(intVal(row.get("organizerId")));
        t.setTournamentDate(parseInstant(row.get("date")));
    }

    private void applyDetails(LimitlessTournament t, Map<String, Object> details, boolean lockFormat) {
        if (details.containsKey("name")) {
            String n = stringVal(details.get("name"));
            if (n != null && !n.isBlank()) {
                t.setName(n);
            }
        }
        if (details.containsKey("players")) {
            t.setPlayers(intVal(details.get("players")));
        }
        if (details.containsKey("date")) {
            Instant d = parseInstant(details.get("date"));
            if (d != null) {
                t.setTournamentDate(d);
            }
        }
        Object deck = details.get("decklists");
        if (deck instanceof Boolean b) {
            t.setDecklists(b);
        }
        Object org = details.get("organizer");
        if (org instanceof Map<?, ?> om) {
            Object oid = om.get("id");
            if (oid instanceof Number num) {
                t.setOrganizerId(num.intValue());
            }
        }
        if (!lockFormat && details.containsKey("format")) {
            String f = stringVal(details.get("format"));
            if (f != null && !f.isBlank()) {
                t.setFormat(f);
            }
        }
    }

    private static String stringVal(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static Integer intVal(Object o) {
        if (o instanceof Number n) {
            return n.intValue();
        }
        if (o instanceof String s) {
            String t = s.trim();
            if (t.isEmpty()) {
                return null;
            }
            try {
                return Integer.parseInt(t);
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private static void applyRecord(LimitlessStanding row, Map<String, Object> st) {
        // 直接欄位（top-level wins/losses/ties）
        Integer wins = intOrAlt(st, "wins", "win", "w");
        Integer losses = intOrAlt(st, "losses", "loss", "l");
        Integer ties = intOrAlt(st, "ties", "draws", "draw", "t");
        if (wins != null || losses != null || ties != null) {
            row.setWins(wins);
            row.setLosses(losses);
            row.setTies(ties);
            return;
        }

        // Limitless VGC API 的 record 是巢狀物件 {"wins": 10, "losses": 1, "ties": 0}
        Object recordObj = st.get("record");
        if (recordObj instanceof Map<?, ?> recordMap) {
            Map<String, Object> rm = (Map<String, Object>) recordMap;
            row.setWins(intOrAlt(rm, "wins", "win", "w"));
            row.setLosses(intOrAlt(rm, "losses", "loss", "l"));
            row.setTies(intOrAlt(rm, "ties", "draws", "draw", "t"));
            return;
        }

        // 最後嘗試 "10-1-0" 字串格式
        String record = stringVal(recordObj);
        if (record == null || record.isBlank()) {
            row.setWins(null);
            row.setLosses(null);
            row.setTies(null);
            return;
        }
        String[] parts = record.trim().split("\\s*-\\s*");
        if (parts.length < 2) {
            row.setWins(null);
            row.setLosses(null);
            row.setTies(null);
            return;
        }
        row.setWins(parseIntSafe(parts[0]));
        row.setLosses(parseIntSafe(parts[1]));
        row.setTies(parts.length >= 3 ? parseIntSafe(parts[2]) : 0);
    }

    private static Integer intOrAlt(Map<String, Object> src, String... keys) {
        for (String key : keys) {
            if (src.containsKey(key)) {
                Integer v = intVal(src.get(key));
                if (v != null) {
                    return v;
                }
            }
        }
        return null;
    }

    private static Integer parseIntSafe(String raw) {
        if (raw == null) {
            return null;
        }
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    private static Instant parseInstant(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof Instant i) {
            return i;
        }
        String s = String.valueOf(o);
        if (s.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(s);
        } catch (Exception e) {
            return null;
        }
    }

    private void sleep() {
        if (requestDelayMs <= 0) {
            return;
        }
        try {
            Thread.sleep(requestDelayMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    public record SyncReport(
            String game,
            String format,
            int pagesFetched,
            int tournamentsTouched,
            int skipped,
            int standingsRows,
            int teamsImported,
            int errors
    ) {}
}
