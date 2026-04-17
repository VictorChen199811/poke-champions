package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * 一次聚合快照（依賽制與時間窗）；子表為物種使用率、招式、道具等。
 */
@Entity
@Table(name = "vgc_meta_snapshot", indexes = {
        @Index(name = "idx_vms_format_computed", columnList = "format, computed_at")
})
public class VgcMetaSnapshot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 32)
    private String format;

    @Column(nullable = false)
    private Instant windowStart;

    @Column(nullable = false)
    private Instant windowEnd;

    @Column(nullable = false)
    private Instant computedAt;

    /** 有有效 decklist 的隊伍數（Bring% 分母） */
    private int totalTeams;

    private boolean lowSampleWarning;

    /** 使用 Set 避免 Hibernate「多個 bag 同時 fetch」限制（List 會被視為 bag） */
    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<VgcMetaSpeciesBring> speciesBring = new LinkedHashSet<>();

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<VgcMetaSpeciesMove> speciesMoves = new LinkedHashSet<>();

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<VgcMetaSpeciesItem> speciesItems = new LinkedHashSet<>();

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<VgcMetaGlobalItem> globalItems = new LinkedHashSet<>();

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<VgcMetaSpeciesTeammate> speciesTeammates = new LinkedHashSet<>();

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    private Set<VgcMetaSpeciesAbility> speciesAbilities = new LinkedHashSet<>();

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getFormat() {
        return format;
    }

    public void setFormat(String format) {
        this.format = format;
    }

    public Instant getWindowStart() {
        return windowStart;
    }

    public void setWindowStart(Instant windowStart) {
        this.windowStart = windowStart;
    }

    public Instant getWindowEnd() {
        return windowEnd;
    }

    public void setWindowEnd(Instant windowEnd) {
        this.windowEnd = windowEnd;
    }

    public Instant getComputedAt() {
        return computedAt;
    }

    public void setComputedAt(Instant computedAt) {
        this.computedAt = computedAt;
    }

    public int getTotalTeams() {
        return totalTeams;
    }

    public void setTotalTeams(int totalTeams) {
        this.totalTeams = totalTeams;
    }

    public boolean isLowSampleWarning() {
        return lowSampleWarning;
    }

    public void setLowSampleWarning(boolean lowSampleWarning) {
        this.lowSampleWarning = lowSampleWarning;
    }

    public Set<VgcMetaSpeciesBring> getSpeciesBring() {
        return speciesBring;
    }

    public void setSpeciesBring(Set<VgcMetaSpeciesBring> speciesBring) {
        this.speciesBring = speciesBring;
    }

    public Set<VgcMetaSpeciesMove> getSpeciesMoves() {
        return speciesMoves;
    }

    public void setSpeciesMoves(Set<VgcMetaSpeciesMove> speciesMoves) {
        this.speciesMoves = speciesMoves;
    }

    public Set<VgcMetaSpeciesItem> getSpeciesItems() {
        return speciesItems;
    }

    public void setSpeciesItems(Set<VgcMetaSpeciesItem> speciesItems) {
        this.speciesItems = speciesItems;
    }

    public Set<VgcMetaGlobalItem> getGlobalItems() {
        return globalItems;
    }

    public void setGlobalItems(Set<VgcMetaGlobalItem> globalItems) {
        this.globalItems = globalItems;
    }

    public Set<VgcMetaSpeciesTeammate> getSpeciesTeammates() {
        return speciesTeammates;
    }

    public void setSpeciesTeammates(Set<VgcMetaSpeciesTeammate> speciesTeammates) {
        this.speciesTeammates = speciesTeammates;
    }

    public Set<VgcMetaSpeciesAbility> getSpeciesAbilities() {
        return speciesAbilities;
    }

    public void setSpeciesAbilities(Set<VgcMetaSpeciesAbility> speciesAbilities) {
        this.speciesAbilities = speciesAbilities;
    }
}
