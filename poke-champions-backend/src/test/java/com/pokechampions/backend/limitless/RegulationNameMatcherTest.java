package com.pokechampions.backend.limitless;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RegulationNameMatcherTest {

    private static final Instant SINCE = Instant.parse("2026-12-02T00:00:00Z");
    private static final Instant AFTER = Instant.parse("2026-12-05T13:00:00Z");
    private static final Instant BEFORE = Instant.parse("2026-11-30T13:00:00Z");

    @Test
    void extractsRegulationCodesFromRealTournamentNames() {
        assertEquals(Set.of("M-D"), RegulationNameMatcher.regulationCodesIn("🏆 METAVGC ARENA #6 | REG M-D | $10 🏆"));
        assertEquals(Set.of("M-D"), RegulationNameMatcher.regulationCodesIn("🍋Sitrus-Series🍋|Champions-MD|#85"));
        assertEquals(Set.of("M-D"), RegulationNameMatcher.regulationCodesIn("ApexVGC REG MD TOUR-1 (Prize-Shiny Tatsugiri)"));
        assertEquals(Set.of("M-D"), RegulationNameMatcher.regulationCodesIn("REG. M-D|👑CROWN FIGHT Bo3 TOUR #93👑"));
        assertEquals(Set.of("M-D"), RegulationNameMatcher.regulationCodesIn("[MD Shiny Tatsu to 1st] The Grim Challenge #14"));
        assertEquals(Set.of("M-D"), RegulationNameMatcher.regulationCodesIn("𝗡𝗲𝗺𝗲 𝗪𝗲𝗲𝗸𝗹𝘆 𝗠-𝐃 𝗧𝗼𝘂𝗿 🏆 #𝟕𝟖"));
        assertEquals(Set.of("M-C"), RegulationNameMatcher.regulationCodesIn("VGC UU Regulation M-C Bi-Weekly #3"));
        assertEquals(Set.of("M-C"), RegulationNameMatcher.regulationCodesIn("Pre-Vegas Reg MC #2"));
    }

    @Test
    void ignoresWordsThatOnlyLookLikeCodes() {
        assertTrue(RegulationNameMatcher.regulationCodesIn("⛩️Chadweezy95 VGC | Battle of Mega Heatran TM43!⛩️").isEmpty());
        assertTrue(RegulationNameMatcher.regulationCodesIn("ValkrixVGC Rising Champions League #14").isEmpty());
        assertTrue(RegulationNameMatcher.regulationCodesIn("I'm a fan of Metal's Meteor Mash-Up").isEmpty());
        assertTrue(RegulationNameMatcher.regulationCodesIn(null).isEmpty());
    }

    @Test
    void namedTargetIsIncludedFromAnySource() {
        assertTrue(RegulationNameMatcher.belongsToTarget("M-D", "CUSTOM", "Friday Fight Night 84! M-D", AFTER, SINCE));
        assertTrue(RegulationNameMatcher.belongsToTarget("M-D", "M-C", "Alpensee Tour (Reg M-D) #86", AFTER, SINCE));
    }

    @Test
    void otherNamedRegulationIsExcluded() {
        assertFalse(RegulationNameMatcher.belongsToTarget("M-D", "M-C", "VGC UU Regulation M-C Bi-Weekly #3", AFTER, SINCE));
        assertFalse(RegulationNameMatcher.belongsToTarget("M-D", "CUSTOM", "Throwback Reg M-A Cup", AFTER, SINCE));
    }

    @Test
    void unnamedFollowsTheSourceLabel() {
        assertTrue(RegulationNameMatcher.belongsToTarget("M-D", "M-C", "ValkrixVGC Rising Champions League #14", AFTER, SINCE));
        assertFalse(RegulationNameMatcher.belongsToTarget("M-D", "CUSTOM", "Synchronized Worlds #3", AFTER, SINCE));
    }

    @Test
    void eventsBeforeSinceOrWithoutDateAreExcluded() {
        assertFalse(RegulationNameMatcher.belongsToTarget("M-D", "M-C", "Early Reg M-D Test", BEFORE, SINCE));
        assertFalse(RegulationNameMatcher.belongsToTarget("M-D", "M-C", "Reg M-D Cup", null, SINCE));
    }
}
