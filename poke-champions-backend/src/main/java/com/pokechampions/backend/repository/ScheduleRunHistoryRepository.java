package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.ScheduleRunHistory;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ScheduleRunHistoryRepository extends JpaRepository<ScheduleRunHistory, Long> {
    List<ScheduleRunHistory> findAllByOrderByStartedAtDesc(Pageable pageable);
}
