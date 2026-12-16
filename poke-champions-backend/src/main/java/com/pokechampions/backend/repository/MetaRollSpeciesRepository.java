package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.MetaRollSpecies;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface MetaRollSpeciesRepository extends JpaRepository<MetaRollSpecies, Long> {

    /** 最新一次擷取的任一列，用來判斷目前賽季與資料時間。 */
    Optional<MetaRollSpecies> findFirstByOrderByCapturedAtDescIdDesc();

    List<MetaRollSpecies> findBySeasonAndSpeciesIdIgnoreCase(String season, String speciesId);

    List<MetaRollSpecies> findBySeasonAndSourceIdIgnoreCase(String season, String sourceId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from MetaRollSpecies s where s.season = :season")
    int deleteBySeason(@Param("season") String season);
}
