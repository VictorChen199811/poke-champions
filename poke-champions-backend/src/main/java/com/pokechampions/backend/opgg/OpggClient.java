package com.pokechampions.backend.opgg;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;

/**
 * 低頻抓取 OP.GG 公開 SSR 頁面。不呼叫私人 Server Action。
 */
@Component
public class OpggClient {

    private static final Logger log = LoggerFactory.getLogger(OpggClient.class);

    private final RestClient restClient;
    private final String userAgent;
    private final Duration timeout;

    public OpggClient(
            @Value("${opgg.base-url:https://op.gg}") String baseUrl,
            @Value("${opgg.user-agent:PokeChampions/1.0 (+https://poke-champions.web.app; ranked-meta poc)}") String userAgent,
            @Value("${opgg.timeout-ms:20000}") int timeoutMs
    ) {
        this.userAgent = userAgent;
        this.timeout = Duration.ofMillis(Math.max(timeoutMs, 3000));
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(this.timeout)
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(this.timeout);
        this.restClient = RestClient.builder()
                .baseUrl(trimSlash(baseUrl))
                .requestFactory(factory)
                .build();
    }

    public String fetchTierHtml(OpggBattleMode mode) {
        OpggBattleMode battleMode = mode == null ? OpggBattleMode.DOUBLE : mode;
        log.info("抓取 OP.GG tier SSR, mode={}", battleMode.apiValue());
        return restClient.get()
                .uri("/pokemon-champions/tier")
                .header("User-Agent", userAgent)
                .header("Accept", "text/html,application/xhtml+xml")
                .header("Cookie", "_opbt=" + battleMode.cookieValue())
                .retrieve()
                .body(String.class);
    }

    public String fetchLeaderboardHtml(OpggBattleMode mode) {
        OpggBattleMode battleMode = mode == null ? OpggBattleMode.DOUBLE : mode;
        log.info("抓取 OP.GG leaderboard SSR, mode={}", battleMode.apiValue());
        return restClient.get()
                .uri(uri -> uri.path("/pokemon-champions/leaderboards")
                        .queryParam("format", battleMode.apiValue())
                        .build())
                .header("User-Agent", userAgent)
                .header("Accept", "text/html,application/xhtml+xml")
                .retrieve()
                .body(String.class);
    }

    public String fetchPokedexHtml(String sourceKey) {
        String slug = OpggSpeciesNormalizer.normalizeToken(sourceKey);
        if (slug.isBlank()) {
            throw new IllegalArgumentException("缺少 OP.GG pokedex slug");
        }
        log.info("抓取 OP.GG pokedex SSR, slug={}", slug);
        return restClient.get()
                .uri("/pokemon-champions/pokedex/{slug}", slug)
                .header("User-Agent", userAgent)
                .header("Accept", "text/html,application/xhtml+xml")
                .retrieve()
                .body(String.class);
    }

    private static String trimSlash(String baseUrl) {
        if (baseUrl == null || baseUrl.isBlank()) {
            return "https://op.gg";
        }
        return baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
    }
}
