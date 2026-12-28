package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.HeldItem;
import com.pokechampions.backend.entity.Move;
import com.pokechampions.backend.entity.Pokemon;
import com.pokechampions.backend.repository.HeldItemRepository;
import com.pokechampions.backend.repository.MoveRepository;
import com.pokechampions.backend.repository.PokemonRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class DecklistCanonicalizationServiceTest {

    private DecklistCanonicalizationService service;

    @BeforeEach
    void setUp() {
        MoveRepository moveRepo = mock(MoveRepository.class);
        HeldItemRepository itemRepo = mock(HeldItemRepository.class);
        PokemonRepository pokemonRepo = mock(PokemonRepository.class);

        // 設定基本的招式
        Move tackle = new Move(); tackle.setName("tackle"); tackle.setDisplayName("Tackle");
        Move protect = new Move(); protect.setName("protect"); protect.setDisplayName("Protect");
        when(moveRepo.findAll()).thenReturn(List.of(tackle, protect));

        // 設定基本的道具
        HeldItem choiceScarf = new HeldItem(); choiceScarf.setName("choice-scarf"); choiceScarf.setDisplayName("Choice Scarf");
        when(itemRepo.findAll()).thenReturn(List.of(choiceScarf));

        // 設定物種：含 basculegion-male（資料庫無 basculegion）
        Pokemon incineroar = new Pokemon(0, "incineroar", "Incineroar", "incineroar", false);
        Pokemon basculegionMale = new Pokemon(0, "basculegion-male", "Basculegion (Male)", "basculegion-male", false);
        Pokemon floetteMega = new Pokemon(0, "floette-mega", "Mega Floette", "floette-mega", true);
        Pokemon indeedeeMale = new Pokemon(0, "indeedee-male", "Indeedee (Male)", "indeedee-male", false);
        Pokemon indeedeeFemale = new Pokemon(0, "indeedee-female", "Indeedee (Female)", "indeedee-female", false);
        when(pokemonRepo.findAll()).thenReturn(List.of(incineroar, basculegionMale, floetteMega, indeedeeMale, indeedeeFemale));

        service = new DecklistCanonicalizationService(moveRepo, itemRepo, pokemonRepo);
        service.reloadAliasMaps();
    }

    // ─── basculegion：Limitless 送 "basculegion"，應正規化到 basculegion-male ─
    @Test
    void basculegion_normalized_to_male_form() {
        Map<String, Object> mon = Map.of(
            "id", "basculegion",
            "name", "Basculegion",
            "attacks", List.of("tackle"),
            "item", "Choice Scarf"
        );
        List<?> result = (List<?>) service.normalizeDecklist(List.of(mon));

        assertEquals(1, result.size(), "basculegion 應保留，不應被丟棄");
        Map<?, ?> normalized = (Map<?, ?>) result.get(0);
        assertEquals("basculegion-male", normalized.get("id"), "basculegion 應正規化為 basculegion-male");
    }

    // ─── floette-mega：Limitless 送 "floette-mega"，應正常對應 ──────
    @Test
    void floette_mega_maps_correctly() {
        Map<String, Object> mon = Map.of(
            "id", "floette-mega",
            "name", "Mega Floette",
            "attacks", List.of("tackle"),
            "item", "NONE"
        );
        List<?> result = (List<?>) service.normalizeDecklist(List.of(mon));
        assertEquals(1, result.size());
        Map<?, ?> normalized = (Map<?, ?>) result.get(0);
        // floette-mega 應被對應（apiName=floette-mega → slug=floette-mega，無重複）
        assertEquals("floette-mega", normalized.get("id"));
    }

    // ─── 正常物種不受影響 ────────────────────────────────────────────
    @Test
    void known_species_normalized_as_before() {
        Map<String, Object> mon = Map.of(
            "id", "incineroar",
            "attacks", List.of("Tackle", "Protect"),
            "item", "Choice Scarf"
        );
        List<?> result = (List<?>) service.normalizeDecklist(List.of(mon));
        assertEquals(1, result.size());
        Map<?, ?> normalized = (Map<?, ?>) result.get(0);
        assertEquals("incineroar", normalized.get("id"));
        assertEquals("choice-scarf", normalized.get("item"));
    }

    // ─── 6 隻完整隊伍不會有成員丟失 ────────────────────────────────
    @Test
    void full_team_of_six_preserved() {
        List<Map<String, Object>> team = List.of(
            Map.of("id", "incineroar", "attacks", List.of("tackle")),
            Map.of("id", "basculegion", "attacks", List.of("tackle")),
            Map.of("id", "floette-mega", "attacks", List.of("tackle")),
            Map.of("id", "unknown-mon-xyz", "attacks", List.of("tackle")),
            Map.of("id", "garchomp", "attacks", List.of("tackle")),
            Map.of("id", "dragonite", "attacks", List.of("tackle"))
        );
        List<?> result = (List<?>) service.normalizeDecklist(team);
        assertEquals(6, result.size(), "所有 6 隻成員都應保留（未知物種保留原始 id）");
    }

    // ─── Limitless 雌性形態用 -f 短後綴：indeedee-f → indeedee-female ─
    @Test
    void short_gender_suffix_normalized() {
        assertEquals("indeedee-female", service.normalizeSpeciesId("indeedee-f"));
        assertEquals("indeedee-male", service.normalizeSpeciesId("indeedee-m"));
        assertEquals("indeedee-male", service.normalizeSpeciesId("indeedee"));
    }

    // ─── 道具表缺的道具：item 記為 NONE，但保留原名供日後對應 ─────────
    @Test
    void unknown_item_keeps_its_original_name() {
        List<?> result = (List<?>) service.normalizeDecklist(List.of(
                Map.of("id", "incineroar", "item", "Assault Vest"),
                Map.of("id", "incineroar", "item", "Choice Scarf"),
                Map.of("id", "incineroar", "item", "NONE")));

        Map<?, ?> unknown = (Map<?, ?>) result.get(0);
        assertEquals("NONE", unknown.get("item"));
        assertEquals("Assault Vest", unknown.get("unknownItem"));
        assertFalse(((Map<?, ?>) result.get(1)).containsKey("unknownItem"));
        assertFalse(((Map<?, ?>) result.get(2)).containsKey("unknownItem"));
    }
}
