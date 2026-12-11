package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.AdminTokenService;
import com.fasterxml.jackson.databind.JsonNode;
import com.pokechampions.backend.plakoro.PlakoroChipService;
import com.pokechampions.backend.plakoro.PlakoroStatsService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/admin/plakoro")
@Tag(name = "Admin PLAKORO", description = "後台管理 API：PLAKORO 子站")
public class PlakoroAdminController {

    private static final Logger log = LoggerFactory.getLogger(PlakoroAdminController.class);

    private final AdminTokenService tokenService;
    private final PlakoroStatsService statsService;
    private final PlakoroChipService chipService;

    public PlakoroAdminController(AdminTokenService tokenService, PlakoroStatsService statsService,
                                  PlakoroChipService chipService) {
        this.tokenService = tokenService;
        this.statsService = statsService;
        this.chipService = chipService;
    }

    private ResponseEntity<?> denied(String auth) {
        if (!tokenService.isConfigured()) {
            return ResponseEntity.status(503).body(Map.of("error", "Admin not configured"));
        }
        if (!tokenService.verifyAuthorizationHeader(auth)) {
            return ResponseEntity.status(401).body(Map.of("error", "Invalid or expired token"));
        }
        return null;
    }

    @GetMapping("/chips")
    @Operation(summary = "晶片構成（資料庫）；還沒有資料時 empty=true，後台改用網站打包的版本當草稿")
    public ResponseEntity<?> chips(@RequestHeader(value = "Authorization", required = false) String auth) {
        ResponseEntity<?> d = denied(auth);
        if (d != null) return d;
        return chipService.document()
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.ok(Map.of("empty", true)));
    }

    @PutMapping("/chips")
    @Operation(summary = "存入晶片構成（整份資料，只新增或更新，不刪除）")
    public ResponseEntity<?> saveChips(@RequestHeader(value = "Authorization", required = false) String auth,
                                       @RequestParam(value = "expectedUpdatedAt", required = false) String expectedUpdatedAt,
                                       @RequestBody JsonNode body) {
        ResponseEntity<?> d = denied(auth);
        if (d != null) return d;
        try {
            Instant expected = expectedUpdatedAt == null || expectedUpdatedAt.isBlank() ? null : Instant.parse(expectedUpdatedAt);
            PlakoroChipService.SaveResult r = chipService.save(body, expected);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("added", r.added());
            out.put("updated", r.updated());
            out.put("unchanged", r.unchanged());
            out.put("updatedAt", chipService.lastUpdated().map(Instant::toString).orElse(null));
            return ResponseEntity.ok(out);
        } catch (PlakoroChipService.ConflictException e) {
            return ResponseEntity.status(409).body(Map.of("error", e.getMessage()));
        } catch (IllegalArgumentException | java.time.format.DateTimeParseException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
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
