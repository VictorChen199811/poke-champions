package com.pokechampions.backend.plakoro;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 後台的 PLAKORO 統計。只回傳加總後的數字，不回傳任何玩家的 uid、名稱或房間代碼。
 * 玩家資料在資料庫裡存成 JSON 字串（見 plakoro-battle/src/game/account/userData.js）。
 * 沒登入的玩家資料只在自己的瀏覽器裡，這裡算不到。
 */
@Service
public class PlakoroStatsService {

    /** 和 plakoro-battle/server/room.js 的 ROOM_TTL_MS 一致：超過就算過期 */
    static final long ROOM_TTL_MS = 10 * 60 * 1000L;
    /** 和 plakoro-battle/src/game/rank/ladder.js 的 seasonOf 一致：每月一季，台灣時間 */
    private static final ZoneId SEASON_ZONE = ZoneId.of("Asia/Taipei");

    private final PlakoroDatabaseClient client;
    private final ObjectMapper objectMapper;

    public PlakoroStatsService(PlakoroDatabaseClient client, ObjectMapper objectMapper) {
        this.client = client;
        this.objectMapper = objectMapper;
    }

    public Map<String, Object> stats() throws IOException {
        return summarize(client.read("users"), client.read("rooms"), Instant.now());
    }

    Map<String, Object> summarize(JsonNode users, JsonNode rooms, Instant now) {
        String season = YearMonth.from(now.atZone(SEASON_ZONE)).toString();
        int withDice = 0, withBuilds = 0, withRecords = 0;
        int everStarted = 0, seasonPlayers = 0, wins = 0, losses = 0;
        Map<String, Integer> tiers = new LinkedHashMap<>();
        for (String tier : new String[] {"poke", "great", "ultra", "master", "champion"}) tiers.put(tier, 0);

        for (JsonNode user : users) {
            if (!parse(user.path("dice")).isEmpty()) withDice++;
            if (!parse(user.path("builds")).isEmpty()) withBuilds++;
            if (!parse(user.path("record")).isEmpty()) withRecords++;

            JsonNode rank = parse(user.path("rank"));
            if (!rank.isObject()) continue;
            // 開打前就會存進度，所以有這份資料代表開始過至少一場
            everStarted++;
            int w = rank.path("wins").asInt();
            int l = rank.path("losses").asInt();
            if (!season.equals(rank.path("season").asText()) || w + l == 0) continue;
            seasonPlayers++;
            wins += w;
            losses += l;
            tiers.computeIfPresent(rank.path("tier").asText(), (k, n) -> n + 1);
        }

        Map<String, Integer> roomStatus = new LinkedHashMap<>();
        int activeRooms = 0;
        for (JsonNode room : rooms) {
            long updatedAt = room.path("updatedAt").asLong(room.path("createdAt").asLong());
            if (now.toEpochMilli() - updatedAt >= ROOM_TTL_MS) continue;
            activeRooms++;
            roomStatus.merge(parse(room.path("pub")).path("status").asText("unknown"), 1, Integer::sum);
        }

        Map<String, Object> players = new LinkedHashMap<>();
        players.put("total", users.size());
        players.put("withDice", withDice);
        players.put("withBuilds", withBuilds);
        players.put("withRecords", withRecords);

        Map<String, Object> ladder = new LinkedHashMap<>();
        ladder.put("season", season);
        ladder.put("everStarted", everStarted);
        ladder.put("seasonPlayers", seasonPlayers);
        ladder.put("seasonMatches", wins + losses);
        ladder.put("seasonWins", wins);
        ladder.put("tiers", tiers);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("generatedAt", now.toString());
        out.put("players", players);
        out.put("ladder", ladder);
        out.put("rooms", Map.of("active", activeRooms, "byStatus", roomStatus));
        return out;
    }

    /** 解開存成字串的 JSON；沒有資料或內容壞掉時當作沒有（玩家可以自己寫入，不能假設格式正確） */
    private JsonNode parse(JsonNode text) {
        if (!text.isTextual()) return objectMapper.missingNode();
        try {
            JsonNode node = objectMapper.readTree(text.asText());
            return node == null ? objectMapper.missingNode() : node;
        } catch (JsonProcessingException e) {
            return objectMapper.missingNode();
        }
    }
}
