package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.service.TeamShareService;
import com.pokechampions.backend.service.TeamTactic;
import com.pokechampions.backend.service.TeamLibraryService;
import java.util.HashSet;
import com.pokechampions.backend.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.List;

@RestController
@RequestMapping("/api/teams")
@Tag(name = "Team Share", description = "隊伍分享 API（需 Google 登入）")
public class TeamShareController {

    private final TeamShareService service;
    private final UserService userService;

    public TeamShareController(TeamShareService service, UserService userService) {
        this.service = service;
        this.userService = userService;
    }

    @PostMapping
    @Operation(summary = "建立分享隊伍（需登入）")
    public ResponseEntity<?> create(@RequestBody Map<String, Object> body,
                                    HttpServletRequest request) {
        AppUser owner = resolveUser(request);
        if (owner == null) return unauthorized();

        String title      = str(body, "title");
        String description = str(body, "description");
        String rentalCode = str(body, "rentalCode");
        Object snapshot   = body.get("teamSnapshot");
        Object previewIds = body.get("previewPokemonIds");
        Boolean isPublic  = body.get("isPublic") instanceof Boolean b ? b : true;
        String battleFmt  = normalizeBattleFormat(body.get("battleFormat"));

        if (title == null || title.isBlank())
            return badRequest("title is required");
        if (snapshot == null)
            return badRequest("teamSnapshot is required");

        SharedTeam team = new SharedTeam();
        team.setRentalCode(rentalCode != null && !rentalCode.isBlank() ? rentalCode.trim() : null);
        team.setTitle(title.trim());
        team.setDescription(description != null ? description.trim() : "");
        team.setTeamSnapshot(toJson(snapshot));
        team.setPreviewPokemonIds(previewIds != null ? toJson(previewIds) : "[]");
        team.setPublic(isPublic);
        team.setBattleFormat(battleFmt);

        SharedTeam saved = service.create(team, owner);
        return ResponseEntity.status(201).body(toPublicMap(saved));
    }

    @GetMapping
    @Operation(summary = "取得公開隊伍列表")
    public ResponseEntity<?> list(
            @RequestParam(defaultValue = "latest") String sort,
            @RequestParam(defaultValue = "all") String format,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "") String pokemon,
            @RequestParam(defaultValue = "") String tactic) {

        return search(sort, format, page, size, q, pokemon, tactic, List.of());
    }

    // Batch references stay out of URLs. Both lookups use the public visibility policy
    // and do not increment the view count of every team in a collection.
    @PostMapping("/selection")
    public ResponseEntity<?> selection(@RequestBody List<String> codes,
            @RequestParam(defaultValue = "latest") String sort,
            @RequestParam(defaultValue = "all") String format,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "") String pokemon,
            @RequestParam(defaultValue = "") String tactic) {
        if (!validCodes(codes, TeamLibraryService.MAX_SAVED)) return badRequest("Invalid selection");
        return search(sort, format, page, size, q, pokemon, tactic, codes);
    }

    @PostMapping("/compare")
    public ResponseEntity<?> compare(@RequestBody List<String> codes) {
        if (!validCodes(codes, TeamLibraryService.MAX_COMPARE)) return badRequest("Invalid selection");
        var rows = service.publicTeams(codes).stream().map(this::toPublicMap).toList();
        return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(rows);
    }

    private boolean validCodes(List<String> codes, int limit) {
        return !codes.isEmpty() && codes.size() <= limit && codes.stream().allMatch(TeamLibraryService::validCode)
                && new HashSet<>(codes).size() == codes.size();
    }

    private ResponseEntity<?> search(String sort, String format, int page, int size, String q,
                                     String pokemon, String tactic, List<String> codes) {
        if (page < 0 || size < 1 || !("all".equals(format) || "singles".equals(format) || "doubles".equals(format))) {
            return ResponseEntity.badRequest().build();
        }
        TeamTactic selected = TeamTactic.fromKey(tactic);
        if (q.length() > 100 || q.indexOf(0) >= 0 || pokemon.length() > 389
                || (!tactic.isEmpty() && selected == null)) return badRequest("Invalid team filter");
        List<String> names = pokemon.isEmpty() ? List.of() : List.of(pokemon.split(",", -1));
        if (names.size() > 6 || names.stream().anyMatch(name -> !name.matches("[a-z0-9][a-z0-9_-]{0,63}"))) {
            return badRequest("Invalid Pokemon selection");
        }
        size = Math.min(size, 100);
        Page<SharedTeam> result = service.listPublic(sort, format, page, size, q.strip(), names, selected, codes);

        var items = result.getContent().stream().map(this::toListItem).toList();
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("content", items);
        response.put("page", result.getNumber());
        response.put("size", result.getSize());
        response.put("totalElements", result.getTotalElements());
        response.put("totalPages", result.getTotalPages());

        if (!codes.isEmpty()) {
            var available = new HashSet<>(service.publicCodes(codes));
            response.put("unavailable", codes.stream().filter(code -> !available.contains(code)).toList());
            return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(response);
        }
        return ResponseEntity.ok(response);
    }

    @GetMapping("/my")
    @Operation(summary = "取得我的隊伍列表（需登入）")
    public ResponseEntity<?> myTeams(HttpServletRequest request) {
        AppUser owner = resolveUser(request);
        if (owner == null) return unauthorized();

        var teams = service.findByOwner(owner.getId());
        var items = teams.stream().map(this::toListItem).toList();
        return ResponseEntity.ok(items);
    }

    @GetMapping("/{shareCode}")
    @Operation(summary = "取得隊伍詳情（自動累加瀏覽數）")
    public ResponseEntity<?> getOne(@PathVariable String shareCode,
                                    HttpServletRequest request) {
        return service.findByShareCode(shareCode)
                .map(team -> {
                    service.incrementViewCount(shareCode);
                    team.setViewCount(team.getViewCount() + 1);

                    Map<String, Object> map = toPublicMap(team);
                    String uid = (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_UID);
                    map.put("isOwner", uid != null && service.isOwner(team, uid));

                    return ResponseEntity.ok((Object) map);
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @PutMapping("/{shareCode}")
    @Operation(summary = "更新隊伍（需登入且為擁有者）")
    public ResponseEntity<?> update(@PathVariable String shareCode,
                                    @RequestBody Map<String, Object> body,
                                    HttpServletRequest request) {
        String uid = getFirebaseUid(request);
        if (uid == null) return unauthorized();

        return service.findByShareCode(shareCode)
                .map(team -> {
                    if (!service.isOwner(team, uid))
                        return ResponseEntity.status(403)
                                .body((Object) Map.of("error", "Not the owner"));

                    if (body.containsKey("title")) {
                        String t = str(body, "title");
                        if (t != null && !t.isBlank()) team.setTitle(t.trim());
                    }
                    if (body.containsKey("description"))
                        team.setDescription(str(body, "description"));
                    if (body.containsKey("rentalCode")) {
                        String rc = str(body, "rentalCode");
                        team.setRentalCode(rc != null && !rc.isBlank() ? rc.trim() : null);
                    }
                    if (body.containsKey("teamSnapshot"))
                        team.setTeamSnapshot(toJson(body.get("teamSnapshot")));
                    if (body.containsKey("previewPokemonIds"))
                        team.setPreviewPokemonIds(toJson(body.get("previewPokemonIds")));
                    if (body.get("isPublic") instanceof Boolean b)
                        team.setPublic(b);
                    if (body.containsKey("battleFormat"))
                        team.setBattleFormat(normalizeBattleFormat(body.get("battleFormat")));

                    SharedTeam updated = service.update(team);
                    return ResponseEntity.ok((Object) toPublicMap(updated));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/{shareCode}")
    @Operation(summary = "刪除隊伍（需登入且為擁有者）")
    public ResponseEntity<?> delete(@PathVariable String shareCode,
                                    HttpServletRequest request) {
        String uid = getFirebaseUid(request);
        if (uid == null) return unauthorized();

        return service.findByShareCode(shareCode)
                .map(team -> {
                    if (!service.isOwner(team, uid))
                        return ResponseEntity.status(403)
                                .body((Object) Map.of("error", "Not the owner"));
                    service.delete(team);
                    return ResponseEntity.ok((Object) Map.of("message", "Deleted"));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @PostMapping("/{shareCode}/report")
    @Operation(summary = "回報隊伍代碼已失效")
    public ResponseEntity<?> report(@PathVariable String shareCode) {
        return service.findByShareCode(shareCode)
                .map(team -> {
                    service.incrementReportCount(shareCode);
                    return ResponseEntity.ok(Map.of(
                            "message", "Report submitted",
                            "reportCount", team.getReportCount() + 1));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    // ── Helpers ──────────────────────────────────────

    private String getFirebaseUid(HttpServletRequest request) {
        return (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_UID);
    }

    private AppUser resolveUser(HttpServletRequest request) {
        String uid = getFirebaseUid(request);
        if (uid == null) return null;
        return userService.findByFirebaseUid(uid).orElse(null);
    }

    private Map<String, Object> toPublicMap(SharedTeam t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("shareCode", t.getShareCode());
        m.put("rentalCode", t.getRentalCode());
        m.put("title", t.getTitle());
        m.put("description", t.getDescription());
        Object snapshot = parseJson(t.getTeamSnapshot());
        m.put("teamSnapshot", snapshot);
        m.put("tactics", TeamTactic.detect(snapshot));
        m.put("previewPokemonIds", parseJson(t.getPreviewPokemonIds()));
        m.put("isPublic", t.isPublic());
        m.put("viewCount", t.getViewCount());
        m.put("reportCount", t.getReportCount());
        m.put("expired", t.isExpired());
        m.put("battleFormat", t.getBattleFormat());
        m.put("createdAt", t.getCreatedAt());
        m.put("updatedAt", t.getUpdatedAt());
        if (t.getOwner() != null) {
            m.put("ownerDisplayName", t.getOwner().getDisplayName());
            m.put("ownerPhotoUrl", t.getOwner().getPhotoUrl());
        }
        return m;
    }

    private Map<String, Object> toListItem(SharedTeam t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("shareCode", t.getShareCode());
        m.put("rentalCode", t.getRentalCode());
        m.put("title", t.getTitle());
        m.put("description", t.getDescription());
        m.put("tactics", TeamTactic.detect(parseJson(t.getTeamSnapshot())));
        m.put("previewPokemonIds", parseJson(t.getPreviewPokemonIds()));
        m.put("viewCount", t.getViewCount());
        m.put("battleFormat", t.getBattleFormat());
        m.put("createdAt", t.getCreatedAt());
        if (t.getOwner() != null) {
            m.put("ownerDisplayName", t.getOwner().getDisplayName());
        }
        return m;
    }

    private static String normalizeBattleFormat(Object raw) {
        if (raw instanceof String s) {
            String t = s.trim().toLowerCase();
            if ("doubles".equals(t)) return "doubles";
        }
        return "singles";
    }

    private static String str(Map<String, Object> body, String key) {
        Object v = body.get(key);
        return v instanceof String s ? s : null;
    }

    private static ResponseEntity<?> badRequest(String msg) {
        return ResponseEntity.badRequest().body(Map.of("error", msg));
    }

    private static ResponseEntity<?> unauthorized() {
        return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();

    private static String toJson(Object obj) {
        if (obj instanceof String s) return s;
        try {
            return JSON.writeValueAsString(obj);
        } catch (Exception e) {
            return "{}";
        }
    }

    private static Object parseJson(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return JSON.readValue(json, Object.class);
        } catch (Exception e) {
            return json;
        }
    }
}
