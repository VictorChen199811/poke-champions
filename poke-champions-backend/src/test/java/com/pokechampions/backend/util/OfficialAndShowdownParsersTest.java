package com.pokechampions.backend.util;

import com.pokechampions.backend.util.OfficialEligibleListParser.LocalizedName;
import com.pokechampions.backend.util.ShowdownChampionsData.MoveOverride;
import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class OfficialAndShowdownParsersTest {

    private static String officialPage(String... names) {
        StringBuilder grid = new StringBuilder();
        for (String n : names) grid.append("<p>・").append(n).append("</p>");
        return "<html><body><main><article><div><h1>Eligible Moves</h1></div><hr>"
                + "<div class=\"grid\">" + grid + "</div><p>・not in grid</p></article></main></body></html>";
    }

    @Test
    void parsesOfficialGridAndZipsLanguagesByPosition() {
        List<String> en = OfficialEligibleListParser.parseNames(Jsoup.parse(officialPage("Protect", "Will-O-Wisp", "King’s Shield")));
        List<String> tc = OfficialEligibleListParser.parseNames(Jsoup.parse(officialPage("守住", "鬼火", "王者盾牌")));
        List<String> ja = OfficialEligibleListParser.parseNames(Jsoup.parse(officialPage("まもる", "おにび", "キングシールド")));

        List<LocalizedName> zipped = OfficialEligibleListParser.zip(en, tc, ja);

        assertEquals(3, zipped.size());
        assertEquals(new LocalizedName("Will-O-Wisp", "鬼火", "おにび"), zipped.get(1));
        assertEquals("will-o-wisp", zipped.get(1).slug());
        // 官方頁面使用彎引號，需正規化後對上既有 slug
        assertEquals("King's Shield", zipped.get(2).en());
        assertEquals("kings-shield", zipped.get(2).slug());
    }

    @Test
    void refusesToZipListsOfDifferentLength() {
        assertThrows(IllegalStateException.class,
                () -> OfficialEligibleListParser.zip(List.of("A", "B"), List.of("甲"), List.of("あ", "い")));
    }

    @Test
    void parsesShowdownLearnsets() {
        String ts = """
                export const Learnsets: import('../../../sim/dex-species').ModdedLearnsetDataTable = {
                \tvenusaur: {
                \t\tlearnset: {
                \t\t\tbodyslam: ["9M"],
                \t\t\tgigadrain: ["9M"],
                \t\t},
                \t},
                \ttaurospaldeaaqua: {
                \t\tlearnset: {
                \t\t\twavecrash: ["9M"],
                \t\t},
                \t},
                \tnolearnset: {
                \t\teventData: [],
                \t},
                };
                """;
        Map<String, Set<String>> learnsets = ShowdownChampionsData.parseLearnsets(ts);

        assertEquals(Set.of("venusaur", "taurospaldeaaqua"), learnsets.keySet());
        assertEquals(Set.of("bodyslam", "gigadrain"), learnsets.get("venusaur"));
    }

    @Test
    void parsesShowdownMoveOverrides() {
        String ts = """
                export const Moves: import('../../../sim/dex-moves').ModdedMoveDataTable = {
                \tabsorb: {
                \t\tinherit: true,
                \t\tisNonstandard: "Past",
                \t},
                \tbeakblast: {
                \t\tinherit: true,
                \t\tbasePower: 120,
                \t\tpp: 5,
                \t},
                \tsomemove: {
                \t\tinherit: true,
                \t\taccuracy: true,
                \t\tonDisableMove: undefined, // no inherit
                \t},
                };
                """;
        Map<String, MoveOverride> overrides = ShowdownChampionsData.parseMoveOverrides(ts);

        assertFalse(overrides.get("absorb").changesStats());
        assertEquals("Past", overrides.get("absorb").isNonstandard());
        assertEquals(120, overrides.get("beakblast").basePower());
        assertEquals(5, overrides.get("beakblast").pp());
        assertTrue(overrides.get("somemove").alwaysHits());
    }

    @Test
    void appliesChampionsPpRule() {
        // 對照 Game8：Pound 35→20、Protect（Showdown 覆寫 5）→8、Thunderbolt 15→16、Fake Out 10→12
        assertEquals(20, ShowdownChampionsData.championsPp(35));
        assertEquals(8, ShowdownChampionsData.championsPp(5));
        assertEquals(16, ShowdownChampionsData.championsPp(15));
        assertEquals(12, ShowdownChampionsData.championsPp(10));
        // 掙扎、復生祈禱 PP 為 1，不套用公式
        assertEquals(1, ShowdownChampionsData.championsPp(1));
    }

    @Test
    void resolvesSpeciesKeysForFormsAndMegas() {
        Set<String> keys = Set.of("charizard", "taurospaldeaaqua", "maushold", "rotomwash", "lycanroc", "floetteeternal");

        assertEquals("charizard", ShowdownChampionsData.resolveSpeciesKey("charizard-mega-x", keys));
        assertEquals("taurospaldeaaqua", ShowdownChampionsData.resolveSpeciesKey("tauros-paldea-aqua-breed", keys));
        assertEquals("maushold", ShowdownChampionsData.resolveSpeciesKey("maushold-family-of-four", keys));
        assertEquals("rotomwash", ShowdownChampionsData.resolveSpeciesKey("rotom-wash", keys));
        assertEquals("lycanroc", ShowdownChampionsData.resolveSpeciesKey("lycanroc-midday", keys));
        assertEquals("floetteeternal", ShowdownChampionsData.resolveSpeciesKey("floette-eternal", keys));
        Set<String> formKeys = Set.of("indeedee", "indeedeef", "greninja", "greninjabond", "meowstic", "meowsticf");
        assertEquals("indeedeef", ShowdownChampionsData.resolveSpeciesKey("indeedee-female", formKeys));
        assertEquals("indeedee", ShowdownChampionsData.resolveSpeciesKey("indeedee-male", formKeys));
        assertEquals("meowsticf", ShowdownChampionsData.resolveSpeciesKey("meowstic-female", formKeys));
        assertEquals("greninjabond", ShowdownChampionsData.resolveSpeciesKey("greninja-battle-bond", formKeys));
        assertNull(ShowdownChampionsData.resolveSpeciesKey("pikachu", keys));
    }

    @Test
    void showdownIdsMatchDatabaseSlugs() {
        assertEquals(ShowdownChampionsData.toId("will-o-wisp"), ShowdownChampionsData.toId("Will-O-Wisp"));
        assertEquals("kingsshield", ShowdownChampionsData.toId(RosterSlugUtils.toSlug("King's Shield")));
    }
}
