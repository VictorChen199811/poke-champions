package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.PlakoroChipEntry;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PlakoroChipEntryRepository extends JpaRepository<PlakoroChipEntry, Long> {
    List<PlakoroChipEntry> findAllByOrderBySortOrderAscIdAsc();
}
