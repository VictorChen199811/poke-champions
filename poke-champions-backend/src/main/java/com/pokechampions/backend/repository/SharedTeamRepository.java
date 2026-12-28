package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.SharedTeam;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import org.springframework.data.repository.query.Param;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface SharedTeamRepository extends JpaRepository<SharedTeam, Long> {

    Optional<SharedTeam> findByShareCode(String shareCode);

    boolean existsByShareCode(String shareCode);

    boolean existsBySourceKey(String sourceKey);

    List<SharedTeam> findBySourceKeyIn(Collection<String> sourceKeys);

    /** 只更新自動匯入隊伍的內容，不動分享碼、瀏覽數、檢舉數等欄位（避免蓋掉同時發生的瀏覽數累加） */
    @Modifying
    @Query(value = """
            UPDATE shared_team
            SET team_snapshot = CAST(:snapshot AS jsonb),
                preview_pokemon_ids = CAST(:previews AS jsonb),
                updated_at = CURRENT_TIMESTAMP
            WHERE source_key = :sourceKey
            """, nativeQuery = true)
    int updateImportedContent(@Param("sourceKey") String sourceKey, @Param("snapshot") String snapshot,
                              @Param("previews") String previews);

    List<SharedTeam> findByOwnerIdOrderByCreatedAtDesc(Long ownerId);

    String PUBLIC_TEAMS = """
            FROM shared_team t
            WHERE t.is_public AND NOT t.expired AND t.owner_id IS NOT NULL
              AND (:codes = '' OR t.share_code = ANY(string_to_array(:codes, ',')))
              AND (:format = 'all' OR t.battle_format = :format)
              AND (:title = '' OR strpos(lower(t.title), lower(:title)) > 0)
              AND (:members = '[]' OR t.team_snapshot @> CAST(:members AS jsonb))
              AND (:path = '$' OR jsonb_path_exists(t.team_snapshot, CAST(:path AS jsonpath)))
            """;

    @Query(value = "SELECT t.* " + PUBLIC_TEAMS, countQuery = "SELECT COUNT(*) " + PUBLIC_TEAMS, nativeQuery = true)
    Page<SharedTeam> listPublic(@Param("format") String format, @Param("title") String title,
                                @Param("members") String members, @Param("path") String path,
                                @Param("codes") String codes, Pageable pageable);

    @Query("""
            SELECT t.shareCode FROM SharedTeam t WHERE t.shareCode IN :codes
            AND t.isPublic = true AND t.expired = false AND t.owner IS NOT NULL
            """)
    List<String> publicCodes(@Param("codes") List<String> codes);

    @Query("""
            SELECT t FROM SharedTeam t WHERE t.shareCode IN :codes
            AND t.isPublic = true AND t.expired = false AND t.owner IS NOT NULL
            """)
    List<SharedTeam> publicTeams(@Param("codes") List<String> codes);

    long countByIsPublicTrue();
    long countByReportCountGreaterThan(int threshold);
    long countByExpiredTrue();

    @Query("SELECT COALESCE(SUM(t.viewCount), 0) FROM SharedTeam t")
    long sumViewCount();

    @Query(value = "SELECT * FROM shared_team t WHERE " +
           "(CAST(:search AS text) IS NULL OR LOWER(t.share_code) LIKE LOWER(CONCAT('%', CAST(:search AS text), '%')) " +
           "OR LOWER(t.title) LIKE LOWER(CONCAT('%', CAST(:search AS text), '%'))) " +
           "AND (CAST(:filter AS text) = 'all' OR (CAST(:filter AS text) = 'reported' AND t.report_count > 0) " +
           "OR (CAST(:filter AS text) = 'expired' AND t.expired = true))",
           countQuery = "SELECT COUNT(*) FROM shared_team t WHERE " +
           "(CAST(:search AS text) IS NULL OR LOWER(t.share_code) LIKE LOWER(CONCAT('%', CAST(:search AS text), '%')) " +
           "OR LOWER(t.title) LIKE LOWER(CONCAT('%', CAST(:search AS text), '%'))) " +
           "AND (CAST(:filter AS text) = 'all' OR (CAST(:filter AS text) = 'reported' AND t.report_count > 0) " +
           "OR (CAST(:filter AS text) = 'expired' AND t.expired = true))",
           nativeQuery = true)
    Page<SharedTeam> findAllForAdmin(@Param("search") String search,
                                     @Param("filter") String filter,
                                     Pageable pageable);

    @Modifying
    @Query("UPDATE SharedTeam t SET t.viewCount = t.viewCount + 1 WHERE t.shareCode = :shareCode")
    void incrementViewCount(@Param("shareCode") String shareCode);

    @Modifying
    @Query("UPDATE SharedTeam t SET t.reportCount = t.reportCount + 1 WHERE t.shareCode = :shareCode")
    void incrementReportCount(@Param("shareCode") String shareCode);
}
