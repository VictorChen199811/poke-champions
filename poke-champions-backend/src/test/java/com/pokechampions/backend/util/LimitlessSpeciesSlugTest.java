package com.pokechampions.backend.util;

import com.pokechampions.backend.entity.Pokemon;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class LimitlessSpeciesSlugTest {

    private static Pokemon mon(String apiName, boolean isMega) {
        return new Pokemon(0, apiName, apiName, apiName, isMega);
    }

    // ── 一般非 Mega ──────────────────────────────────────────────────
    @Test void nonMega() {
        assertEquals("garchomp", LimitlessSpeciesSlug.fromPokemon(mon("garchomp", false)));
    }

    @Test void nonMega_withUnderscore() {
        assertEquals("basculegion-male", LimitlessSpeciesSlug.fromPokemon(mon("basculegion-male", false)));
    }

    // ── apiName 已含 -mega，不應再附加 ─────────────────────────────
    @Test void megaApiNameAlreadyHasSuffix_floette() {
        assertEquals("floette-mega", LimitlessSpeciesSlug.fromPokemon(mon("floette-mega", true)));
    }

    @Test void megaApiNameAlreadyHasSuffix_tyranitar() {
        assertEquals("tyranitar-mega", LimitlessSpeciesSlug.fromPokemon(mon("tyranitar-mega", true)));
    }

    @Test void megaApiNameAlreadyHasSuffix_scizor() {
        assertEquals("scizor-mega", LimitlessSpeciesSlug.fromPokemon(mon("scizor-mega", true)));
    }

    // ── 特殊：Charizard / Mewtwo X-Y 由 formId 決定 ────────────────
    @Test void charizardMegaX() {
        // formId 格式為 "NNNN-SSS"，split("-")[1] 取得 form suffix
        Pokemon p = new Pokemon(6, "0006-002", "Mega Charizard X", "charizard", true);
        assertEquals("charizard-mega-x", LimitlessSpeciesSlug.fromPokemon(p));
    }

    @Test void charizardMegaY() {
        Pokemon p = new Pokemon(6, "0006-003", "Mega Charizard Y", "charizard", true);
        assertEquals("charizard-mega-y", LimitlessSpeciesSlug.fromPokemon(p));
    }

    @Test void mewtwoMegaX() {
        Pokemon p = new Pokemon(150, "0150-001", "Mega Mewtwo X", "mewtwo", true);
        assertEquals("mewtwo-mega-x", LimitlessSpeciesSlug.fromPokemon(p));
    }

    @Test void mewtwoMegaY() {
        Pokemon p = new Pokemon(150, "0150-002", "Mega Mewtwo Y", "mewtwo", true);
        assertEquals("mewtwo-mega-y", LimitlessSpeciesSlug.fromPokemon(p));
    }

    // ── 一般 Mega（apiName 不含 -mega）→ 應附加 ─────────────────────
    @Test void genericMegaAppended() {
        // 若資料庫有哪隻 Mega apiName 是純基礎名稱（假設情況）
        assertEquals("venusaur-mega", LimitlessSpeciesSlug.fromPokemon(mon("venusaur", true)));
    }
}
