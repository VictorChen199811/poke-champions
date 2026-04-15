package com.pokechampions.backend.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "vgc_meta_global_item", indexes = {
        @Index(name = "idx_vmg_snapshot_item", columnList = "snapshot_id, item_label")
})
public class VgcMetaGlobalItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private VgcMetaSnapshot snapshot;

    @Column(name = "item_label", nullable = false, length = 256)
    private String itemLabel;

    private int count;
    private int totalSlots;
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

    public int getTotalSlots() {
        return totalSlots;
    }

    public void setTotalSlots(int totalSlots) {
        this.totalSlots = totalSlots;
    }

    public double getRate() {
        return rate;
    }

    public void setRate(double rate) {
        this.rate = rate;
    }
}
