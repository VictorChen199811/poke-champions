package com.pokechampions.backend.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "vgc_meta_species_item", indexes = {
        @Index(name = "idx_vmsi_snapshot_species_item", columnList = "snapshot_id, species_id, item_label")
})
public class VgcMetaSpeciesItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private VgcMetaSnapshot snapshot;

    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    /** 正規化後道具字串，空值為 NONE */
    @Column(name = "item_label", nullable = false, length = 256)
    private String itemLabel;

    private int count;
    private int speciesSamples;
    private double rate;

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

    public String getItemLabel() {
        return itemLabel;
    }

    public void setItemLabel(String itemLabel) {
        this.itemLabel = itemLabel;
    }

    public int getCount() {
        return count;
    }

    public void setCount(int count) {
        this.count = count;
    }

    public int getSpeciesSamples() {
        return speciesSamples;
    }

    public void setSpeciesSamples(int speciesSamples) {
        this.speciesSamples = speciesSamples;
    }

    public double getRate() {
        return rate;
    }

    public void setRate(double rate) {
        this.rate = rate;
    }
}
