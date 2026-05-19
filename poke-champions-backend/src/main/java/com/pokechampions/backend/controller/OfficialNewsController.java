package com.pokechampions.backend.controller;

import com.pokechampions.backend.entity.OfficialNewsItem;
import com.pokechampions.backend.service.OfficialNewsSyncService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/news/official")
@Tag(name = "官方消息", description = "同步與查詢 Pokémon Champions 官方最新消息")
public class OfficialNewsController {

    private final OfficialNewsSyncService officialNewsSyncService;

    public OfficialNewsController(OfficialNewsSyncService officialNewsSyncService) {
        this.officialNewsSyncService = officialNewsSyncService;
    }

    @GetMapping
    @Operation(summary = "查詢官方消息列表", description = "可指定 locale 與筆數上限。")
    public ResponseEntity<Map<String, Object>> list(
            @RequestParam(required = false) String locale,
            @RequestParam(required = false, defaultValue = "30") int size
    ) {
        List<OfficialNewsItem> rows = officialNewsSyncService.list(locale, size);
        List<Map<String, Object>> items = rows.stream().map(this::toMap).toList();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("locale", locale);
        out.put("size", items.size());
        out.put("items", items);
        return ResponseEntity.ok(out);
    }

    @PostMapping("/sync")
    @Operation(summary = "手動同步官方消息", description = "locale 空值時同步 tc/en/ja 三語。")
    public ResponseEntity<Map<String, Object>> sync(
            @RequestParam(required = false) String locale
    ) throws Exception {
        OfficialNewsSyncService.SyncResult result;
        if (locale == null || locale.isBlank()) {
            result = officialNewsSyncService.syncAll();
        } else {
            result = officialNewsSyncService.syncLocale(locale.trim());
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("locale", locale == null || locale.isBlank() ? "all" : locale);
        out.put("created", result.created());
        out.put("updated", result.updated());
        out.put("skipped", result.skipped());
        out.put("failedLocales", result.failedLocales());
        return ResponseEntity.ok(out);
    }

    private Map<String, Object> toMap(OfficialNewsItem item) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", item.getId());
        row.put("source", item.getSource());
        row.put("locale", item.getLocale());
        row.put("title", item.getTitle());
        row.put("summary", item.getSummary());
        row.put("sourceUrl", normalizeSourceUrl(item.getSourceUrl()));
        row.put("category", item.getCategory());
        row.put("publishedAt", item.getPublishedAt());
        row.put("publishedAtText", item.getPublishedAtText());
        row.put("fetchedAt", item.getFetchedAt());
        return row;
    }

    private String normalizeSourceUrl(String sourceUrl) {
        if (sourceUrl == null || sourceUrl.isBlank()) {
            return sourceUrl;
        }
        return sourceUrl.replaceFirst(
                "^https://www\\.pokemonchampions\\.jp/([a-z\\-]+)/news/page/(.+)$",
                "https://champions-news.pokemon-home.com/$1/page/$2"
        );
    }
}
