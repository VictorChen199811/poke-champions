package com.pokechampions.backend.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.LimitlessStanding;
import com.pokechampions.backend.entity.LimitlessTournament;
import com.pokechampions.backend.limitless.LimitlessClient;
import com.pokechampions.backend.repository.LimitlessStandingRepository;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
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
    private final ObjectMapper objectMapper = new ObjectMapper();

    private final int requestDelayMs;
    private final int pageSize;
    private final int maxPages;
    private final String activeVgcFormat;

    public LimitlessTournamentSyncService(
            LimitlessClient limitlessClient,
            LimitlessTournamentRepository tournamentRepository,
            LimitlessStandingRepository standingRepository,
            DecklistCanonicalizationService decklistCanonicalization,
            @Value("${limitless.request-delay-ms:400}") int requestDelayMs,
            @Value("${limitless.page-size:50}") int pageSize,
            @Value("${limitless.max-pages:30}") int maxPages,
            @Value("${limitless.active-vgc-format:M-D}") String activeVgcFormat) {
        this.limitlessClient = limitlessClient;
        this.tournamentRepository = tournamentRepository;
        this.standingRepository = standingRepository;
        this.decklistCanonicalization = decklistCanonicalization;
        this.requestDelayMs = requestDelayMs;
        this.pageSize = pageSize;
        this.maxPages = maxPages;
        this.activeVgcFormat = activeVgcFormat;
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
        int pagesFetched = 0;
        int tournamentsTouched = 0;
        int standingsRows = 0;
        int skipped = 0;
        int errors = 0;

        log.info("Limitless 開始同步: game={} format={} forceResync={}", game, format, forceResync);

        for (int page = 1; page <= maxPages; page++) {
            sleep();
            List<Map<String, Object>> batch;
            try {
                batch = limitlessClient.listTournaments(game, format, pageSize, page);
            } catch (Exception e) {
                log.warn("Limitless 列表 page {} 失敗: {}", page, e.getMessage());
                errors++;
                break;
            }
            pagesFetched++;
            if (batch.isEmpty()) {
                log.info("Limitless 列表 page {} 無資料，結束分頁", page);
                break;
            }

            for (Map<String, Object> row : batch) {
                String tid = stringVal(row.get("id"));
                if (tid == null || tid.isBlank()) {
                    continue;
                }
                // 增量同步：已有 syncedStandingsAt 的舊賽事跳過（除非強制重算）
                if (!forceResync) {
                    Optional<LimitlessTournament> existing = tournamentRepository.findByTournamentId(tid);
                    if (existing.isPresent() && existing.get().getSyncedStandingsAt() != null) {
                        skipped++;
                        continue;
                    }
                }
                try {
                    int n = syncOneTournament(game, format, row);
                    tournamentsTouched++;
                    standingsRows += n;
                } catch (Exception e) {
                    log.warn("同步賽事 {} 失敗: {}", tid, e.getMessage());
                    errors++;
                }
            }

            if (batch.size() < pageSize) {
                break;
            }
        }

        log.info("Limitless 同步完成: game={} format={} pages={} new={} skipped={} standingsRows={} errors={}",
                game, format, pagesFetched, tournamentsTouched, skipped, standingsRows, errors);
        return new SyncReport(game, format, pagesFetched, tournamentsTouched, skipped, standingsRows, errors);
    }

    private int syncOneTournament(String game, String format, Map<String, Object> listRow) throws JsonProcessingException {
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
            applyDetails(t, details);
        }

        tournamentRepository.save(t);

        if (!Boolean.TRUE.equals(t.getDecklists())) {
            return 0;
        }

        sleep();
        List<Map<String, Object>> standings = limitlessClient.getStandings(tid);
        int n = 0;
        Instant now = Instant.now();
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
        }

        t.setSyncedStandingsAt(now);
        tournamentRepository.save(t);
        return n;
    }

    private void applyListRow(LimitlessTournament t, Map<String, Object> row) {
        t.setName(Optional.ofNullable(stringVal(row.get("name"))).orElse(""));
        t.setPlayers(intVal(row.get("players")));
        t.setOrganizerId(intVal(row.get("organizerId")));
        t.setTournamentDate(parseInstant(row.get("date")));
    }

    private void applyDetails(LimitlessTournament t, Map<String, Object> details) {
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
        if (details.containsKey("format")) {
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
            int errors
    ) {}
}
