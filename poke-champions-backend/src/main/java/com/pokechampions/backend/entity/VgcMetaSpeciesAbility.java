package com.pokechampions.backend.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "vgc_meta_species_ability", indexes = {
        @Index(name = "idx_vmsa_snapshot_species", columnList = "snapshot_id, species_id")
})
public class VgcMetaSpeciesAbility {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private VgcMetaSnapshot snapshot;

    @Column(name = "species_id", nullable = false, length = 128)
    private String speciesId;

    @Column(name = "ability_name", nullable = false, length = 256)
    private String abilityName;

    private int count;
    private int speciesSamples;
    private double rate;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public VgcMetaSnapshot getSnapshot() { return snapshot; }
    public void setSnapshot(VgcMetaSnapshot snapshot) { this.snapshot = snapshot; }

    public String getSpeciesId() { return speciesId; }
    public void setSpeciesId(String speciesId) { this.speciesId = speciesId; }

    public String getAbilityName() { return abilityName; }
    public void setAbilityName(String abilityName) { this.abilityName = abilityName; }

    public int getCount() { return count; }
    public void setCount(int count) { this.count = count; }

    public int getSpeciesSamples() { return speciesSamples; }
    public void setSpeciesSamples(int speciesSamples) { this.speciesSamples = speciesSamples; }

    public double getRate() { return rate; }
    public void setRate(double rate) { this.rate = rate; }
}
