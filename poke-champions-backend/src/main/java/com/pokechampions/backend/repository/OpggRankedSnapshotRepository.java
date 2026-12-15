package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.OpggRankedSnapshot;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.List;
import java.time.Instant;

public interface OpggRankedSnapshotRepository extends JpaRepository<OpggRankedSnapshot, Long> {

    @EntityGraph(attributePaths = "species")
    Optional<OpggRankedSnapshot> findFirstByBattleModeAndPublishedTrueOrderByComputedAtDesc(String battleMode);

    Optional<OpggRankedSnapshot> findFirstByBattleModeOrderByComputedAtDesc(String battleMode);

    /** 每週變化比較的基準快照：同模式、同來源、在指定時間（含）之前最新的一筆。 */
    @EntityGraph(attributePaths = "species")
    Optional<OpggRankedSnapshot> findFirstByBattleModeAndSourceAndComputedAtLessThanEqualOrderByComputedAtDesc(
            String battleMode, String source, Instant cutoff);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update OpggRankedSnapshot s set s.published = false where s.battleMode = :mode and s.published = true")
    int unpublishMode(@Param("mode") String mode);

    /** 保留期限外、已下架的快照（依來源），用於定期清除。 */
    List<OpggRankedSnapshot> findBySourceAndPublishedFalseAndComputedAtBefore(String source, Instant cutoff);
}
