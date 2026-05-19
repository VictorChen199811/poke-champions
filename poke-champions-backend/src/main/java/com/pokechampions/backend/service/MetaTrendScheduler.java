package com.pokechampions.backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "meta.trend.scheduler-enabled", havingValue = "true", matchIfMissing = true)
public class MetaTrendScheduler {

    private static final Logger log = LoggerFactory.getLogger(MetaTrendScheduler.class);
    private final MetaTrendService metaTrendService;

    public MetaTrendScheduler(MetaTrendService metaTrendService) {
        this.metaTrendService = metaTrendService;
    }

    @Scheduled(
            cron = "${meta.trend.cron:0 40 6 * * *}",
            zone = "${meta.trend.zone:Asia/Taipei}"
    )
    public void refreshDaily() {
        try {
            var digest = metaTrendService.recompute(null);
            log.info("Meta 趨勢排程完成: format={} generatedAt={}", digest.getFormat(), digest.getGeneratedAt());
        } catch (Exception e) {
            log.error("Meta 趨勢排程失敗", e);
        }
    }
}
