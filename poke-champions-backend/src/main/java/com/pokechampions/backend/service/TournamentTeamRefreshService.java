package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.LimitlessTournament;
import com.pokechampions.backend.limitless.LimitlessClient;
import com.pokechampions.backend.repository.LimitlessTournamentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 重新向 Limitless 抓 standings，修正已匯入「隊伍探索」的賽事隊伍。
 *
 * <p>匯入當時道具表或圖鑑缺資料的隊伍，存下來的 decklist 也已經遺失道具原名，
 * 所以不能用資料庫裡的 standings 重建，必須回到來源重抓。
 */
@Service
public class TournamentTeamRefreshService {

    private static final Logger log = LoggerFactory.getLogger(TournamentTeamRefreshService.class);

    private final LimitlessClient limitlessClient;
    private final LimitlessTournamentRepository tournamentRepository;
    private final DecklistCanonicalizationService decklistCanonicalization;
    private final TournamentTeamImportService teamImportService;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final int requestDelayMs;

    public TournamentTeamRefreshService(
            LimitlessClient limitlessClient,
            LimitlessTournamentRepository tournamentRepository,
            DecklistCanonicalizationService decklistCanonicalization,
            TournamentTeamImportService teamImportService,
            @Value("${limitless.request-delay-ms:400}") int requestDelayMs) {
        this.limitlessClient = limitlessClient;
        this.tournamentRepository = tournamentRepository;
        this.decklistCanonicalization = decklistCanonicalization;
        this.teamImportService = teamImportService;
        this.requestDelayMs = requestDelayMs;
    }

    /**
     * @param format         賽制，如 M-D
     * @param page           第幾頁（從 0 開始，依賽事日期由新到舊），分頁是為了避免單次請求逾時
     * @param maxTournaments 每頁幾場賽事
     * @param dryRun         true 時只統計、不寫入
     */
    public RefreshReport refresh(String format, int page, int maxTournaments, boolean dryRun) {
        decklistCanonicalization.reloadAliasMaps();
        Page<LimitlessTournament> tournaments = tournamentRepository.findByFormatIgnoreCaseOrderByTournamentDateDesc(
                format, PageRequest.of(page, maxTournaments, Sort.by(Sort.Direction.DESC, "id")));
        TournamentTeamImportService.RefreshCounts total = new TournamentTeamImportService.RefreshCounts();
        int scanned = 0;
        int errors = 0;
        for (LimitlessTournament t : tournaments.getContent()) {
            if (!Boolean.TRUE.equals(t.getDecklists())) {
                continue;
            }
            scanned++;
            try {
                sleep();
                total.add(teamImportService.refreshImportedTeams(
                        TournamentTeamImportService.TournamentInfo.of(t), fetchEntries(t.getTournamentId()), dryRun));
            } catch (Exception e) {
                errors++;
                log.warn("修正賽事 {} 隊伍失敗: {}", t.getTournamentId(), e.getMessage());
            }
        }
        RefreshReport report = new RefreshReport(format, dryRun, page, tournaments.getTotalPages(), scanned,
                total.teamsChecked, total.teamsUpdated, total.teamsWithItemsAdded, total.teamsWithMembersAdded,
                total.teamsKept, errors);
        log.info("賽事隊伍修正完成: {}", report);
        return report;
    }

    private List<TournamentTeamImportService.Entry> fetchEntries(String tournamentId) throws Exception {
        List<TournamentTeamImportService.Entry> entries = new ArrayList<>();
        for (Map<String, Object> st : limitlessClient.getStandings(tournamentId)) {
            Object player = st.get("player");
            Object deck = decklistCanonicalization.normalizeDecklist(st.get("decklist"));
            if (player == null || deck == null) {
                continue;
            }
            // 名次與戰績只用於標題與說明，修正時不會更新
            entries.add(new TournamentTeamImportService.Entry(String.valueOf(player), null, null, null, null,
                    objectMapper.writeValueAsString(deck)));
        }
        return entries;
    }

    private void sleep() throws InterruptedException {
        if (requestDelayMs > 0) {
            Thread.sleep(requestDelayMs);
        }
    }

    /**
     * @param teamsUpdated          內容有變動的隊伍（dryRun 時為「會變動」）
     * @param teamsWithItemsAdded   其中補回道具的隊伍
     * @param teamsWithMembersAdded 其中補回缺漏成員的隊伍
     * @param teamsKept             重建後資料反而變少，因此保留原資料的隊伍
     */
    public record RefreshReport(String format, boolean dryRun, int page, int totalPages, int tournamentsScanned,
                                int teamsChecked, int teamsUpdated, int teamsWithItemsAdded,
                                int teamsWithMembersAdded, int teamsKept, int errors) {}
}
