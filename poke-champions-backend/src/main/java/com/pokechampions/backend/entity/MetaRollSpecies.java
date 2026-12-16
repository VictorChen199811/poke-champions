package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * MetaRoll 雙打排位資料（每季每隻一列，同步時整季覆寫）。MetaRoll 允許長期保存，過去賽季的列不刪除。
 * 只存 Battle Data 快照沒有的欄位：性格、能力點配置、對戰相性。
 */
@Entity
@Table(name = "metaroll_species",
        uniqueConstraints = @UniqueConstraint(name = "uq_metaroll_season_source", columnNames = {"season", "source_id"}),
        indexes = {
                @Index(name = "idx_metaroll_season_species", columnList = "season, species_id"),
                @Index(name = "idx_metaroll_captured", columnList = "captured_at")
        })
public class MetaRollSpecies {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String format;

    @Column(nullable = false, length = 32)
    private String season;

    /** MetaRoll 的 id（例：indeedee-f）。 */
    @Column(name = "source_id", nullable = false, length = 128)
    private String sourceId;

    /** 對應到本站 Pokemon.apiName；對不到時存 sourceId。 */
    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    @Column(nullable = false, length = 128)
    private String name;

    @Column(nullable = false)
    private int rank;

    @Column(name = "previous_rank")
    private Integer previousRank;

    @Column(name = "natures_json", columnDefinition = "TEXT")
    private String naturesJson;

    @Column(name = "spreads_json", columnDefinition = "TEXT")
    private String spreadsJson;

    @Column(name = "matchups_json", columnDefinition = "TEXT")
    private String matchupsJson;

    @Column(name = "captured_at")
    private Instant capturedAt;

    @Column(name = "synced_at", nullable = false)
    private Instant syncedAt;

    public Long getId() { return id; }
    public String getFormat() { return format; }
    public void setFormat(String format) { this.format = format; }
    public String getSeason() { return season; }
    public void setSeason(String season) { this.season = season; }
    public String getSourceId() { return sourceId; }
    public void setSourceId(String sourceId) { this.sourceId = sourceId; }
    public String getSpeciesId() { return speciesId; }
    public void setSpeciesId(String speciesId) { this.speciesId = speciesId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public int getRank() { return rank; }
    public void setRank(int rank) { this.rank = rank; }
    public Integer getPreviousRank() { return previousRank; }
    public void setPreviousRank(Integer previousRank) { this.previousRank = previousRank; }
    public String getNaturesJson() { return naturesJson; }
    public void setNaturesJson(String naturesJson) { this.naturesJson = naturesJson; }
    public String getSpreadsJson() { return spreadsJson; }
    public void setSpreadsJson(String spreadsJson) { this.spreadsJson = spreadsJson; }
    public String getMatchupsJson() { return matchupsJson; }
    public void setMatchupsJson(String matchupsJson) { this.matchupsJson = matchupsJson; }
    public Instant getCapturedAt() { return capturedAt; }
    public void setCapturedAt(Instant capturedAt) { this.capturedAt = capturedAt; }
    public Instant getSyncedAt() { return syncedAt; }
    public void setSyncedAt(Instant syncedAt) { this.syncedAt = syncedAt; }
}
