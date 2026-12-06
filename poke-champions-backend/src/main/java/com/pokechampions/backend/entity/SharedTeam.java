package com.pokechampions.backend.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.time.LocalDateTime;

@Entity
@Table(name = "shared_team")
public class SharedTeam {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 12)
    private String shareCode;

    @Column(length = 20)
    private String rentalCode;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "owner_id", nullable = false)
    private AppUser owner;

    @Column(nullable = false, length = 100)
    private String title;

    @Column(length = 500)
    private String description;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private String teamSnapshot;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private String previewPokemonIds;

    private boolean isPublic = true;

    private int viewCount = 0;

    private int reportCount = 0;

    private boolean expired = false;

    @Column(name = "battle_format", nullable = false, length = 16)
    private String battleFormat = "singles";

    /**
     * 自動匯入的隊伍來源鍵（如 {@code limitless:<tournamentId>:<player>}），用來避免重複匯入；
     * 使用者自行分享的隊伍為 null。
     */
    @Column(name = "source_key", unique = true, length = 200)
    private String sourceKey;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        // 自動匯入的賽事隊伍會預先帶入賽事日期，讓「最新」排序依賽事時間而非匯入時間
        if (this.createdAt == null) {
            this.createdAt = LocalDateTime.now();
        }
        this.updatedAt = LocalDateTime.now();
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = LocalDateTime.now();
    }

    public SharedTeam() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getShareCode() { return shareCode; }
    public void setShareCode(String shareCode) { this.shareCode = shareCode; }

    public String getRentalCode() { return rentalCode; }
    public void setRentalCode(String rentalCode) { this.rentalCode = rentalCode; }

    public AppUser getOwner() { return owner; }
    public void setOwner(AppUser owner) { this.owner = owner; }

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public String getTeamSnapshot() { return teamSnapshot; }
    public void setTeamSnapshot(String teamSnapshot) { this.teamSnapshot = teamSnapshot; }

    public String getPreviewPokemonIds() { return previewPokemonIds; }
    public void setPreviewPokemonIds(String previewPokemonIds) { this.previewPokemonIds = previewPokemonIds; }

    public boolean isPublic() { return isPublic; }
    public void setPublic(boolean isPublic) { this.isPublic = isPublic; }

    public int getViewCount() { return viewCount; }
    public void setViewCount(int viewCount) { this.viewCount = viewCount; }

    public int getReportCount() { return reportCount; }
    public void setReportCount(int reportCount) { this.reportCount = reportCount; }

    public boolean isExpired() { return expired; }
    public void setExpired(boolean expired) { this.expired = expired; }

    public String getBattleFormat() { return battleFormat; }
    public void setBattleFormat(String battleFormat) { this.battleFormat = battleFormat; }

    public String getSourceKey() { return sourceKey; }
    public void setSourceKey(String sourceKey) { this.sourceKey = sourceKey; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
