package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.VgcMetaSnapshot;
import com.pokechampions.backend.repository.VgcMetaSnapshotRepository;
import org.hibernate.Hibernate;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

/**
 * 讀取 VGC 聚合快照：避免單一 SQL 對多個 {@code OneToMany} 做 JOIN（笛卡爾積導致 PG 寫爆 pgsql_tmp）。
 */
@Service
public class VgcMetaSnapshotQueryService {

    private final VgcMetaSnapshotRepository snapshotRepository;

    public VgcMetaSnapshotQueryService(VgcMetaSnapshotRepository snapshotRepository) {
        this.snapshotRepository = snapshotRepository;
    }

    /**
     * 先取最新 snapshot id，再以數條簡單 SELECT 載入各子集合（同一讀取交易中）。
     */
    @Transactional(readOnly = true)
    public Optional<VgcMetaSnapshot> loadLatestFullyInitialized(String format) {
        List<Long> ids = snapshotRepository.findSnapshotIdsByFormatOrderByComputedAtDesc(
                format, PageRequest.of(0, 1));
        if (ids.isEmpty()) {
            return Optional.empty();
        }
        Optional<VgcMetaSnapshot> opt = snapshotRepository.findById(ids.getFirst());
        if (opt.isEmpty()) {
            return Optional.empty();
        }
        VgcMetaSnapshot s = opt.get();
        Hibernate.initialize(s.getSpeciesBring());
        Hibernate.initialize(s.getSpeciesMoves());
        Hibernate.initialize(s.getSpeciesItems());
        Hibernate.initialize(s.getGlobalItems());
        Hibernate.initialize(s.getSpeciesTeammates());
        Hibernate.initialize(s.getSpeciesAbilities());
        return Optional.of(s);
    }
}
