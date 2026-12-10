package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.AdminTokenService;
import com.pokechampions.backend.plakoro.PlakoroStatsService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/admin/plakoro")
@Tag(name = "Admin PLAKORO", description = "後台管理 API：PLAKORO 子站")
public class PlakoroAdminController {

    private static final Logger log = LoggerFactory.getLogger(PlakoroAdminController.class);

    private final AdminTokenService tokenService;
    private final PlakoroStatsService statsService;

    public PlakoroAdminController(AdminTokenService tokenService, PlakoroStatsService statsService) {
        this.tokenService = tokenService;
        this.statsService = statsService;
    }

    @GetMapping("/stats")
    @Operation(summary = "PLAKORO 玩家、天梯與對戰房間統計（只有加總數字）")
    public ResponseEntity<?> stats(@RequestHeader(value = "Authorization", required = false) String auth) {
        if (!tokenService.isConfigured()) {
            return ResponseEntity.status(503).body(Map.of("error", "Admin not configured"));
        }
        if (!tokenService.verifyAuthorizationHeader(auth)) {
            return ResponseEntity.status(401).body(Map.of("error", "Invalid or expired token"));
        }
        try {
            return ResponseEntity.ok(statsService.stats());
        } catch (Exception e) {
            log.warn("PLAKORO stats unavailable", e);
            return ResponseEntity.status(502).body(Map.of("error", "PLAKORO database unavailable"));
        }
    }
}
