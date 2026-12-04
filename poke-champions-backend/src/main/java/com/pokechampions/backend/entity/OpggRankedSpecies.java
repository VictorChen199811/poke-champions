package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "opgg_ranked_species", indexes = {
        @Index(name = "idx_opgg_species_snapshot_species", columnList = "snapshot_id, species_id")
})
public class OpggRankedSpecies {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private OpggRankedSnapshot snapshot;

    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    @Column(name = "source_key", nullable = false, length = 128)
    private String sourceKey;

    @Column(nullable = false)
    private int rank;

    @Column(name = "rank_change")
    private Integer rankChange;

    @Column(name = "rank_score", nullable = false)
    private double rankScore;

    @Column(name = "is_new", nullable = false)
    private boolean isNew;

    @Column(name = "detail_fetched", nullable = false)
    private boolean detailFetched;

    @Column(name = "detail_fetched_at")
    private Instant detailFetchedAt;

    @Column(name = "moves_json", columnDefinition = "TEXT")
    private String movesJson;

    @Column(name = "items_json", columnDefinition = "TEXT")
    private String itemsJson;

    @Column(name = "abilities_json", columnDefinition = "TEXT")
    private String abilitiesJson;

    @Column(name = "teammates_json", columnDefinition = "TEXT")
    private String teammatesJson;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public OpggRankedSnapshot getSnapshot() {
        return snapshot;
    }

    public void setSnapshot(OpggRankedSnapshot snapshot) {
        this.snapshot = snapshot;
    }

    public String getSpeciesId() {
        return speciesId;
    }

    public void setSpeciesId(String speciesId) {
        this.speciesId = speciesId;
    }

    public String getSourceKey() {
        return sourceKey;
    }

    public void setSourceKey(String sourceKey) {
        this.sourceKey = sourceKey;
    }

    public int getRank() {
        return rank;
    }

    public void setRank(int rank) {
        this.rank = rank;
    }

    public Integer getRankChange() {
        return rankChange;
    }

    public void setRankChange(Integer rankChange) {
        this.rankChange = rankChange;
    }

    public double getRankScore() {
        return rankScore;
    }

    public void setRankScore(double rankScore) {
        this.rankScore = rankScore;
    }

    public boolean isNew() {
        return isNew;
    }

    public void setNew(boolean aNew) {
        isNew = aNew;
    }

    public boolean isDetailFetched() {
        return detailFetched;
    }

    public void setDetailFetched(boolean detailFetched) {
        this.detailFetched = detailFetched;
    }

    public Instant getDetailFetchedAt() {
        return detailFetchedAt;
    }

    public void setDetailFetchedAt(Instant detailFetchedAt) {
        this.detailFetchedAt = detailFetchedAt;
    }

    public String getMovesJson() {
        return movesJson;
    }

    public void setMovesJson(String movesJson) {
        this.movesJson = movesJson;
    }

    public String getItemsJson() {
        return itemsJson;
    }

    public void setItemsJson(String itemsJson) {
        this.itemsJson = itemsJson;
    }

    public String getAbilitiesJson() {
        return abilitiesJson;
    }

    public void setAbilitiesJson(String abilitiesJson) {
        this.abilitiesJson = abilitiesJson;
    }

    public String getTeammatesJson() {
        return teammatesJson;
    }

    public void setTeammatesJson(String teammatesJson) {
        this.teammatesJson = teammatesJson;
    }
}
