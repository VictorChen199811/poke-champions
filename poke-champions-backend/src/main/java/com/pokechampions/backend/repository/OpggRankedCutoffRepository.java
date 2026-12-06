package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.OpggRankedCutoff;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface OpggRankedCutoffRepository extends JpaRepository<OpggRankedCutoff, Long> {

    Optional<OpggRankedCutoff> findByBattleModeAndSeason(String battleMode, String season);

    Optional<OpggRankedCutoff> findFirstByBattleModeOrderByFetchedAtDesc(String battleMode);
}
