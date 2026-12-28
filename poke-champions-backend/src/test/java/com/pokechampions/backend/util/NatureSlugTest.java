package com.pokechampions.backend.util;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class NatureSlugTest {

    @Test
    void mapsToTheIdsUsedByTheTeamBuilder() {
        assertEquals("adamant", NatureSlug.fromName("Adamant"));
        assertEquals("timid", NatureSlug.fromName(" timid "));
        assertEquals("serious", NatureSlug.fromName("Hardy"), "other neutral natures share one id");
        assertEquals("serious", NatureSlug.fromName("not-a-nature"));
        assertEquals("serious", NatureSlug.fromName(""));
        assertEquals("serious", NatureSlug.fromName(null));
    }
}
