package com.pokechampions.backend.config;

import com.pokechampions.backend.service.AbilityLinkService;
import com.pokechampions.backend.service.JapaneseNameFillService;
import com.pokechampions.backend.service.TextOverrideService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/** 啟動時補上缺少的寶可夢日文名與漏掉的特性連結，再套用人工校訂的特性/招式文字；失敗只記錄，不阻擋啟動。 */
@Component
@Order(50)
public class TextOverrideInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(TextOverrideInitializer.class);

    private final AbilityLinkService abilityLinkService;
    private final TextOverrideService textOverrideService;
    private final JapaneseNameFillService japaneseNameFillService;

    public TextOverrideInitializer(AbilityLinkService abilityLinkService,
                                   TextOverrideService textOverrideService,
                                   JapaneseNameFillService japaneseNameFillService) {
        this.abilityLinkService = abilityLinkService;
        this.textOverrideService = textOverrideService;
        this.japaneseNameFillService = japaneseNameFillService;
    }

    @Override
    public void run(String... args) {
        try {
            japaneseNameFillService.fillMissing();
        } catch (Exception e) {
            log.warn("補上寶可夢日文名失敗: {}", e.getMessage());
        }
        try {
            abilityLinkService.applyAll();
        } catch (Exception e) {
            log.warn("補上特性連結失敗: {}", e.getMessage());
        }
        try {
            textOverrideService.applyAll();
        } catch (Exception e) {
            log.warn("套用特性/招式文字覆寫失敗: {}", e.getMessage());
        }
    }
}
