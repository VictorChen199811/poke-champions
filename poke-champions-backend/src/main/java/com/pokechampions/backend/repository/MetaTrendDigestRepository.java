package com.pokechampions.backend.repository;

import com.pokechampions.backend.entity.MetaTrendDigest;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface MetaTrendDigestRepository extends JpaRepository<MetaTrendDigest, Long> {

    Optional<MetaTrendDigest> findFirstByFormatOrderByGeneratedAtDesc(String format);
}
