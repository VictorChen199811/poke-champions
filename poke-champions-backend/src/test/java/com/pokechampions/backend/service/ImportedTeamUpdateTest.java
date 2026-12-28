package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.repository.SharedTeamRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 對真的 Postgres 執行 updateImportedContent 的原生 SQL */
@SpringBootTest
@Transactional
class ImportedTeamUpdateTest {

    @Autowired SharedTeamRepository teams;
    @Autowired EntityManager em;
    @Autowired ObjectMapper mapper;

    @Test
    void replacesContentButKeepsShareCodeAndCounters() throws Exception {
        String unique = UUID.randomUUID().toString();
        AppUser owner = new AppUser();
        owner.setFirebaseUid(unique);
        em.persist(owner);
        SharedTeam team = new SharedTeam();
        team.setOwner(owner);
        team.setTitle("Cup");
        team.setShareCode(unique.substring(0, 8));
        team.setSourceKey("limitless:" + unique + ":alice");
        team.setTeamSnapshot("[]");
        team.setViewCount(7);
        em.persist(team);
        em.flush();

        assertEquals(1, teams.updateImportedContent(team.getSourceKey(),
                "[{\"nature\":\"timid\"}]", "[{\"apiName\":\"incineroar\"}]"));
        em.clear();

        SharedTeam after = teams.findBySourceKeyIn(List.of(team.getSourceKey())).get(0);
        assertEquals("timid", mapper.readTree(after.getTeamSnapshot()).at("/0/nature").asText());
        assertEquals("incineroar", mapper.readTree(after.getPreviewPokemonIds()).at("/0/apiName").asText());
        assertEquals(team.getShareCode(), after.getShareCode());
        assertEquals("Cup", after.getTitle());
        assertEquals(7, after.getViewCount());
    }
}
