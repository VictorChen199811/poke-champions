package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.service.BattleLogService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class BattleLogControllerTest {
    @Test
    void onlyVerifiedFirebaseIdentityGrantsAccess() {
        var controller = new BattleLogController(mock(BattleLogService.class));
        var request = new MockHttpServletRequest();
        var response = new MockHttpServletResponse();
        request.setAttribute(FirebaseTokenFilter.ATTR_FIREBASE_UID, "dev-only");
        request.setParameter("owner", "not-an-identity");
        assertEquals(401, assertThrows(ResponseStatusException.class,
                () -> controller.requireLogin(request, response)).getStatusCode().value());
        request.setAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID, "verified");
        controller.requireLogin(request, response);
        assertEquals("private, no-store", response.getHeader("Cache-Control"));
    }
}
