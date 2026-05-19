package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "official_news_item", indexes = {
        @Index(name = "idx_official_news_locale_published", columnList = "locale,publishedAt"),
        @Index(name = "idx_official_news_source_published", columnList = "source,publishedAt")
}, uniqueConstraints = {
        @UniqueConstraint(name = "uk_official_news_source_url", columnNames = {"sourceUrl"})
})
public class OfficialNewsItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 64)
    private String source;

    @Column(nullable = false, length = 32)
    private String locale;

    @Column(nullable = false, length = 300)
    private String title;

    @Column(length = 1000)
    private String summary;

    @Column(nullable = false, length = 500)
    private String sourceUrl;

    @Column(length = 120)
    private String category;

    private Instant publishedAt;

    @Column(length = 120)
    private String publishedAtText;

    @Column(nullable = false, length = 64)
    private String contentHash;

    @Column(nullable = false)
    private Instant fetchedAt;

    @Column(nullable = false)
    private boolean active = true;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getSource() {
        return source;
    }

    public void setSource(String source) {
        this.source = source;
    }

    public String getLocale() {
        return locale;
    }

    public void setLocale(String locale) {
        this.locale = locale;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getSummary() {
        return summary;
    }

    public void setSummary(String summary) {
        this.summary = summary;
    }

    public String getSourceUrl() {
        return sourceUrl;
    }

    public void setSourceUrl(String sourceUrl) {
        this.sourceUrl = sourceUrl;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public Instant getPublishedAt() {
        return publishedAt;
    }

    public void setPublishedAt(Instant publishedAt) {
        this.publishedAt = publishedAt;
    }

    public String getPublishedAtText() {
        return publishedAtText;
    }

    public void setPublishedAtText(String publishedAtText) {
        this.publishedAtText = publishedAtText;
    }

    public String getContentHash() {
        return contentHash;
    }

    public void setContentHash(String contentHash) {
        this.contentHash = contentHash;
    }

    public Instant getFetchedAt() {
        return fetchedAt;
    }

    public void setFetchedAt(Instant fetchedAt) {
        this.fetchedAt = fetchedAt;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }
}
