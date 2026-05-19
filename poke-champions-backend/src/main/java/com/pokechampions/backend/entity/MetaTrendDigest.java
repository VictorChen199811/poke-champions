package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "meta_trend_digest", indexes = {
        @Index(name = "idx_meta_trend_format_generated", columnList = "format,generatedAt")
})
public class MetaTrendDigest {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 32)
    private String format;

    @Column(nullable = false)
    private int windowDays;

    @Column(nullable = false)
    private Instant currentWindowStart;

    @Column(nullable = false)
    private Instant currentWindowEnd;

    @Column(nullable = false)
    private Instant previousWindowStart;

    @Column(nullable = false)
    private Instant previousWindowEnd;

    @Column(nullable = false)
    private Instant generatedAt;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String topSpeciesDeltaJson;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String moveTrendJson;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String weaknessTrendJson;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String speedBucketTrendJson;

    @Column(columnDefinition = "TEXT")
    private String speciesHistoryJson;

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

    public int getWindowDays() {
        return windowDays;
    }

    public void setWindowDays(int windowDays) {
        this.windowDays = windowDays;
    }

    public Instant getCurrentWindowStart() {
        return currentWindowStart;
    }

    public void setCurrentWindowStart(Instant currentWindowStart) {
        this.currentWindowStart = currentWindowStart;
    }

    public Instant getCurrentWindowEnd() {
        return currentWindowEnd;
    }

    public void setCurrentWindowEnd(Instant currentWindowEnd) {
        this.currentWindowEnd = currentWindowEnd;
    }

    public Instant getPreviousWindowStart() {
        return previousWindowStart;
    }

    public void setPreviousWindowStart(Instant previousWindowStart) {
        this.previousWindowStart = previousWindowStart;
    }

    public Instant getPreviousWindowEnd() {
        return previousWindowEnd;
    }

    public void setPreviousWindowEnd(Instant previousWindowEnd) {
        this.previousWindowEnd = previousWindowEnd;
    }

    public Instant getGeneratedAt() {
        return generatedAt;
    }

    public void setGeneratedAt(Instant generatedAt) {
        this.generatedAt = generatedAt;
    }

    public String getTopSpeciesDeltaJson() {
        return topSpeciesDeltaJson;
    }

    public void setTopSpeciesDeltaJson(String topSpeciesDeltaJson) {
        this.topSpeciesDeltaJson = topSpeciesDeltaJson;
    }

    public String getMoveTrendJson() {
        return moveTrendJson;
    }

    public void setMoveTrendJson(String moveTrendJson) {
        this.moveTrendJson = moveTrendJson;
    }

    public String getWeaknessTrendJson() {
        return weaknessTrendJson;
    }

    public void setWeaknessTrendJson(String weaknessTrendJson) {
        this.weaknessTrendJson = weaknessTrendJson;
    }

    public String getSpeedBucketTrendJson() {
        return speedBucketTrendJson;
    }

    public void setSpeedBucketTrendJson(String speedBucketTrendJson) {
        this.speedBucketTrendJson = speedBucketTrendJson;
    }

    public String getSpeciesHistoryJson() {
        return speciesHistoryJson;
    }

    public void setSpeciesHistoryJson(String speciesHistoryJson) {
        this.speciesHistoryJson = speciesHistoryJson;
    }
}
