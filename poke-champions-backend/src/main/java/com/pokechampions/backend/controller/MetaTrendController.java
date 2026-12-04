package com.pokechampions.backend.controller;

import com.pokechampions.backend.entity.MetaTrendDigest;
import com.pokechampions.backend.service.MetaTrendService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/meta/trends")
@Tag(name = "Meta 趨勢", description = "熱門物種、常見弱點/招式與速度區間的週期趨勢")
public class MetaTrendController {

    private static final Logger log = LoggerFactory.getLogger(MetaTrendController.class);

    private final MetaTrendService metaTrendService;

    public MetaTrendController(MetaTrendService metaTrendService) {
        this.metaTrendService = metaTrendService;
    }

    @GetMapping
    @Operation(summary = "取得最新趨勢", description = "若尚無資料可加 autoCompute=true 立即計算一次。")
    public ResponseEntity<?> latest(
            @RequestParam(required = false) String format,
            @RequestParam(required = false, defaultValue = "false") boolean autoCompute
    ) {
        return metaTrendService.latest(format)
                .<ResponseEntity<?>>map(digest -> {
                    if (autoCompute && metaTrendService.isSpeciesHistoryMissing(digest)) {
                        digest = recomputeOrKeep(format, digest);
                    }
                    return ResponseEntity.ok(metaTrendService.toResponse(digest));
                })
                .orElseGet(() -> {
                    if (!autoCompute) {
                        return emptyDigestResponse(format);
                    }
                    try {
                        MetaTrendDigest digest = metaTrendService.recompute(format);
                        return ResponseEntity.ok(metaTrendService.toResponse(digest));
                    } catch (RuntimeException e) {
                        log.warn("Meta 趨勢重算失敗: format={}", format, e);
                        return emptyDigestResponse(format);
                    }
                });
    }

    private MetaTrendDigest recomputeOrKeep(String format, MetaTrendDigest current) {
        try {
            return metaTrendService.recompute(format);
        } catch (RuntimeException e) {
            log.warn("Meta 趨勢重算失敗，改回傳既有摘要: format={}", format, e);
            return current;
        }
    }

    private static ResponseEntity<Map<String, Object>> emptyDigestResponse(String format) {
        return ResponseEntity.ok(Map.of(
                "format", format,
                "message", "尚無趨勢資料，請先執行 refresh"
        ));
    }

    @PostMapping("/refresh")
    @Operation(summary = "重算趨勢資料", description = "手動重算最新一期趨勢摘要。")
    public ResponseEntity<Map<String, Object>> refresh(
            @RequestParam(required = false) String format
    ) {
        MetaTrendDigest digest = metaTrendService.recompute(format);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("format", digest.getFormat());
        out.put("generatedAt", digest.getGeneratedAt());
        out.put("windowDays", digest.getWindowDays());
        out.put("id", digest.getId());
        return ResponseEntity.ok(out);
    }
}
