package com.pokechampions.backend.config;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.firebase.FirebaseApp;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseToken;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
public class FirebaseTokenFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(FirebaseTokenFilter.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    // Private battle logs must never accept the development-only decoded identity.
    public static final String ATTR_VERIFIED_UID = "verifiedFirebaseUid";
    public static final String ATTR_FIREBASE_UID = "firebaseUid";
    public static final String ATTR_FIREBASE_EMAIL = "firebaseEmail";
    public static final String ATTR_FIREBASE_NAME = "firebaseName";
    public static final String ATTR_FIREBASE_PHOTO = "firebasePhoto";

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {

        String path = request.getRequestURI();
        if (!path.startsWith("/api/")) {
            filterChain.doFilter(request, response);
            return;
        }

        String authHeader = request.getHeader("Authorization");
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            String idToken = authHeader.substring(7);

            if (!idToken.contains(".")) {
                filterChain.doFilter(request, response);
                return;
            }

            if (!FirebaseApp.getApps().isEmpty()) {
                verifyWithFirebase(request, idToken);
            } else {
                decodeWithoutVerification(request, idToken);
            }
        }

        filterChain.doFilter(request, response);
    }

    private void verifyWithFirebase(HttpServletRequest request, String idToken) {
        try {
            FirebaseToken decoded = FirebaseAuth.getInstance().verifyIdToken(idToken);
            request.setAttribute(ATTR_VERIFIED_UID, decoded.getUid());
            request.setAttribute(ATTR_FIREBASE_UID, decoded.getUid());
            request.setAttribute(ATTR_FIREBASE_EMAIL, decoded.getEmail());
            request.setAttribute(ATTR_FIREBASE_NAME, decoded.getName());
            request.setAttribute(ATTR_FIREBASE_PHOTO, decoded.getPicture());
        } catch (Exception e) {
            log.debug("Firebase token verification failed: {}", e.getMessage());
        }
    }

    /**
     * Fallback for local dev when Firebase Admin SDK is not initialized.
     * Parses the JWT payload WITHOUT cryptographic verification.
     */
    private void decodeWithoutVerification(HttpServletRequest request, String jwt) {
        try {
            String[] parts = jwt.split("\\.");
            if (parts.length < 2) return;

            String payload = new String(
                    Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
            JsonNode claims = MAPPER.readTree(payload);

            String uid = claims.has("user_id") ? claims.get("user_id").asText()
                       : claims.has("sub") ? claims.get("sub").asText() : null;
            if (uid == null) return;

            request.setAttribute(ATTR_FIREBASE_UID, uid);
            if (claims.has("email"))
                request.setAttribute(ATTR_FIREBASE_EMAIL, claims.get("email").asText());
            if (claims.has("name"))
                request.setAttribute(ATTR_FIREBASE_NAME, claims.get("name").asText());
            if (claims.has("picture"))
                request.setAttribute(ATTR_FIREBASE_PHOTO, claims.get("picture").asText());

            log.debug("Dev mode: decoded Firebase JWT without verification for uid={}", uid);
        } catch (Exception e) {
            log.debug("Failed to decode JWT payload: {}", e.getMessage());
        }
    }
}
