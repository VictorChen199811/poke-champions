package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.VgcMetaSnapshot;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface VgcMetaSnapshotRepository extends JpaRepository<VgcMetaSnapshot, Long> {

    /** 僅查 id + LIMIT（由呼叫端再 {@code findById} 並分批初始化子集合）。 */
    @Query("select s.id from VgcMetaSnapshot s where s.format = :format order by s.computedAt desc")
    List<Long> findSnapshotIdsByFormatOrderByComputedAtDesc(@Param("format") String format, Pageable pageable);

    List<VgcMetaSnapshot> findByFormatOrderByComputedAtDesc(String format);
}
