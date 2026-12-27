package com.pokechampions.backend.controller;

import com.pokechampions.backend.config.FirebaseTokenFilter;
import com.pokechampions.backend.service.ReplayService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ReplayControllerTest {
    @Test void privateOperationsRequireVerifiedIdentity() {
        var service=mock(ReplayService.class);
        var controller=new ReplayController(service);
        var request=new MockHttpServletRequest();
        var response=new MockHttpServletResponse();
        controller.noCache(response);
        assertEquals("private, no-store",response.getHeader("Cache-Control"));
        request.setAttribute(FirebaseTokenFilter.ATTR_FIREBASE_UID,"unverified");
        request.setParameter("owner","spoofed");
        assertEquals(401,assertThrows(ResponseStatusException.class,()->controller.list(request)).getStatusCode().value());
        assertThrows(ResponseStatusException.class,()->controller.create(request,null));
        assertThrows(ResponseStatusException.class,()->controller.share(request,"id",new ReplayController.Share(1,true)));
        assertThrows(ResponseStatusException.class,()->controller.load(request,"id"));
        assertThrows(ResponseStatusException.class,()->controller.delete(request,"id",1));
        assertThrows(ResponseStatusException.class,()->controller.link(request,"id",new ReplayController.Link(1,null)));
        verifyNoInteractions(service);
        request.setAttribute(FirebaseTokenFilter.ATTR_VERIFIED_UID,"verified");
        controller.list(request);
        verify(service).list("verified");
    }
}
