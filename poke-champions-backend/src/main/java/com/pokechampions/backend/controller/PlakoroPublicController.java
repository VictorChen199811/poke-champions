package com.pokechampions.backend.controller;

import com.pokechampions.backend.plakoro.PlakoroChipService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;

@RestController
@RequestMapping("/api/plakoro")
@Tag(name = "PLAKORO", description = "PLAKORO 子站公開讀取 API")
public class PlakoroPublicController {

    private final PlakoroChipService chipService;

    public PlakoroPublicController(PlakoroChipService chipService) {
        this.chipService = chipService;
    }

    @GetMapping("/chips")
    @Operation(summary = "晶片構成（和 chips.json 同樣的形狀）；資料庫還沒有資料時回 204，PLAKORO 站改用打包的版本")
    public ResponseEntity<?> chips() {
        return chipService.documentAsMap()
                .<ResponseEntity<?>>map(doc -> ResponseEntity.ok()
                        .cacheControl(CacheControl.maxAge(Duration.ofMinutes(1)).cachePublic())
                        .body(doc))
                .orElseGet(() -> ResponseEntity.noContent().build());
    }
}
