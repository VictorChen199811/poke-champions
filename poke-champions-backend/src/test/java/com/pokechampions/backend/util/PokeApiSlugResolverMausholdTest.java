package com.pokechampions.backend.util;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class PokeApiSlugResolverMausholdTest {

    @Test
    void distinguishesMausholdFamiliesByFormId() {
        assertEquals("maushold-family-of-four", PokeApiSlugResolver.resolve("Maushold", "0925-000"));
        assertEquals("maushold-family-of-three", PokeApiSlugResolver.resolve("Maushold", "0925-001"));
        assertEquals("maushold-family-of-four", PokeApiSlugResolver.resolve("Maushold"));
    }
}
