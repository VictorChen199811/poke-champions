package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * OP.GG 最強訓練家分數線（每個模式＋賽季一筆，同步時覆寫）。
 * 分數為來源原值（遊戲內顯示值 ×1000）。
 */
@Entity
@Table(name = "opgg_ranked_cutoff", uniqueConstraints = {
        @UniqueConstraint(name = "uk_opgg_cutoff_mode_season", columnNames = {"battle_mode", "season"})
})
public class OpggRankedCutoff {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "battle_mode", nullable = false, length = 16)
    private String battleMode;

    @Column(nullable = false, length = 32)
    private String season;

    @Column(name = "top_score")
    private Long topScore;

    @Column(name = "top300_score")
    private Long top300Score;

    @Column(name = "top1000_score")
    private Long top1000Score;

    @Column(name = "ranked_count")
    private Integer rankedCount;

    @Column(name = "source_updated_at")
    private Instant sourceUpdatedAt;

    @Column(name = "fetched_at", nullable = false)
    private Instant fetchedAt;

    public Long getId() {
        return id;
    }

    public String getBattleMode() {
        return battleMode;
    }

    public void setBattleMode(String battleMode) {
        this.battleMode = battleMode;
    }

    public String getSeason() {
        return season;
    }

    public void setSeason(String season) {
        this.season = season;
    }

    public Long getTopScore() {
        return topScore;
    }

    public void setTopScore(Long topScore) {
        this.topScore = topScore;
    }

    public Long getTop300Score() {
        return top300Score;
    }

    public void setTop300Score(Long top300Score) {
        this.top300Score = top300Score;
    }

    public Long getTop1000Score() {
        return top1000Score;
    }

    public void setTop1000Score(Long top1000Score) {
        this.top1000Score = top1000Score;
    }

    public Integer getRankedCount() {
        return rankedCount;
    }

    public void setRankedCount(Integer rankedCount) {
        this.rankedCount = rankedCount;
    }

    public Instant getSourceUpdatedAt() {
        return sourceUpdatedAt;
    }

    public void setSourceUpdatedAt(Instant sourceUpdatedAt) {
        this.sourceUpdatedAt = sourceUpdatedAt;
    }

    public Instant getFetchedAt() {
        return fetchedAt;
    }

    public void setFetchedAt(Instant fetchedAt) {
        this.fetchedAt = fetchedAt;
    }
}
