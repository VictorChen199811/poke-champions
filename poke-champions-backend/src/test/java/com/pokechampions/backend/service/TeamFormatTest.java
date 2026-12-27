package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.SharedTeam;
import com.pokechampions.backend.controller.TeamShareController;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import java.util.UUID;
import java.util.Map;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class TeamFormatTest {
    @Autowired EntityManager em;
    @Autowired TeamShareService service;
    @Autowired TeamShareController controller;

    @Test
    void formatFiltersBeforeCountingSortingAndPaging() {
        var owner = new AppUser();
        owner.setFirebaseUid(UUID.randomUUID().toString());
        em.persist(owner);
        long total = service.listPublic("latest", "all", 0, 1).getTotalElements();
        long singles = service.listPublic("latest", "singles", 0, 1).getTotalElements();
        long doubles = service.listPublic("latest", "doubles", 0, 1).getTotalElements();
        for (int i = 0; i < 6; i++) {
            var team = new SharedTeam();
            team.setOwner(owner);
            team.setShareCode(UUID.randomUUID().toString().substring(0, 10));
            team.setTitle("test-" + i);
            team.setTeamSnapshot("[]");
            team.setBattleFormat(i % 2 == 0 ? "singles" : "doubles");
            team.setViewCount(Integer.MAX_VALUE - 10 + i);
            team.setPublic(i != 4);
            team.setExpired(i == 5);
            em.persist(team);
        }
        em.flush();
        assertEquals(total + 4, service.listPublic("latest", "all", 0, 1).getTotalElements());
        var first = service.listPublic("popular", "singles", 0, 1);
        assertEquals(singles + 2, first.getTotalElements());
        assertEquals("test-2", first.getContent().getFirst().getTitle());
        assertEquals("test-0", service.listPublic("popular", "singles", 1, 1).getContent().getFirst().getTitle());
        var other = service.listPublic("popular", "doubles", 0, 1);
        assertEquals(doubles + 2, other.getTotalElements());
        assertEquals("test-3", other.getContent().getFirst().getTitle());
        assertEquals(400, controller.list("latest", "invalid", 0, 12, "", "", "").getStatusCode().value());
    }

    @Test
    void combinedSearchMatchesSavedSlotsAndTagsBeforePagination() {
        AppUser owner = new AppUser();
        owner.setFirebaseUid(UUID.randomUUID().toString());
        em.persist(owner);
        String snapshot = """
                [{"pokemon":{"apiName":"pelipper"},"moves":[null,{"name":"tailwind"}],"ability":{"name":"drizzle"}},
                 {"pokemon":{"apiName":"raichu-alola"},"ability":{"name":"surge-surfer"},"moves":[{"name":"volt-switch"}]},
                 {"pokemon":null,"moves":[{"name":"trick-room"}]}]
                """;
        for (int i = 0; i < 6; i++) {
            SharedTeam team = new SharedTeam();
            team.setOwner(owner);
            team.setShareCode(UUID.randomUUID().toString().substring(0, 10));
            team.setTitle("Rain 100%_晴" + i);
            team.setTeamSnapshot(i == 5 ? "[]" : snapshot);
            team.setBattleFormat(i == 4 ? "singles" : "doubles");
            team.setPublic(i != 2);
            team.setExpired(i == 3);
            team.setViewCount(i);
            em.persist(team);
        }
        em.flush();
        var names = List.of("raichu-alola","pelipper");
        var page = service.listPublic("popular","doubles",1,1,"rAin 100%_晴",names,TeamTactic.RAIN);
        assertEquals(2, page.getTotalElements());
        assertEquals("Rain 100%_晴0",page.getContent().getFirst().getTitle());
        assertEquals(0, service.listPublic("popular","all",0,12,"Rain 100%_晴",List.of("raichu"),null).getTotalElements());
        assertEquals(0, service.listPublic("latest","all",0,12,"Rain 100%_晴",names,TeamTactic.TRICK_ROOM).getTotalElements());
        assertEquals(0, service.listPublic("latest","all",0,12,"Rain %_晴",names,null).getTotalElements());
        var response = controller.list("latest","all",0,12," Rain 100%_晴 ","pelipper,raichu-alola","tailwind");
        var items = (List<?>) ((Map<?,?>) response.getBody()).get("content");
        assertEquals(3, items.size());
        for (Object row : items) {
            assertEquals(List.of("tailwind","rain","pivot"), ((Map<?,?>) row).get("tactics"));
            assertFalse(((Map<?,?>) row).containsKey("teamSnapshot"));
        }
        assertEquals(400, controller.list("latest","all",0,12,"","a,b,c,d,e,f,g","").getStatusCode().value());
        assertEquals(400, controller.list("latest","all",0,12,"","","unknown").getStatusCode().value());
        assertEquals(400, controller.list("latest","all",0,12,"","a,a%","").getStatusCode().value());
    }
}
