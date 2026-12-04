package com.pokechampions.backend.battledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;

/**
 * Pokémon Champions Battle Data（championsbattledata.com）公開 API。
 * 使用規則：https://championsbattledata.com/api-rules/（允許商業使用，需標示出處，不得做成永久鏡像或轉售）。
 */
@Component
public class BattleDataClient {

    private final RestClient restClient;
    private final ObjectMapper objectMapper;

    public BattleDataClient(
            ObjectMapper objectMapper,
            @Value("${battle-data.base-url:https://championsbattledata.com}") String baseUrl,
            @Value("${battle-data.user-agent:PokeChampions/1.0 (+https://poke-champions.web.app; ranked-meta)}") String userAgent,
            @Value("${battle-data.timeout-ms:20000}") int timeoutMs
    ) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(timeoutMs);
        factory.setReadTimeout(timeoutMs);
        this.restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(factory)
                .defaultHeader("User-Agent", userAgent)
                .defaultHeader("Accept", "application/json")
                .build();
        this.objectMapper = objectMapper;
    }

    /** GET /api/rankings?format=Doubles|Singles[&season=M8] */
    public JsonNode fetchRankings(BattleDataFormat format, String season) throws IOException {
        UriComponentsBuilder uri = UriComponentsBuilder.fromPath("/api/rankings")
                .queryParam("format", format.apiValue());
        if (season != null && !season.isBlank()) {
            uri.queryParam("season", season);
        }
        return get(uri.toUriString());
    }

    /** GET /api/battle/{format}/{slug} */
    public JsonNode fetchBattle(BattleDataFormat format, String slug) throws IOException {
        return get(UriComponentsBuilder.fromPath("/api/battle/{format}/{slug}")
                .buildAndExpand(format.apiValue(), slug)
                .toUriString());
    }

    private JsonNode get(String path) throws IOException {
        String body = restClient.get().uri(path).retrieve().body(String.class);
        if (body == null || body.isBlank()) {
            throw new IOException("Battle Data API 回傳空白: " + path);
        }
        return objectMapper.readTree(body);
    }
}
