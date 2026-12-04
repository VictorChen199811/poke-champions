package com.pokechampions.backend.config;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 管理員 Bearer token 的簽發與驗證（HMAC-SHA256，24 小時有效）。
 * 從 AdminController 抽出，讓 {@link AdminWriteGuardFilter} 也能驗證同一種 token。
 */
@Component
public class AdminTokenService {

    static final long TOKEN_TTL_MS = 24L * 60 * 60 * 1000;

    private final String adminPassword;

    public AdminTokenService(@Value("${admin.password:}") String adminPassword) {
        this.adminPassword = adminPassword;
    }

    public boolean isConfigured() {
        return adminPassword != null && !adminPassword.isBlank();
    }

    public String generateToken() {
        return generateToken(System.currentTimeMillis());
    }

    String generateToken(long ts) {
        String sig = hmacSha256(ts + ":" + adminPassword, adminPassword);
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString((ts + ":" + sig).getBytes(StandardCharsets.UTF_8));
    }

    public boolean verifyToken(String token) {
        if (!isConfigured() || token == null || token.isBlank()) return false;
        try {
            String decoded = new String(Base64.getUrlDecoder().decode(token), StandardCharsets.UTF_8);
            String[] parts = decoded.split(":", 2);
            if (parts.length != 2) return false;

            long ts = Long.parseLong(parts[0]);
            long now = System.currentTimeMillis();
            if (now - ts > TOKEN_TTL_MS || ts - now > 60_000) return false;

            String expectedSig = hmacSha256(ts + ":" + adminPassword, adminPassword);
            return java.security.MessageDigest.isEqual(
                    expectedSig.getBytes(StandardCharsets.UTF_8),
                    parts[1].getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
    }

    /** 驗證 "Bearer xxx" 形式的 Authorization 標頭 */
    public boolean verifyAuthorizationHeader(String auth) {
        if (auth == null || !auth.startsWith("Bearer ")) return false;
        return verifyToken(auth.substring(7));
    }

    private static String hmacSha256(String data, String key) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] hash = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
