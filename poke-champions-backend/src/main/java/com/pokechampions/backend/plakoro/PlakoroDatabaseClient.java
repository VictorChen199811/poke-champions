package com.pokechampions.backend.plakoro;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.auth.oauth2.GoogleCredentials;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * 讀取 PLAKORO 子站的 Firebase Realtime Database（REST API，只讀不寫）。
 * 憑證和 FirebaseConfig 相同：有 FIREBASE_SERVICE_ACCOUNT_JSON 就用它，否則用執行環境的預設憑證。
 */
@Component
public class PlakoroDatabaseClient {

    private static final List<String> SCOPES = List.of(
            "https://www.googleapis.com/auth/firebase.database",
            "https://www.googleapis.com/auth/userinfo.email");

    private final RestClient restClient;
    private final ObjectMapper objectMapper;
    private GoogleCredentials credentials;

    public PlakoroDatabaseClient(
            ObjectMapper objectMapper,
            @Value("${plakoro.database-url:https://poke-champions-default-rtdb.asia-southeast1.firebasedatabase.app}") String databaseUrl,
            @Value("${plakoro.timeout-ms:10000}") int timeoutMs) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(timeoutMs);
        factory.setReadTimeout(timeoutMs);
        this.restClient = RestClient.builder().baseUrl(databaseUrl).requestFactory(factory).build();
        this.objectMapper = objectMapper;
    }

    /** 讀 plakoro/ 底下的一個節點；沒有資料時回傳 NullNode */
    public JsonNode read(String node) throws IOException {
        String token = accessToken();
        String body = restClient.get()
                .uri("/plakoro/{node}.json", node)
                .headers(h -> h.setBearerAuth(token))
                .retrieve()
                .body(String.class);
        return objectMapper.readTree(body == null || body.isBlank() ? "null" : body);
    }

    private synchronized String accessToken() throws IOException {
        if (credentials == null) {
            String json = System.getenv("FIREBASE_SERVICE_ACCOUNT_JSON");
            GoogleCredentials base = json != null && !json.isBlank()
                    ? GoogleCredentials.fromStream(new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)))
                    : GoogleCredentials.getApplicationDefault();
            credentials = base.createScoped(SCOPES);
        }
        credentials.refreshIfExpired();
        return credentials.getAccessToken().getTokenValue();
    }
}
