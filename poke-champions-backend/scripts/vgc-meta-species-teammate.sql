-- 執行一次：VGC 聚合「常見隊友」子表（若用 Hibernate ddl-auto 更新可略過）
CREATE TABLE IF NOT EXISTS vgc_meta_species_teammate (
    id BIGSERIAL PRIMARY KEY,
    snapshot_id BIGINT NOT NULL REFERENCES vgc_meta_snapshot (id) ON DELETE CASCADE,
    species_id VARCHAR(128) NOT NULL,
    teammate_species_id VARCHAR(128) NOT NULL,
    teams_with_both INTEGER NOT NULL,
    anchor_team_count INTEGER NOT NULL,
    teammate_rate DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vmst_snapshot_anchor ON vgc_meta_species_teammate (snapshot_id, species_id);
