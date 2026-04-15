package com.pokechampions.backend.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "vgc_meta_species_move", indexes = {
        @Index(name = "idx_vmsm_snapshot_species_move", columnList = "snapshot_id, species_id, move_name")
})
public class VgcMetaSpeciesMove {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private VgcMetaSnapshot snapshot;

    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    @Column(name = "move_name", nullable = false, length = 128)
    private String moveName;

    private int presenceNumerator;
    private int presenceDenominator;
    private double presenceRate;

    private int slotNumerator;
    private int slotDenominator;
    private double slotRate;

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

    public String getMoveName() {
        return moveName;
    }

    public void setMoveName(String moveName) {
        this.moveName = moveName;
    }

    public int getPresenceNumerator() {
        return presenceNumerator;
    }

    public void setPresenceNumerator(int presenceNumerator) {
        this.presenceNumerator = presenceNumerator;
    }

    public int getPresenceDenominator() {
        return presenceDenominator;
    }

    public void setPresenceDenominator(int presenceDenominator) {
        this.presenceDenominator = presenceDenominator;
    }

    public double getPresenceRate() {
        return presenceRate;
    }

    public void setPresenceRate(double presenceRate) {
        this.presenceRate = presenceRate;
    }

    public int getSlotNumerator() {
        return slotNumerator;
    }

    public void setSlotNumerator(int slotNumerator) {
        this.slotNumerator = slotNumerator;
    }

    public int getSlotDenominator() {
        return slotDenominator;
    }

    public void setSlotDenominator(int slotDenominator) {
        this.slotDenominator = slotDenominator;
    }

    public double getSlotRate() {
        return slotRate;
    }

    public void setSlotRate(double slotRate) {
        this.slotRate = slotRate;
    }
}
