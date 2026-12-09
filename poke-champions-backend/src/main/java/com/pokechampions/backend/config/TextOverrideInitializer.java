package com.pokechampions.backend.config;

import com.pokechampions.backend.service.TextOverrideService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** 啟動時套用人工校訂的特性/招式文字；失敗只記錄，不阻擋啟動。 */
@Component
@Order(50)
public class TextOverrideInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(TextOverrideInitializer.class);

    private final TextOverrideService textOverrideService;

    public TextOverrideInitializer(TextOverrideService textOverrideService) {
        this.textOverrideService = textOverrideService;
    }

    @Override
    public void run(String... args) {
        try {
            textOverrideService.applyAll();
        } catch (Exception e) {
            log.warn("套用特性/招式文字覆寫失敗: {}", e.getMessage());
        }
    }
}
