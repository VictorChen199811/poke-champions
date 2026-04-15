package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * Limitless Play 賽事主檔（依 API tournament id 唯一）。
 */
@Entity
@Table(name = "limitless_tournament", indexes = {
        @Index(name = "idx_lt_format_date", columnList = "format, tournament_date")
})
public class LimitlessTournament {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** API 字串 id，如 69dd433578b359b789d61615 */
    @Column(nullable = false, unique = true, length = 32)
    private String tournamentId;

    @Column(nullable = false, length = 16)
    private String game;

    @Column(nullable = false, length = 32)
    private String format;

    @Column(nullable = false, length = 512)
    private String name;

    @Column(name = "tournament_date")
    private Instant tournamentDate;

    private Integer players;

    private Integer organizerId;

    /** 是否要求／有隊伍表登錄 */
    private Boolean decklists;

    /** 最近一次成功寫入 standings 的時間 */
    private Instant syncedStandingsAt;

    private Instant updatedAt;

    public LimitlessTournament() {}

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getTournamentId() {
        return tournamentId;
    }

    public void setTournamentId(String tournamentId) {
        this.tournamentId = tournamentId;
    }

    public String getGame() {
        return game;
    }

    public void setGame(String game) {
        this.game = game;
    }

    public String getFormat() {
        return format;
    }

    public void setFormat(String format) {
        this.format = format;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public Instant getTournamentDate() {
        return tournamentDate;
    }

    public void setTournamentDate(Instant tournamentDate) {
        this.tournamentDate = tournamentDate;
    }

    public Integer getPlayers() {
        return players;
    }

    public void setPlayers(Integer players) {
        this.players = players;
    }

    public Integer getOrganizerId() {
        return organizerId;
    }

    public void setOrganizerId(Integer organizerId) {
        this.organizerId = organizerId;
    }

    public Boolean getDecklists() {
        return decklists;
    }

    public void setDecklists(Boolean decklists) {
        this.decklists = decklists;
    }

    public Instant getSyncedStandingsAt() {
        return syncedStandingsAt;
    }

    public void setSyncedStandingsAt(Instant syncedStandingsAt) {
        this.syncedStandingsAt = syncedStandingsAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
