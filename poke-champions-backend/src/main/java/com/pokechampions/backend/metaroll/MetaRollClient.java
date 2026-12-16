package com.pokechampions.backend.metaroll;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.io.IOException;

/**
 * MetaRoll（metaroll.app）公開 API：遊戲內排位 Battle Data 的雙打使用率，每小時擷取。
 * 使用規則：https://metaroll.app/api/v1/docs#using（免費、可商用、無金鑰；需標示 MetaRoll 並連結 metaroll.app、
 * 遵守 Cache-Control，要全量時抓一次 all.json；不可暗示官方或合作關係）。
 */
@Component
public class MetaRollClient {

    private final RestClient restClient;
    private final ObjectMapper objectMapper;

    public MetaRollClient(
            ObjectMapper objectMapper,
            @Value("${metaroll.base-url:https://metaroll.app}") String baseUrl,
            @Value("${metaroll.user-agent:PokeChampions/1.0 (+https://victorpoke-champions.com; ranked-meta)}") String userAgent,
            @Value("${metaroll.timeout-ms:30000}") int timeoutMs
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

    /** GET /api/v1/all.json：本季全部寶可夢（不含每日歷史）。 */
    public JsonNode fetchAll() throws IOException {
        return get("/api/v1/all.json");
    }

    private JsonNode get(String path) throws IOException {
        String body = restClient.get().uri(path).retrieve().body(String.class);
        if (body == null || body.isBlank()) {
            throw new IOException("MetaRoll API 回傳空白: " + path);
        }
        return objectMapper.readTree(body);
    }
}
