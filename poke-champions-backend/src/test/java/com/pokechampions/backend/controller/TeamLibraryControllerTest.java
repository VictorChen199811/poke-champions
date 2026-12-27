package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.service.TeamLibraryService;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.mockito.Mockito.when;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class TeamLibraryControllerTest {
    @Test
    void onlyVerifiedFirebaseIdentityGrantsAccess() {
        var controller = new TeamLibraryController(mock(TeamLibraryService.class), new ObjectMapper());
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

    @Test
    void httpContractPreservesJsonAndRequiresVerifiedToken() throws Exception {
        var json = new ObjectMapper();
        var service = mock(TeamLibraryService.class);
        var mvc = MockMvcBuilders.standaloneSetup(new TeamLibraryController(service, json)).build();
        var book = json.readTree("{\"folders\":[],\"favorites\":[],\"compare\":[]}");
        var request = json.createObjectNode().put("revision", 0).set("book", book);
        when(service.read("u", -1)).thenReturn(new TeamLibraryService.Snapshot(1, book));
        when(service.save("u", request)).thenReturn(1L);
        var attr = FirebaseTokenFilter.ATTR_VERIFIED_UID;
        mvc.perform(get("/api/team-library")).andExpect(status().isUnauthorized());
        mvc.perform(put("/api/team-library").requestAttr(attr, "u").contentType("application/json")
                .content(request.toString())).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(1));
        mvc.perform(get("/api/team-library").requestAttr(attr, "u")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(jsonPath("$.book.folders").isArray()).andExpect(jsonPath("$.book.favorites").isArray());
        mvc.perform(get("/api/team-library?known=1").requestAttr(attr, "u")).andExpect(status().isNoContent());
    }
}
