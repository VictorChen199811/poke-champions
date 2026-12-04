package com.pokechampions.backend.service;

import com.pokechampions.backend.entity.Move.MoveCategory;
import com.pokechampions.backend.util.ShowdownChampionsData.MoveOverride;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class ChampionsDataSyncServiceTest {

    private static Map<String, Object> pokeApiMove(int power, int accuracy, int pp) {
        return Map.of(
                "type", Map.of("name", "water"),
                "damage_class", Map.of("name", "special"),
                "power", power,
                "accuracy", accuracy,
                "pp", pp,
                "effect_chance", 10,
                "effect_entries", List.of(Map.of(
                        "language", Map.of("name", "en"),
                        "short_effect", "Has a $effect_chance% chance to burn.")),
                "flavor_text_entries", List.of(
                        Map.of("language", Map.of("name", "zh-hant"), "flavor_text", "舊版\n說明",
                                "version_group", Map.of("name", "sword-shield")),
                        Map.of("language", Map.of("name", "zh-hant"), "flavor_text", "最新， 說明　文字\n結尾",
                                "version_group", Map.of("name", "scarlet-violet"))));
    }

    @Test
    void appliesChampionsPpRuleWithoutOverride() {
        var stats = ChampionsDataSyncService.MoveStats.from(pokeApiMove(110, 80, 5), null);

        assertEquals("water", stats.typeName());
        assertEquals(MoveCategory.SPECIAL, stats.category());
        assertEquals(110, stats.power());
        assertEquals(80, stats.accuracy());
        assertEquals(8, stats.pp()); // Hydro Pump：Game8 顯示 8
    }

    @Test
    void appliesShowdownOverrideBeforePpRule() {
        var override = new MoveOverride(90, null, true, 5, null, null, null);
        var stats = ChampionsDataSyncService.MoveStats.from(pokeApiMove(80, 100, 10), override);

        assertEquals(90, stats.power());
        assertNull(stats.accuracy());
        assertEquals(8, stats.pp());
    }

    @Test
    void treatsZeroAndOnePowerAsNoFixedPower() {
        var stats = ChampionsDataSyncService.MoveStats.from(pokeApiMove(0, 0, 10), null);
        assertNull(stats.power());
        assertNull(stats.accuracy());
        assertNull(ChampionsDataSyncService.MoveStats.from(pokeApiMove(1, 100, 10), null).power());
    }

    @Test
    void readsEnglishEffectAndLatestLocalizedFlavorText() {
        var body = pokeApiMove(90, 100, 15);

        assertEquals("Has a 10% chance to burn.", ChampionsDataSyncService.englishEffect(body));
        assertEquals("最新，說明文字結尾", ChampionsDataSyncService.latestFlavorText(body, "zh-hant", "flavor_text"));
        assertNull(ChampionsDataSyncService.latestFlavorText(body, "ja", "flavor_text"));
    }
}
