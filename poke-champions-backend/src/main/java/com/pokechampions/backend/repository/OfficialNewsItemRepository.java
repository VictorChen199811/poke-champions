package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.OfficialNewsItem;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface OfficialNewsItemRepository extends JpaRepository<OfficialNewsItem, Long> {

    Optional<OfficialNewsItem> findBySourceUrl(String sourceUrl);

    @Query("""
            select n from OfficialNewsItem n
            where n.active = true
            and (:locale is null or n.locale = :locale)
            and (
                n.sourceUrl like '%/news/page/%'
                or n.sourceUrl like '%pokemon-home.com/%/page/%'
            )
            order by coalesce(n.publishedAt, n.fetchedAt) desc, n.id desc
            """)
    List<OfficialNewsItem> findLatest(@Param("locale") String locale, Pageable pageable);
}
