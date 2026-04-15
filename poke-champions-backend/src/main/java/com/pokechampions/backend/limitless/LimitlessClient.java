package com.pokechampions.backend.limitless;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Limitless Play 公開 REST API 客戶端（基底路徑 /api）。
 */
@Component
public class LimitlessClient {

    private final RestClient restClient;

    public LimitlessClient(
            @Value("${limitless.base-url:https://play.limitlesstcg.com/api}") String baseUrl) {
        this.restClient = RestClient.builder()
                .baseUrl(baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl)
                .build();
    }

    /**
     * GET /games — 含各 game 的 formats 對照。
     */
    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> getGames() {
        Object body = restClient.get()
                .uri("/games")
                .retrieve()
                .body(Object.class);
        if (body instanceof List<?> list) {
            return (List<Map<String, Object>>) list;
        }
        return Collections.emptyList();
    }

    /**
     * GET /tournaments
     */
    public List<Map<String, Object>> listTournaments(String game, String format, int limit, int page) {
        String path = UriComponentsBuilder.fromPath("/tournaments")
                .queryParam("game", game)
                .queryParam("format", format)
                .queryParam("limit", limit)
                .queryParam("page", page)
                .encode()
                .build()
                .toUriString();
        return getTournamentList(path);
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> getTournamentList(String uriPathWithQuery) {
        Object body = restClient.get()
                .uri(uriPathWithQuery)
                .retrieve()
                .body(Object.class);
        if (body instanceof List<?> list) {
            return (List<Map<String, Object>>) list;
        }
        return Collections.emptyList();
    }

    /**
     * GET /tournaments/{id}/details
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> getTournamentDetails(String tournamentId) {
        Object body = restClient.get()
                .uri("/tournaments/{id}/details", tournamentId)
                .retrieve()
                .body(Object.class);
        if (body instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        return Collections.emptyMap();
    }

    /**
     * GET /tournaments/{id}/standings
     */
    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> getStandings(String tournamentId) {
        Object body = restClient.get()
                .uri("/tournaments/{id}/standings", tournamentId)
                .retrieve()
                .body(Object.class);
        if (body instanceof List<?> list) {
            return (List<Map<String, Object>>) list;
        }
        return Collections.emptyList();
    }
}
