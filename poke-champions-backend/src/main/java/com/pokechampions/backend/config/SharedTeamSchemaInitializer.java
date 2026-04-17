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
@Order(0)
public class SharedTeamSchemaInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(SharedTeamSchemaInitializer.class);

    private final DataSource dataSource;

    public SharedTeamSchemaInitializer(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public void run(String... args) {
        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            st.execute("""
                    ALTER TABLE shared_team
                    ADD COLUMN IF NOT EXISTS battle_format varchar(16) NOT NULL DEFAULT 'singles'
                    """);
            st.execute("""
                    ALTER TABLE shared_team
                    ADD COLUMN IF NOT EXISTS share_code varchar(12)
                    """);
            st.execute("""
                    ALTER TABLE shared_team
                    ADD COLUMN IF NOT EXISTS owner_id bigint
                    """);

            // Drop old pin_hash column (no longer used after Google Auth migration)
            st.execute("""
                    ALTER TABLE shared_team
                    DROP COLUMN IF EXISTS pin_hash
                    """);

            // Make rental_code nullable and drop unique constraint if present
            st.execute("""
                    ALTER TABLE shared_team
                    ALTER COLUMN rental_code DROP NOT NULL
                    """);

            // Drop unique constraint on rental_code (name may vary)
            try (Statement st2 = c.createStatement()) {
                st2.execute("""
                        ALTER TABLE shared_team
                        DROP CONSTRAINT IF EXISTS shared_team_rental_code_key
                        """);
                st2.execute("""
                        ALTER TABLE shared_team
                        DROP CONSTRAINT IF EXISTS uk_shared_team_rental_code
                        """);
                st2.execute("""
                        DROP INDEX IF EXISTS idx_shared_team_rental_code
                        """);
            } catch (Exception ignored) {}

            int deleted = st.executeUpdate("DELETE FROM shared_team WHERE owner_id IS NULL");
            if (deleted > 0) {
                log.info("Cleaned up {} orphaned shared_team rows (owner_id IS NULL)", deleted);
            }

            log.info("Ensured shared_team schema columns exist (pin_hash removed)");
        } catch (Exception e) {
            log.warn("Could not align shared_team schema (non-fatal): {}", e.getMessage());
        }
    }
}
