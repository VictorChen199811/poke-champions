package com.pokechampions.backend.util;

import com.pokechampions.backend.entity.Pokemon;

/**
 * 與前端 {@code limitlessSpeciesIdFromPokemon} 對齊，產生 Limitless decklist 物種 id。
 */
public final class LimitlessSpeciesSlug {

    private LimitlessSpeciesSlug() {
    }

    public static String fromPokemon(Pokemon p) {
        if (p == null || p.getApiName() == null || p.getApiName().isBlank()) {
            return "";
        }
        String slug = p.getApiName().toLowerCase().replace("_", "-");
        if (!p.isMega()) {
            return slug;
        }
        // apiName 本身已含 -mega / -mega-x / -mega-y 時直接回傳，避免重複附加 -mega
        if (slug.contains("-mega")) {
            return slug;
        }
        String formSuffix = "";
        if (p.getFormId() != null && p.getFormId().contains("-")) {
            String[] parts = p.getFormId().split("-");
            if (parts.length > 1) {
                formSuffix = parts[1];
            }
        }
        if ("charizard".equals(slug)) {
            if ("002".equals(formSuffix)) {
                return "charizard-mega-x";
            }
            if ("003".equals(formSuffix)) {
                return "charizard-mega-y";
            }
            return "charizard-mega-x";
        }
        if ("mewtwo".equals(slug)) {
            if ("001".equals(formSuffix)) {
                return "mewtwo-mega-x";
            }
            if ("002".equals(formSuffix)) {
                return "mewtwo-mega-y";
            }
            return "mewtwo-mega-x";
        }
        return slug + "-mega";
    }
}
