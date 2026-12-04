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

    @Test
    void resolvesMdMegaNamesAndNewForms() {
        assertEquals("latias-mega", PokemonNameMapper.toApiName("Mega Latias", "en"));
        assertEquals("latios-mega", PokemonNameMapper.toApiName("超級拉帝歐斯", "tc"));
        assertEquals("heatran-mega", PokemonNameMapper.toApiName("Mega Heatran", "en"));
        assertEquals("tatsugiri-mega", PokemonNameMapper.toApiName("超級米立龍", "tc"));
        assertEquals("greninja-battle-bond", PokeApiSlugResolver.resolve("Greninja (Battle Bond)", "0658-001"));
        assertEquals("tatsugiri-droopy", PokeApiSlugResolver.resolve("Tatsugiri (Droopy Form)", "0978-001"));
    }
}
