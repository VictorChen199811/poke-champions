package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.LimitlessStanding;
import com.pokechampions.backend.entity.LimitlessTournament;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface LimitlessStandingRepository extends JpaRepository<LimitlessStanding, Long> {

    Optional<LimitlessStanding> findByTournamentAndPlayerName(LimitlessTournament tournament, String playerName);

    @Query("""
            select s from LimitlessStanding s
            join fetch s.tournament t
            where t.format = :format
            and t.decklists = true
            and t.tournamentDate >= :from
            """)
    List<LimitlessStanding> findForAggregation(@Param("format") String format, @Param("from") Instant from);

    @Query("""
            select s from LimitlessStanding s
            join fetch s.tournament t
            where t.format = :format
            and t.decklists = true
            and t.tournamentDate >= :from
            and t.tournamentDate < :to
            """)
    List<LimitlessStanding> findForAggregationWindow(@Param("format") String format,
                                                     @Param("from") Instant from,
                                                     @Param("to") Instant to);

    @Query("""
            select s from LimitlessStanding s
            where s.tournament = :tournament
            order by
            case when s.tournamentPlacing is null then 1 else 0 end,
            s.tournamentPlacing asc,
            s.playerName asc
            """)
    List<LimitlessStanding> findStandingsForTournament(@Param("tournament") LimitlessTournament tournament);
}
