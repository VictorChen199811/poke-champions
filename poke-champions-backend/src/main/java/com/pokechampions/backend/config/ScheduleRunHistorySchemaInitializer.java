package com.pokechampions.backend.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;

@Component
@Order(1)
public class ScheduleRunHistorySchemaInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(ScheduleRunHistorySchemaInitializer.class);

    private final DataSource dataSource;

    public ScheduleRunHistorySchemaInitializer(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public void run(String... args) {
        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            st.execute("""
                    CREATE TABLE IF NOT EXISTS schedule_run_history (
                      id BIGSERIAL PRIMARY KEY,
                      trigger_type VARCHAR(16) NOT NULL,
                      status VARCHAR(16) NOT NULL,
                      started_at TIMESTAMPTZ NOT NULL,
                      finished_at TIMESTAMPTZ NOT NULL,
                      message TEXT,
                      result_json TEXT,
                      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
                    )
                    """);
            st.execute("""
                    CREATE INDEX IF NOT EXISTS idx_schedule_run_history_started_at
                    ON schedule_run_history (started_at DESC)
                    """);
            log.info("Ensured schedule_run_history table exists");
        } catch (Exception e) {
            log.warn("Could not align schedule_run_history schema (non-fatal): {}", e.getMessage());
        }
    }
}
