package com.pokechampions.backend.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.service.TeamLibraryService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

@RestController
@RequestMapping("/api/team-library")
public class TeamLibraryController {
    private final TeamLibraryService service;
    private final ObjectMapper json;

    public TeamLibraryController(TeamLibraryService service, ObjectMapper json) {
        this.service = service;
        this.json = json;
    }

    @ModelAttribute
    void requireLogin(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        String uid = (String) request.getAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID);
        if (uid == null || uid.isBlank()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    @GetMapping
    public ResponseEntity<Map<String, Object>> read(
            @RequestAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID) String owner,
            @RequestParam(defaultValue = "-1") long known) {
        var snapshot = service.read(owner, known);
        return snapshot == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(Map.of(
                "revision", snapshot.revision(), "book", json.convertValue(snapshot.book(), Map.class)));
    }

    @PutMapping
    public Map<String, Long> save(@RequestAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID) String owner,
                                  @RequestBody Map<String, Object> input) {
        return Map.of("revision", service.save(owner, json.valueToTree(input)));
    }
}
