package com.pokechampions.backend.entity;

import jakarta.persistence.*;

/**
 * 在「有帶 anchor 的隊伍」中，最常與之同隊的隊友（聚合時每隻僅保留前 5 名）。
 */
@Entity
@Table(name = "vgc_meta_species_teammate", indexes = {
        @Index(name = "idx_vmst_snapshot_anchor", columnList = "snapshot_id, species_id")
})
public class VgcMetaSpeciesTeammate {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private VgcMetaSnapshot snapshot;

    /** 作為中心的 Limitless 物種 id */
    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    @Column(name = "teammate_species_id", nullable = false, length = 128)
    private String teammateSpeciesId;

    /** 同時帶 anchor 與該隊友的隊伍數 */
    private int teamsWithBoth;

    /** 有帶 anchor 的隊伍數（分母） */
    private int anchorTeamCount;

    private double teammateRate;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public VgcMetaSnapshot getSnapshot() {
        return snapshot;
    }

    public void setSnapshot(VgcMetaSnapshot snapshot) {
        this.snapshot = snapshot;
    }

    public String getSpeciesId() {
        return speciesId;
    }

    public void setSpeciesId(String speciesId) {
        this.speciesId = speciesId;
    }

    public String getTeammateSpeciesId() {
        return teammateSpeciesId;
    }

    public void setTeammateSpeciesId(String teammateSpeciesId) {
        this.teammateSpeciesId = teammateSpeciesId;
    }

    public int getTeamsWithBoth() {
        return teamsWithBoth;
    }

    public void setTeamsWithBoth(int teamsWithBoth) {
        this.teamsWithBoth = teamsWithBoth;
    }

    public int getAnchorTeamCount() {
        return anchorTeamCount;
    }

    public void setAnchorTeamCount(int anchorTeamCount) {
        this.anchorTeamCount = anchorTeamCount;
    }

    public double getTeammateRate() {
        return teammateRate;
    }

    public void setTeammateRate(double teammateRate) {
        this.teammateRate = teammateRate;
    }
}
