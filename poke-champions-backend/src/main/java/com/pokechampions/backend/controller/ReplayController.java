package com.pokechampions.backend.controller;

import tools.jackson.databind.JsonNode;
import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.service.ReplayService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/replays")
public class ReplayController {
    private final ReplayService service;
    public ReplayController(ReplayService service) { this.service = service; }

    @ModelAttribute
    void noCache(HttpServletResponse response) {
        response.setHeader("Cache-Control","private, no-store");
    }

    String owner(HttpServletRequest request) {
        var uid = (String) request.getAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID);
        if (uid==null || uid.isBlank()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        return uid;
    }

    @GetMapping
    public List<ReplayService.Summary> list(HttpServletRequest request) {
        return service.list(owner(request));
    }

    @GetMapping("/{id}")
    public JsonNode load(HttpServletRequest request, @PathVariable String id) {
        return service.load(owner(request),id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public void create(HttpServletRequest request, @RequestBody ReplayService.Draft draft) {
        service.create(owner(request),draft);
    }

    public record Link(long revision,String battleId) {}
    @PutMapping("/{id}/battle")
    public void link(HttpServletRequest request, @PathVariable String id, @RequestBody Link link) {
        service.link(owner(request),id,link.revision(),link.battleId());
    }

    public record Share(long revision,boolean enable) {}
    @PutMapping("/{id}/share")
    public void share(HttpServletRequest request, @PathVariable String id, @RequestBody Share share) {
        service.share(owner(request),id,share.revision(),share.enable());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(HttpServletRequest request, @PathVariable String id, @RequestParam long revision) {
        service.delete(owner(request),id,revision);
    }

    // Pass the capability in the body instead of logging it as part of the URL.
    public record View(String code) {}
    @PostMapping("/view")
    public JsonNode shared(@RequestBody View input) { return service.shared(input.code()); }
}
