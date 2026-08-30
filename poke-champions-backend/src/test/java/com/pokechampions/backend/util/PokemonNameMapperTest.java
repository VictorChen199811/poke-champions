package com.pokechampions.backend.util;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class PokemonNameMapperTest {

    @Test
    void resolvesMbMegaNamesInEnglishAndTraditionalChinese() {
        assertEquals("raichu-mega-x", PokemonNameMapper.toApiName("Mega Raichu X", "en"));
        assertEquals("falinks-mega", PokemonNameMapper.toApiName("超級列陣兵", "tc"));
    }

    @Test
    void resolvesPalafinFormsWithoutCollapsingHeroIntoZero() {
        assertEquals("palafin-zero", PokeApiSlugResolver.resolve("Palafin (Zero Form)"));
        assertEquals("palafin-hero", PokeApiSlugResolver.resolve("Palafin (Hero Form)"));
    }
}
