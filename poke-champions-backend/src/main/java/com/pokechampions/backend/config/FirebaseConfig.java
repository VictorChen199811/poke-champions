package com.pokechampions.backend.config;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;

import jakarta.annotation.PostConstruct;

@Configuration
public class FirebaseConfig {

    private static final Logger log = LoggerFactory.getLogger(FirebaseConfig.class);

    @Value("${firebase.project-id:}")
    private String projectId;

    @PostConstruct
    public void init() {
        if (!FirebaseApp.getApps().isEmpty()) {
            return;
        }

        String serviceAccountJson = System.getenv("FIREBASE_SERVICE_ACCOUNT_JSON");

        GoogleCredentials credentials;
        if (serviceAccountJson != null && !serviceAccountJson.isBlank()) {
            try {
                InputStream stream = new ByteArrayInputStream(
                        serviceAccountJson.getBytes(StandardCharsets.UTF_8));
                credentials = GoogleCredentials.fromStream(stream);
                log.info("Firebase: using service account JSON");
            } catch (IOException e) {
                log.warn("Firebase: failed to parse service account JSON, skipping init: {}", e.getMessage());
                return;
            }
        } else {
            try {
                credentials = GoogleCredentials.getApplicationDefault();
                log.info("Firebase: using application default credentials");
            } catch (IOException e) {
                log.warn("Firebase: no credentials available, token verification will be disabled. "
                        + "Set FIREBASE_SERVICE_ACCOUNT_JSON or configure ADC for production.");
                return;
            }
        }

        FirebaseOptions.Builder builder = FirebaseOptions.builder()
                .setCredentials(credentials);

        if (projectId != null && !projectId.isBlank()) {
            builder.setProjectId(projectId);
        }

        FirebaseApp.initializeApp(builder.build());
        log.info("Firebase initialized successfully");
    }
}
