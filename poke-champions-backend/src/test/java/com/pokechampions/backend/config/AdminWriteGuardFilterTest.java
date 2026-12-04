package com.pokechampions.backend.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class AdminWriteGuardFilterTest {

    private final AdminTokenService tokens = new AdminTokenService("test-admin-password");
    private final AdminWriteGuardFilter filter = new AdminWriteGuardFilter(tokens);

    private MockHttpServletResponse run(String method, String path, String auth) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest(method, path);
        if (auth != null) req.addHeader("Authorization", auth);
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, new MockFilterChain());
        return res;
    }

    @Test
    void rosterWriteWithoutTokenIsRejected() throws Exception {
        assertEquals(401, run("POST", "/api/roster/official/jobs", null).getStatus());
        assertEquals(401, run("POST", "/api/roster/sync-stats", "Bearer not-a-token").getStatus());
    }

    @Test
    void rosterWriteWithAdminTokenPasses() throws Exception {
        String auth = "Bearer " + tokens.generateToken();
        assertEquals(200, run("POST", "/api/roster/official/jobs", auth).getStatus());
    }

    @Test
    void publicReadsAreNotAffected() throws Exception {
        assertEquals(200, run("GET", "/api/roster/pokemon", null).getStatus());
        assertEquals(200, run("POST", "/api/meta/vgc/species-batch", null).getStatus());
        assertEquals(200, run("POST", "/api/meta/ranked/species-batch", null).getStatus());
        assertEquals(200, run("POST", "/api/teams", null).getStatus());
        assertEquals(200, run("POST", "/api/internal/scheduler/opgg/run", null).getStatus());
    }

    @Test
    void otherSyncEndpointsAreProtected() throws Exception {
        for (String p : AdminWriteGuardFilter.PROTECTED_EXACT_POST_PATHS) {
            assertEquals(401, run("POST", p, null).getStatus(), p);
        }
    }

    @Test
    void unconfiguredAdminReturns503() throws Exception {
        AdminWriteGuardFilter f = new AdminWriteGuardFilter(new AdminTokenService(""));
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/roster/sync-items");
        MockHttpServletResponse res = new MockHttpServletResponse();
        f.doFilter(req, res, new MockFilterChain());
        assertEquals(503, res.getStatus());
    }

    @Test
    void expiredAndForeignTokensFail() {
        long old = System.currentTimeMillis() - AdminTokenService.TOKEN_TTL_MS - 1000;
        assertFalse(tokens.verifyToken(tokens.generateToken(old)));
        assertFalse(new AdminTokenService("other-password").verifyToken(tokens.generateToken()));
        assertTrue(tokens.verifyToken(tokens.generateToken()));
    }

    @Test
    void requiresAdminMatrix() {
        assertTrue(AdminWriteGuardFilter.requiresAdmin("DELETE", "/api/roster/pokemon/x/moves/y"));
        assertTrue(AdminWriteGuardFilter.requiresAdmin("post", "/api/roster/scrape/"));
        assertFalse(AdminWriteGuardFilter.requiresAdmin("OPTIONS", "/api/roster/scrape"));
        assertFalse(AdminWriteGuardFilter.requiresAdmin("GET", "/api/meta/vgc/run-full"));
    }
}
