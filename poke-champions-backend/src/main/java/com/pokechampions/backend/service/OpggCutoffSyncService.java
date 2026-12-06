package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.OpggRankedCutoff;
import com.pokechampions.backend.opgg.OpggBattleMode;
import com.pokechampions.backend.opgg.OpggClient;
import com.pokechampions.backend.opgg.OpggLeaderboardCutoffs;
import com.pokechampions.backend.opgg.OpggSsrFlightParser;
import com.pokechampions.backend.repository.OpggRankedCutoffRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 同步 OP.GG 最強訓練家頁的單打／雙打分數線（每模式 1 次請求）。
 * 跟 OP.GG 排名同步一起執行，同樣受 opgg.sync-enabled 控制；失敗時保留舊資料。
 */
@Service
public class OpggCutoffSyncService {

    private static final Logger log = LoggerFactory.getLogger(OpggCutoffSyncService.class);

    private final OpggClient client;
    private final OpggSsrFlightParser parser;
    private final OpggRankedCutoffRepository repository;
    private final long requestDelayMs;

    public OpggCutoffSyncService(
            OpggClient client,
            ObjectMapper objectMapper,
            OpggRankedCutoffRepository repository,
            @Value("${opgg.request-delay-ms:1500}") long requestDelayMs
    ) {
        this.client = client;
        this.parser = new OpggSsrFlightParser(objectMapper);
        this.repository = repository;
        this.requestDelayMs = Math.max(requestDelayMs, 0);
    }

    /** 逐模式同步；單一模式失敗不影響另一個，回傳每個模式的結果。 */
    public synchronized List<Map<String, Object>> syncBothModes() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (OpggBattleMode mode : OpggBattleMode.values()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("battleMode", mode.apiValue());
            try {
                if (requestDelayMs > 0) {
                    Thread.sleep(requestDelayMs);
                }
                String html = client.fetchLeaderboardHtml(mode);
                OpggLeaderboardCutoffs cutoffs = parser.parseLeaderboardCutoffs(html, mode);
                OpggRankedCutoff saved = save(cutoffs);
                row.put("ok", true);
                row.putAll(toBody(saved));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                row.put("ok", false);
                row.put("message", "interrupted");
                out.add(row);
                break;
            } catch (Exception e) {
                log.warn("OP.GG 分數線同步失敗 mode={}，保留既有資料: {}", mode.apiValue(), e.getMessage());
                row.put("ok", false);
                row.put("message", e.getMessage());
            }
            out.add(row);
        }
        return out;
    }

    public Optional<OpggRankedCutoff> latest(OpggBattleMode mode) {
        return repository.findFirstByBattleModeOrderByFetchedAtDesc(mode.apiValue());
    }

    private OpggRankedCutoff save(OpggLeaderboardCutoffs c) {
        OpggRankedCutoff row = repository.findByBattleModeAndSeason(c.battleMode().apiValue(), c.season())
                .orElseGet(OpggRankedCutoff::new);
        row.setBattleMode(c.battleMode().apiValue());
        row.setSeason(c.season());
        row.setTopScore(c.topScore());
        row.setTop300Score(c.top300Score());
        row.setTop1000Score(c.top1000Score());
        row.setRankedCount(c.rankedCount());
        row.setSourceUpdatedAt(c.sourceUpdatedAt());
        row.setFetchedAt(Instant.now());
        return repository.save(row);
    }

    public static Map<String, Object> toBody(OpggRankedCutoff c) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("battleMode", c.getBattleMode());
        m.put("season", c.getSeason());
        m.put("topScore", c.getTopScore());
        m.put("top300Score", c.getTop300Score());
        m.put("top1000Score", c.getTop1000Score());
        m.put("rankedCount", c.getRankedCount());
        m.put("sourceUpdatedAt", c.getSourceUpdatedAt());
        m.put("fetchedAt", c.getFetchedAt());
        return m;
    }
}
