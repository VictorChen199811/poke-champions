package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pokechampions.backend.controller.TeamShareController;
import com.pokechampions.backend.entity.AppUser;
import com.pokechampions.backend.entity.SharedTeam;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class TeamLibraryServiceTest {
    @Autowired TeamLibraryService service;
    @Autowired TeamShareController teams;
    @Autowired ObjectMapper mapper;
    @Autowired EntityManager em;
    private final String owner = UUID.randomUUID().toString();

    private ObjectNode sample() throws Exception {
        return (ObjectNode) mapper.readTree("""
                {"revision":0,"book":{"folders":[{"id":"f","name":"雨天"}],
                "favorites":[{"code":"Rain1234","folder":"f"}],"compare":["Rain1234","Other"]}}
                """);
    }

    @Test
    void accountIsolationAndConcurrentDevices() throws Exception {
        var doc = sample();
        assertEquals(0, service.read(owner, -1).revision());
        assertEquals(1, service.save(owner, doc));
        assertNull(service.read(owner, 1));
        assertEquals(doc.get("book"), service.read(owner, 0).book());
        assertEquals(0, service.read(owner + "-other", -1).revision());
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.save(owner, doc)).getStatusCode().value());
        doc.put("revision", 1);
        assertEquals(2, service.save(owner, doc));
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.save(owner, doc)).getStatusCode().value());
    }

    @Test
    void rejectsInvalidOrDuplicatedReferencesAndExtraData() throws Exception {
        var book = (ObjectNode) sample().get("book");
        for (var invalid : List.of(
                book.deepCopy().put("teamSnapshot", 1),
                book.deepCopy().put("folders", ""),
                book.deepCopy().set("folders", mapper.readTree("[]")),
                book.deepCopy().set("compare", mapper.readTree("[\"a\",\"b\",\"c\",\"d\"]")),
                book.deepCopy().set("compare", mapper.readTree("[\"a\",\"a\"]")),
                book.deepCopy().set("compare", mapper.readTree("[\"x,y\"]")),
                book.deepCopy().set("favorites", mapper.readTree("[{\"code\":\"x\",\"folder\":\"z\"}]")))) {
            var input = sample();
            input.set("book", invalid);
            assertEquals(400, assertThrows(ResponseStatusException.class, () -> service.save(owner, input)).getStatusCode().value());
        }
    }

    @Test
    void lookupUsesCurrentVisibilityWithoutIncreasingViews() {
        var user = new AppUser();
        user.setFirebaseUid(owner);
        em.persist(user);
        var team = new SharedTeam();
        team.setOwner(user);
        team.setTitle("Rain");
        team.setShareCode(owner.substring(0, 8));
        team.setTeamSnapshot("[]");
        em.persist(team);
        em.flush();
        var codes = List.of(team.getShareCode(), "notfound");
        var result = (Map<?,?>) teams.selection(codes,"latest","all",0,10,"rai","","").getBody();
        assertEquals(1L, result.get("totalElements"));
        assertEquals(List.of("notfound"), result.get("unavailable"));
        assertEquals(1, ((List<?>)teams.compare(codes).getBody()).size());
        assertEquals(0, team.getViewCount());
        team.setPublic(false);
        em.flush();
        assertEquals(List.of(), teams.compare(codes).getBody());
        team.setPublic(true);
        team.setExpired(true);
        em.flush();
        assertEquals(List.of(), teams.compare(codes).getBody());
        assertEquals(codes, ((Map<?,?>)teams.selection(codes,"latest","all",0,10,"","","").getBody()).get("unavailable"));
        assertEquals(400, teams.compare(List.of("a","b","c","d")).getStatusCode().value());
        assertEquals(400, teams.selection(List.of(),"latest","all",0,12,"","","").getStatusCode().value());
    }
}
