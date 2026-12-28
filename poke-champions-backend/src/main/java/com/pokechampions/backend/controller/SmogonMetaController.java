package com.pokechampions.backend.controller;

import com.pokechampions.backend.smogon.SmogonMoveUsageService;
import com.pokechampions.backend.smogon.SmogonSpreads;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/meta/smogon")
@Tag(name = "Smogon 統計", description = "Smogon 每月公開統計（Pokémon Showdown 的 Champions 格式）彙整的招式使用率與單打性格、配點。")
public class SmogonMetaController {

    private final SmogonMoveUsageService service;

    public SmogonMetaController(SmogonMoveUsageService service) {
        this.service = service;
    }

    @GetMapping("/singles/{speciesId}/spreads")
    @Operation(summary = "Champions 單打常見性格與配點", description = "以本站 apiName 查詢，性格與配點各自統計，採用率為該寶可夢的加權百分比。")
    public ResponseEntity<Map<String, Object>> singlesSpreads(@PathVariable String speciesId) {
        try {
            var snapshot = service.get("single");
            var summary = snapshot.singlesSpreads().getOrDefault(speciesId, SmogonSpreads.Summary.EMPTY);
            Map<String, Object> body = Map.of(
                    "source", "smogon", "sourceUrl", snapshot.sourceUrl(),
                    "battleMode", snapshot.battleMode(), "speciesId", speciesId,
                    "month", snapshot.month(), "formatId", snapshot.formatId(), "rating", snapshot.rating(),
                    "spreads", summary.spreads(), "natures", summary.natures());
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                    .body(body);
        } catch (java.io.IOException e) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("source", "smogon", "battleMode", "single", "message", "Smogon 單打統計暫時無法取得"));
        }
    }

    @GetMapping("/moves")
    @Operation(summary = "全環境招式使用率",
            description = "battleMode=single|double。rate = 攜帶該招式的寶可夢加權數 / 全部寶可夢加權數（評分門檻預設 1630）。資料每月更新。")
    public ResponseEntity<Map<String, Object>> moves(
            @Parameter(description = "single 或 double")
            @RequestParam(required = false, defaultValue = "double") String battleMode) {
        String mode = battleMode != null && battleMode.toLowerCase().startsWith("single") ? "single" : "double";
        try {
            SmogonMoveUsageService.Snapshot snap = service.get(mode);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("source", "smogon");
            body.put("sourceUrl", snap.sourceUrl());
            body.put("battleMode", snap.battleMode());
            body.put("month", snap.month());
            body.put("formatId", snap.formatId());
            body.put("rating", snap.rating());
            body.put("battles", snap.battles());
            body.put("fetchedAt", snap.fetchedAt().toString());
            List<Map<String, Object>> moves = snap.moves().stream().map(m -> {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("moveName", m.moveId());
                row.put("rate", Math.round(m.rate() * 100000) / 100000.0);
                return row;
            }).toList();
            body.put("moves", moves);
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                    .body(body);
        } catch (Exception e) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("source", "smogon");
            body.put("battleMode", mode);
            body.put("moves", List.of());
            body.put("message", "Smogon 統計暫時無法取得：" + e.getMessage());
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
        }
    }
}
