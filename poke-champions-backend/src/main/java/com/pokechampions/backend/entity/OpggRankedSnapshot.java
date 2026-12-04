package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

@Entity
@Table(name = "opgg_ranked_snapshot", indexes = {
        @Index(name = "idx_opgg_snap_mode_computed", columnList = "battle_mode, computed_at")
})
public class OpggRankedSnapshot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "battle_mode", nullable = false, length = 16)
    private String battleMode;

    /** 資料來源：null 或 "op.gg"＝OP.GG；"championsbattledata"＝Pokémon Champions Battle Data。 */
    @Column(length = 32)
    private String source;

    @Column(length = 32)
    private String season;

    @Column(name = "comparison_season", length = 32)
    private String comparisonSeason;

    @Column(name = "source_updated_at")
    private Instant sourceUpdatedAt;

    @Column(name = "ranked_count", nullable = false)
    private int rankedCount;

    @Column(name = "computed_at", nullable = false)
    private Instant computedAt;

    @Column(nullable = false)
    private boolean published;

    @Column(name = "warnings_json", columnDefinition = "TEXT")
    private String warningsJson;

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<OpggRankedSpecies> species = new LinkedHashSet<>();

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getBattleMode() {
        return battleMode;
    }

    public void setBattleMode(String battleMode) {
        this.battleMode = battleMode;
    }

    public String getSeason() {
        return season;
    }

    public void setSeason(String season) {
        this.season = season;
    }

    public String getComparisonSeason() {
        return comparisonSeason;
    }

    public void setComparisonSeason(String comparisonSeason) {
        this.comparisonSeason = comparisonSeason;
    }

    public Instant getSourceUpdatedAt() {
        return sourceUpdatedAt;
    }

    public void setSourceUpdatedAt(Instant sourceUpdatedAt) {
        this.sourceUpdatedAt = sourceUpdatedAt;
    }

    public int getRankedCount() {
        return rankedCount;
    }

    public void setRankedCount(int rankedCount) {
        this.rankedCount = rankedCount;
    }

    public Instant getComputedAt() {
        return computedAt;
    }

    public void setComputedAt(Instant computedAt) {
        this.computedAt = computedAt;
    }

    public String getSource() {
        return source;
    }

    public void setSource(String source) {
        this.source = source;
    }

    public boolean isPublished() {
        return published;
    }

    public void setPublished(boolean published) {
        this.published = published;
    }

    public String getWarningsJson() {
        return warningsJson;
    }

    public void setWarningsJson(String warningsJson) {
        this.warningsJson = warningsJson;
    }

    public Set<OpggRankedSpecies> getSpecies() {
        return species;
    }

    public void setSpecies(Set<OpggRankedSpecies> species) {
        this.species = species;
    }
}
