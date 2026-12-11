package com.pokechampions.backend.plakoro;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pokechampions.backend.config.AdminTokenService;
import com.pokechampions.backend.controller.PlakoroAdminController;
import com.pokechampions.backend.controller.PlakoroPublicController;
import com.pokechampions.backend.entity.PlakoroChipEntry;
import com.pokechampions.backend.repository.PlakoroChipEntryRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.io.File;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 經過真正的 HTTP 訊息轉換器（Spring Boot 4 用 Jackson 3）存入與讀出晶片資料。
 * 2026-12-11 正式站第一次存檔回 500：controller 用 Jackson 2 的 JsonNode 收請求本文，Jackson 3 無法建立。
 */
class PlakoroChipControllerTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private static void set(Object target, String name, Object value) throws Exception {
        Field f = target.getClass().getDeclaredField(name);
        f.setAccessible(true);
        f.set(target, value);
    }

    @Test
    void firstSaveThenReadBackThroughHttp() throws Exception {
        List<PlakoroChipEntry> rows = new ArrayList<>();
        PlakoroChipEntryRepository repo = mock(PlakoroChipEntryRepository.class);
        when(repo.findAll()).thenAnswer(i -> new ArrayList<>(rows));
        when(repo.findAllByOrderBySortOrderAscIdAsc()).thenAnswer(i -> rows.stream()
                .sorted(Comparator.comparingInt(PlakoroChipEntry::getSortOrder)).toList());
        when(repo.saveAll(anyList())).thenAnswer(i -> {
            List<PlakoroChipEntry> saved = i.getArgument(0);
            for (PlakoroChipEntry r : saved) {
                set(r, "updatedAt", Instant.now());
                if (!rows.contains(r)) rows.add(r);
            }
            return saved;
        });
        PlakoroChipService service = new PlakoroChipService(repo, mapper);
        AdminTokenService token = mock(AdminTokenService.class);
        when(token.isConfigured()).thenReturn(true);
        when(token.verifyAuthorizationHeader(any())).thenReturn(true);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(
                new PlakoroAdminController(token, null, service), new PlakoroPublicController(service)).build();

        mvc.perform(get("/api/plakoro/chips")).andExpect(status().isNoContent());
        mvc.perform(get("/api/admin/plakoro/chips").header("Authorization", "Bearer x"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.empty").value(true));

        String body = Files.readString(new File("../plakoro-battle/src/data/chips.json").toPath());
        mvc.perform(put("/api/admin/plakoro/chips").header("Authorization", "Bearer x")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.added").value(rows.size()));

        String out = mvc.perform(get("/api/plakoro/chips")).andExpect(status().isOk())
                .andExpect(jsonPath("$.products.st01.fixed.convex[0]").value("grass"))
                .andReturn().getResponse().getContentAsString();
        assertEquals(mapper.readTree(body).get("products"), mapper.readTree(out).get("products"));
        assertEquals(mapper.readTree(body).get("randomPacks"), mapper.readTree(out).get("randomPacks"));
    }
}
