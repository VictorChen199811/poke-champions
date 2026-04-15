package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.LimitlessTournament;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface LimitlessTournamentRepository extends JpaRepository<LimitlessTournament, Long> {

    Optional<LimitlessTournament> findByTournamentId(String tournamentId);

    Page<LimitlessTournament> findByFormatIgnoreCaseOrderByTournamentDateDesc(String format, Pageable pageable);
}
