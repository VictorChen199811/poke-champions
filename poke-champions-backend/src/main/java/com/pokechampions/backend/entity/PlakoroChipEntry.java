package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * PLAKORO 一筆晶片構成。一般商品一筆（pokemon 為空字串）；探險盒組是盒內隨機一隻，每一隻各一筆。
 * 固定面、雙能量與單能量晶片以 JSON 存在 data_json（和 plakoro-battle 的 chips.json 同樣的欄位，不含 verified）。
 */
@Entity
@Table(name = "plakoro_chip_entry",
        uniqueConstraints = @UniqueConstraint(name = "uk_plakoro_chip_entry", columnNames = {"product_id", "pokemon"}))
public class PlakoroChipEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "product_id", nullable = false, length = 32)
    private String productId;

    /** 一般商品為空字串；探險盒組為寶可夢 id */
    @Column(nullable = false, length = 64)
    private String pokemon = "";

    @Column(nullable = false)
    private boolean verified;

    @Column(name = "data_json", nullable = false, columnDefinition = "TEXT")
    private String dataJson;

    /** 輸出時的順序（沿用原本 chips.json 的排列） */
    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    @PreUpdate
    void touch() {
        updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public String getProductId() { return productId; }
    public void setProductId(String productId) { this.productId = productId; }
    public String getPokemon() { return pokemon; }
    public void setPokemon(String pokemon) { this.pokemon = pokemon == null ? "" : pokemon; }
    public boolean isVerified() { return verified; }
    public void setVerified(boolean verified) { this.verified = verified; }
    public String getDataJson() { return dataJson; }
    public void setDataJson(String dataJson) { this.dataJson = dataJson; }
    public int getSortOrder() { return sortOrder; }
    public void setSortOrder(int sortOrder) { this.sortOrder = sortOrder; }
    public Instant getUpdatedAt() { return updatedAt; }
}
