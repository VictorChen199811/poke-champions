package com.pokechampions.backend.controller;

import com.pokechampions.backend.service.MetaRollSyncService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/meta/metaroll")
@Tag(name = "MetaRoll", description = "MetaRoll 雙打排位：性格、能力點配置、對戰相性（來源 metaroll.app，需標示出處）。")
public class MetaRollController {

    private final MetaRollSyncService service;

    public MetaRollController(MetaRollSyncService service) {
        this.service = service;
    }

    @GetMapping("/species/{speciesId}")
    @Operation(summary = "單一寶可夢的雙打性格／能力點／對戰相性（目前賽季）",
            description = "speciesId 用本站 apiName（Mega 形態會退回原形）。沒有資料時回傳 message。"
                    + "matchups.beats/losesTo 的 games 是贏／輸的場數；beatsWith 是自己擊倒對手用的招式，beatenBy 是對手擊倒自己用的招式，百分比是佔勝／敗場的比例，不是勝率。")
    public ResponseEntity<Map<String, Object>> species(@PathVariable String speciesId) {
        Map<String, Object> body = service.speciesBody(speciesId).orElseGet(() -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("speciesId", speciesId);
            m.put("source", MetaRollSyncService.SOURCE);
            m.put("message", "沒有 MetaRoll 資料");
            return m;
        });
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(10)).cachePublic())
                .body(body);
    }
}
