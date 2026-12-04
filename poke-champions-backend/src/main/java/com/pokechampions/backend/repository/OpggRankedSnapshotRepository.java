package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.OpggRankedSnapshot;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface OpggRankedSnapshotRepository extends JpaRepository<OpggRankedSnapshot, Long> {

    @EntityGraph(attributePaths = "species")
    Optional<OpggRankedSnapshot> findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(String battleMode);

    Optional<OpggRankedSnapshot> findFirstByBattleModeOrderByComputedAtDesc(String battleMode);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update OpggRankedSnapshot s set s.published = false where s.battleMode = :mode and s.published = true")
    int unpublishMode(@Param("mode") String mode);
}
