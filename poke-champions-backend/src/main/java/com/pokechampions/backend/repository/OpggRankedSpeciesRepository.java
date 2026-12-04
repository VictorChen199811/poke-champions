package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.OpggRankedSpecies;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface OpggRankedSpeciesRepository extends JpaRepository<OpggRankedSpecies, Long> {

    Optional<OpggRankedSpecies> findBySnapshotIdAndSpeciesIdIgnoreCase(Long snapshotId, String speciesId);
}
