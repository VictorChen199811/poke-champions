package com.pokechampions.backend.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "vgc_meta_species_bring", indexes = {
        @Index(name = "idx_vmsb_snapshot_species", columnList = "snapshot_id, species_id")
})
public class VgcMetaSpeciesBring {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private VgcMetaSnapshot snapshot;

    /** Limitless decklist 內寶可夢 id，如 gengar-mega */
    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    private int teamsWithSpecies;

    private double bringRate;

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

    public int getTeamsWithSpecies() {
        return teamsWithSpecies;
    }

    public void setTeamsWithSpecies(int teamsWithSpecies) {
        this.teamsWithSpecies = teamsWithSpecies;
    }

    public double getBringRate() {
        return bringRate;
    }

    public void setBringRate(double bringRate) {
        this.bringRate = bringRate;
    }
}
