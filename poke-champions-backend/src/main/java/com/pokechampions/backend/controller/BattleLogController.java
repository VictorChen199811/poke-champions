package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.service.BattleLogService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/battles")
public class BattleLogController {
    private final BattleLogService battles;

    public BattleLogController(BattleLogService battles) {
        this.battles = battles;
    }

    @ModelAttribute
    void requireLogin(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        String uid = (String) request.getAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID);
        if (uid == null || uid.isBlank()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    @GetMapping
    public BattleLogService.Page changes(@RequestAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID) String owner,
                                        @RequestParam(defaultValue = "0") long after) {
        return battles.changes(owner, after);
    }

    @PutMapping
    public Map<String, Object> save(@RequestAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID) String owner,
                                    @RequestBody Map<String, Object> battle) {
        return battles.save(owner, battle);
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@RequestAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID) String owner, @RequestParam String id, @RequestParam long revision) {
        battles.delete(owner, id, revision);
    }

    public record ImportRequest(List<Map<String, Object>> records, boolean restoreDeleted) {}

    @PostMapping("/import")
    public Map<String, Integer> merge(@RequestAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID) String owner, @RequestBody ImportRequest input) {
        return Map.of("added", battles.merge(owner, input.records(), input.restoreDeleted()));
    }
}
