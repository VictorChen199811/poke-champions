package com.pokechampions.backend.controller;

import java.util.Map;

import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.service.UserService;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;

@Tag(name = "使用者", description = "使用者登入同步與個人資訊")
@RestController
@RequestMapping("/api/user")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @Operation(summary = "同步使用者資訊", description = "登入後呼叫，建立或更新使用者資料")
    @PostMapping("/sync")
    public ResponseEntity<?> syncUser(HttpServletRequest request) {
        String uid = (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_UID);
        if (uid == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }

        String email = (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_EMAIL);
        String name = (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_NAME);
        String photo = (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_PHOTO);

        AppUser user = userService.syncUser(uid, name, email, photo);
        return ResponseEntity.ok(toPublicMap(user));
    }

    @Operation(summary = "取得當前使用者資訊")
    @GetMapping("/me")
    public ResponseEntity<?> getMe(HttpServletRequest request) {
        String uid = (String) request.getAttribute(FirebaseTokenFilter.ATTR_FIREBASE_UID);
        if (uid == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }

        return userService.findByFirebaseUid(uid)
                .map(u -> ResponseEntity.ok(toPublicMap(u)))
                .orElse(ResponseEntity.notFound().build());
    }

    private Map<String, Object> toPublicMap(AppUser u) {
        return Map.of(
                "id", u.getId(),
                "displayName", u.getDisplayName() != null ? u.getDisplayName() : "",
                "email", u.getEmail() != null ? u.getEmail() : "",
                "photoUrl", u.getPhotoUrl() != null ? u.getPhotoUrl() : "",
                "createdAt", u.getCreatedAt().toString()
        );
    }
}
