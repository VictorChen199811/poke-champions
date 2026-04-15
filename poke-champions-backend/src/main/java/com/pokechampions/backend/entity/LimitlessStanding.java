package com.pokechampions.backend.entity;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * 單一賽事內一位選手的登錄資料（decklist JSON）。
 */
@Entity
@Table(name = "limitless_standing", uniqueConstraints = {
        @UniqueConstraint(name = "uk_ls_tournament_player", columnNames = {"tournament_fk", "player_name"})
})
public class LimitlessStanding {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "tournament_fk", nullable = false)
    private LimitlessTournament tournament;

    /** Limitless player id（使用者名稱鍵） */
    @Column(name = "player_name", nullable = false, length = 128)
    private String playerName;

    /** 最終名次（欄位名避免使用 PostgreSQL 保留字 placing） */
    @Column(name = "tournament_placing")
    private Integer tournamentPlacing;

    /** 總戰績（W-L-T） */
    private Integer wins;

    private Integer losses;

    private Integer ties;

    @Column(columnDefinition = "TEXT")
    private String decklistJson;

    private Instant ingestedAt;

    public LimitlessStanding() {}

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public LimitlessTournament getTournament() {
        return tournament;
    }

    public void setTournament(LimitlessTournament tournament) {
        this.tournament = tournament;
    }

    public String getPlayerName() {
        return playerName;
    }

    public void setPlayerName(String playerName) {
        this.playerName = playerName;
    }

    public Integer getTournamentPlacing() {
        return tournamentPlacing;
    }

    public void setTournamentPlacing(Integer tournamentPlacing) {
        this.tournamentPlacing = tournamentPlacing;
    }

    public Integer getWins() {
        return wins;
    }

    public void setWins(Integer wins) {
        this.wins = wins;
    }

    public Integer getLosses() {
        return losses;
    }

    public void setLosses(Integer losses) {
        this.losses = losses;
    }

    public Integer getTies() {
        return ties;
    }

    public void setTies(Integer ties) {
        this.ties = ties;
    }

    public String getDecklistJson() {
        return decklistJson;
    }

    public void setDecklistJson(String decklistJson) {
        this.decklistJson = decklistJson;
    }

    public Instant getIngestedAt() {
        return ingestedAt;
    }

    public void setIngestedAt(Instant ingestedAt) {
        this.ingestedAt = ingestedAt;
    }
}
