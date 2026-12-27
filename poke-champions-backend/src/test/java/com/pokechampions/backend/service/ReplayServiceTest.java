package com.pokechampions.backend.service;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class ReplayServiceTest {
    @Autowired ReplayService service;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    final String owner=UUID.randomUUID().toString();
    final String other=owner+"2";

    ReplayService.Draft draft() throws Exception {
        ObjectNode trace=(ObjectNode)json.readTree("""
                {"v":1,"turns":[{"start":[0,1,2,3],"ready":[0,1,2,3],"active":[0,1,2,3],"before":[100,100,100,100],
                "hp":[100,100,80,100],"status":["","","burn",""],"alive":[2,2],"roll":7,
                "actions":[{"i":0,"suggested":false,"speed":123,"move":{"displayName":"Tackle","chineseName":"","japaneseName":""},
                "hits":[{"j":2,"damage":20,"ko":false,"reason":""}],"reason":""}],"effects":[],"fields":[]}]}
                """);
        var roster=trace.putArray("roster");
        for (int i=0;i<4;i++) roster.addObject().put("side",i/2).put("hp",100).put("apiName","mon-"+i)
                .put("formId","").put("mega",false).put("nationalDexNumber",i+1)
                .put("chineseName","").put("displayName","A").put("japaneseName","");
        return new ReplayService.Draft("r1","Private title",1234,trace);
    }

    long revision() { return service.list(owner).getFirst().revision(); }

    @Test void privateBranchesRoundTripWithoutLeakingIntoLinksOrIndex() throws Exception {
        var d=draft();
        var trace=(ObjectNode)d.replay();
        var publicOnly=trace.deepCopy();
        ObjectNode lab=(ObjectNode)json.readTree("""
                {"v":1,"rule":"room","fork":0,"line":1,"builds":[],"steps":[],"other":[]}
                """);
        var builds=lab.withArray("builds");
        for (int i=0;i<4;i++) builds.add(json.readTree("""
                {"base":[70,80,90,80,90,70],"points":[2,32,0,0,0,32],"types":["ground"],
                 "ability":"private-ability","item":"private-item","nature":"jolly","source":"team","moves":[]}
                """));
        var step=json.readTree("""
                {"roll":7,"seats":[[-1,"",false,-1,"tackle",2],[-1,"",false,-1,"",2],
                 [-1,"",false,-1,"",1],[-1,"",false,-1,"",1]]}
                """);
        lab.withArray("steps").add(step);
        lab.withArray("other").add(step.deepCopy());
        trace.set("lab",lab);
        service.create(owner,d);
        assertEquals(trace,service.load(owner,d.id()));
        service.share(owner,d.id(),revision(),true);
        var rows=service.list(owner);
        assertFalse(json.writeValueAsString(rows).contains("private-item"));
        assertEquals(publicOnly,service.shared(rows.getFirst().shareCode()));
        assertThrows(ResponseStatusException.class,()->service.load(other,d.id()));
        lab.put("fork",1);
        assertThrows(ResponseStatusException.class,()->ReplaySnapshot.validate(trace));
        lab.put("fork",0);
        lab.put("extra","note");
        assertThrows(ResponseStatusException.class,()->ReplaySnapshot.validate(trace));
    }

    @Test void staleDeviceCannotModifyReimportedCopy() throws Exception {
        var draft=draft();
        service.create(owner,draft);
        long old=revision();
        service.delete(owner,"r1",old);
        service.create(owner,draft);
        assertThrows(ResponseStatusException.class,()->service.share(owner,"r1",old,true));
        assertThrows(ResponseStatusException.class,()->service.delete(owner,"r1",old));
    }

    @Test void privateByDefaultAndRevocable() throws Exception {
        var draft=draft();
        service.create(owner,draft);
        long initial=revision();
        assertTrue(service.list(other).isEmpty());
        assertThrows(ResponseStatusException.class,()->service.load(other,"r1"));
        assertThrows(ResponseStatusException.class,()->service.share(other,"r1",initial,true));
        assertEquals(draft.replay(),service.load(owner,"r1"));
        assertNull(service.list(owner).getFirst().shareCode());
        service.share(owner,"r1",initial,true);
        var code=service.list(owner).getFirst().shareCode();
        assertEquals(draft.replay(),service.shared(code));
        assertThrows(ResponseStatusException.class,()->service.delete(owner,"r1",initial));
        service.share(owner,"r1",revision(),false);
        assertThrows(ResponseStatusException.class,()->service.shared(code));
        service.share(owner,"r1",revision(),true);
        var newCode=service.list(owner).getFirst().shareCode();
        assertNotEquals(code,newCode);
        service.delete(owner,"r1",revision());
        assertThrows(ResponseStatusException.class,()->service.shared(newCode));
        assertTrue(service.list(owner).isEmpty());
    }

    @Test void validatesOwnershipAndFormatForLinks() throws Exception {
        service.create(owner,draft());
        service.create(other,draft());
        db.update("INSERT INTO battle_log_clock VALUES (?,2)",owner);
        db.update("INSERT INTO battle_log_entry VALUES (?,?,?,?)",owner,"b",1,"{\"format\":\"doubles\"}");
        db.update("INSERT INTO battle_log_entry VALUES (?,?,?,?)",owner,"s",2,"{\"format\":\"singles\"}");
        assertThrows(ResponseStatusException.class,()->service.link(other,"r1",service.list(other).getFirst().revision(),"b"));
        assertThrows(ResponseStatusException.class,()->service.link(owner,"r1",revision(),"s"));
        service.link(owner,"r1",revision(),"b");
        assertEquals("b",service.list(owner).getFirst().battleId());
        service.link(owner,"r1",revision(),null);
        assertNull(service.list(owner).getFirst().battleId());
    }

    @Test void roundTripWithApplicationSerializer() throws Exception {
        var body=draft();
        var decoded=json.readValue(json.writeValueAsBytes(body),ReplayService.Draft.class);
        service.create(owner,decoded);
        assertEquals(body.replay(),service.load(owner,body.id()));
        assertFalse(json.valueToTree(service.list(owner)).get(0).has("replay"));
    }

    @Test void rejectsUnexpectedPrivateFieldsAndInvalidSlots() throws Exception {
        var d=draft();
        var trace=(ObjectNode)d.replay();
        trace.put("note","private");
        assertThrows(ResponseStatusException.class,()->service.create(owner,d));
        trace.remove("note");
        ((ObjectNode)trace.at("/turns/0/actions/0/hits/0")).put("j",10);
        assertThrows(ResponseStatusException.class,()->service.create(owner,d));
        assertTrue(service.list(owner).isEmpty());
    }
}
