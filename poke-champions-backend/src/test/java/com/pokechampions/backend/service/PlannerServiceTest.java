package com.pokechampions.backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class PlannerServiceTest {
    @Autowired PlannerService service;
    @Autowired ObjectMapper mapper;
    private final String owner = UUID.randomUUID().toString();

    private ObjectNode sample() throws Exception {
        return (ObjectNode) mapper.readTree("""
                {"revision":0,"book":{
                  "rivals":[{"id":"r","name":"極速","build":{"p":"garchomp","sp":[0,0,0,0,0,32],"n":[0,0,0,0,1]}}],
                  "goals":[{"id":"g","actor":"cat","rival":"r","kind":"speed",
                    "rules":{"reverse":false,"myRank":1,"foeRank":-1,"myMult":1.5,"foeMult":1}}]}}
                """);
    }

    @Test
    void ownerIsolationAndConditionalReads() throws Exception {
        assertEquals(0, service.read(owner, -1).revision());
        var doc = sample();
        assertEquals(1, service.save(owner, doc));
        assertNull(service.read(owner, 1));
        assertEquals(doc.get("book"), service.read(owner, 0).book());
        assertEquals(0, service.read(owner + "-other", -1).revision());
        assertEquals(1, service.save(owner + "-other", doc));
        doc.put("revision", 1);
        doc.withObject("/book").putArray("rivals");
        doc.withObject("/book").putArray("goals");
        assertEquals(2, service.save(owner, doc));
        assertEquals(0, service.read(owner, 1).book().get("goals").size());
        assertEquals(1, service.read(owner + "-other", -1).book().get("goals").size());
    }

    @Test
    void staleCreateAndStaleUpdateCannotReplaceANewerBook() throws Exception {
        var doc = sample();
        service.save(owner, doc);
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.save(owner, doc)).getStatusCode().value());
        doc.put("revision", 1);
        service.save(owner, doc);
        assertEquals(409, assertThrows(ResponseStatusException.class, () -> service.save(owner, doc)).getStatusCode().value());
        assertEquals(2, service.read(owner, -1).revision());
    }

    @Test
    void rejectsBrokenLinksDuplicateIdsAndMalformedGoals() throws Exception {
        for (var patch : new String[]{"{\"rival\":\"x\"}", "{\"id\":\"r\"}", "{\"kind\":\"survive\"}", "{\"rules\":{}}"}) {
            var doc = sample();
            ((ObjectNode) doc.at("/book/goals/0")).setAll((ObjectNode) mapper.readTree(patch));
            assertEquals(400, assertThrows(ResponseStatusException.class, () -> service.save(owner, doc)).getStatusCode().value());
        }
        assertEquals(0, service.read(owner, -1).revision());
    }
}
